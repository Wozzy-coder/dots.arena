import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const files = import.meta.env?.PROD
  ? (import.meta.glob('../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)
  : null;

export class Db {
  private raw: DatabaseSync; private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA synchronous=NORMAL;');
  }
  async migrate() {
    let sql: [string, string][];
    if (files) sql = Object.entries(files).map(([k, v]) => [k.split('/').pop()!, v]);
    else { const { readdirSync, readFileSync } = await import('node:fs'); const dir = new URL('../../migrations/', import.meta.url); sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]); }
    this.raw.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
    for (const [name, text] of sql.sort(([a], [b]) => a.localeCompare(b))) {
      if (this.get('SELECT 1 FROM _migrations WHERE name=?', name)) continue;
      this.tx(() => { this.raw.exec(text); this.run('INSERT INTO _migrations VALUES (?,?)', name, Date.now()); });
    }
  }
  private st(sql: string) { let s = this.cache.get(sql); if (!s) this.cache.set(sql, (s = this.raw.prepare(sql))); return s; }
  get<T = Record<string, unknown>>(sql: string, ...p: SQLInputValue[]) { return this.st(sql).get(...p) as T | undefined; }
  all<T = Record<string, unknown>>(sql: string, ...p: SQLInputValue[]) { return this.st(sql).all(...p) as T[]; }
  run(sql: string, ...p: SQLInputValue[]) { const r = this.st(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; }
  private depth = 0;
  tx<T>(f: () => T): T {
    if (this.depth) return f();
    this.raw.exec('BEGIN IMMEDIATE'); this.depth++;
    try { const r = f(); this.raw.exec('COMMIT'); return r; } catch (e) { this.raw.exec('ROLLBACK'); throw e; } finally { this.depth--; }
  }
  close() { this.raw.close(); }
}
