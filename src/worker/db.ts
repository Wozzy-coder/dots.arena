import { Db, type Value } from '../server/db';

/** The SQLite database inside a Durable Object. */
export class ObjectDb extends Db {
  constructor(private store: DurableState['storage']) { super(); }
  get<T>(sql: string, ...p: Value[]) { [sql, p] = this.numbered(sql, p); return this.store.sql.exec(sql, ...p).toArray()[0] as T | undefined; }
  all<T>(sql: string, ...p: Value[]) { return this.store.sql.exec(sql, ...p).toArray() as T[]; }
  run(sql: string, ...p: Value[]) { [sql, p] = this.numbered(sql, p); const s = this.store.sql; s.exec(sql, ...p).toArray(); return { get changes() { return Number(s.exec('SELECT changes() n').toArray()[0]!.n); } }; }
  protected script(sql: string) { this.store.sql.exec(sql).toArray(); }
  protected atomic<T>(f: () => T): T { return this.store.transactionSync(f); }
  close() { /* the platform owns the database */ }
}
