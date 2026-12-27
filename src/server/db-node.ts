import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Db, type Value } from './db';

/**
 * What the database of a Durable Object refuses and this one would take: more than 100 values, more than five SELECTs on one level, a pattern of
 * more than 50 bytes. During development and in the tests it is refused here too, so that nothing fails only after it was published.
 */
function strict(sql: string) {
  const levels = [1], patterns: number[] = []; let at = 0;
  for (const [x, like] of sql.matchAll(/'[^']*'|\(|\)|\b(?:UNION|EXCEPT|INTERSECT)\b|((?:LIKE|GLOB)\s*)?\?/gi)) {
    if (x === '(') levels.push(1); else if (x === ')') levels.pop(); else if (x.endsWith('?') && x[0] !== "'") { if (like) patterns.push(at); at++; }
    else if (x[0] !== "'" && ++levels[levels.length - 1]! > 5) throw new Error('too many terms in compound SELECT');
  }
  return (p: Value[]) => { if (p.length > 100) throw new Error('too many SQL variables'); if (patterns.some((i) => Buffer.byteLength(String(p[i])) > 50)) throw new Error('LIKE or GLOB pattern too complex'); };
}

export class NodeDb extends Db {
  private raw: DatabaseSync; private cache = new Map<string, { s: ReturnType<DatabaseSync['prepare']>; fits: (p: Value[]) => void }>();
  constructor(path: string) {
    super(); if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA synchronous=NORMAL;');
  }
  private st(sql: string, p: Value[]) { let q = this.cache.get(sql); if (!q) this.cache.set(sql, (q = { s: this.raw.prepare(sql), fits: import.meta.env?.PROD ? () => undefined : strict(sql) })); q.fits(p); return q.s; }
  get<T>(sql: string, ...p: Value[]) { [sql, p] = this.numbered(sql, p); return this.st(sql, p).get(...p) as T | undefined; }
  all<T>(sql: string, ...p: Value[]) { return this.st(sql, p).all(...p) as T[]; }
  run(sql: string, ...p: Value[]) { [sql, p] = this.numbered(sql, p); return { changes: Number(this.st(sql, p).run(...p).changes) }; }
  protected script(sql: string) { this.raw.exec(sql); }
  protected atomic<T>(f: () => T): T { this.raw.exec('BEGIN IMMEDIATE'); try { const r = f(); this.raw.exec('COMMIT'); return r; } catch (e) { this.raw.exec('ROLLBACK'); throw e; } }
  close() { this.raw.close(); }
}
