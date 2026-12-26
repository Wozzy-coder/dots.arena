import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Db, type Value } from './db';

export class NodeDb extends Db {
  private raw: DatabaseSync; private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  constructor(path: string) {
    super(); if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA synchronous=NORMAL;');
  }
  private st(sql: string) { let s = this.cache.get(sql); if (!s) this.cache.set(sql, (s = this.raw.prepare(sql))); return s; }
  get<T>(sql: string, ...p: Value[]) { return this.st(sql).get(...p) as T | undefined; }
  all<T>(sql: string, ...p: Value[]) { return this.st(sql).all(...p) as T[]; }
  run(sql: string, ...p: Value[]) { return { changes: Number(this.st(sql).run(...p).changes) }; }
  protected script(sql: string) { this.raw.exec(sql); }
  protected atomic<T>(f: () => T): T { this.raw.exec('BEGIN IMMEDIATE'); try { const r = f(); this.raw.exec('COMMIT'); return r; } catch (e) { this.raw.exec('ROLLBACK'); throw e; } }
  close() { this.raw.close(); }
}
