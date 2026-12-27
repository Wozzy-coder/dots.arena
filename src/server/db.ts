export type Value = string | number | null;
export interface Written { /** Rows changed. Read it before running anything else. */ readonly changes: number }
/** How many ids of a numbered table are set aside at once. */
const BLOCK = 1000;
/** The last id written up to a time. Ids grow with time, so a few looks find it, and nothing older has to be read. */
export function idAt(db: Db, table: 'activity_log' | 'audit_log' | 'inbox' | 'match_actions', time: number) {
  let lo = 0, hi = db.get<{ n: number | null }>(`SELECT MAX(id) n FROM ${table}`)!.n ?? 0;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2), r = db.get<{ id: number; created_at: number }>(`SELECT id,created_at FROM ${table} WHERE id>? ORDER BY id LIMIT 1`, mid)!; if (r.created_at <= time) lo = r.id; else hi = mid; } return lo;
}
/** Synchronous SQL store. Two implementations: `node:sqlite` (db-node.ts) and a Cloudflare Durable Object (src/worker/db.ts). */
export abstract class Db {
  abstract get<T = Record<string, unknown>>(sql: string, ...p: Value[]): T | undefined;
  abstract all<T = Record<string, unknown>>(sql: string, ...p: Value[]): T[];
  abstract run(sql: string, ...p: Value[]): Written;
  /** Runs a script of several statements. */
  protected abstract script(sql: string): void;
  protected abstract atomic<T>(f: () => T): T;
  abstract close(): void;
  private depth = 0;
  /** All or nothing. Nested calls join the outer transaction. */
  tx<T>(f: () => T): T { if (this.depth) return f(); this.depth++; try { return this.atomic(f); } catch (e) { for (const t of this.taken) this.ids.delete(t); throw e; } finally { this.depth--; this.taken = []; } }
  /**
   * Ids of numbered tables (AUTOINCREMENT). SQLite keeps the last one in a row of its own and writes that row with every new line, unless the id was set aside before.
   * So they are taken in blocks. The rest of a block is left out if the arena ends without stopping: ids may have gaps, but they always grow and none comes twice.
   */
  private counted = new Set<string>(); private ids = new Map<string, { next: number; end: number }>(); private inserts = new Map<string, { table: string; sql: string } | null>();
  /** Blocks that were set aside in the open transaction. They go when it does. */
  private taken: string[] = [];
  /** The statement as it is sent: a new line of a numbered table brings its id. */
  protected numbered(sql: string, p: Value[]): [string, Value[]] {
    if (!sql.startsWith('INSERT INTO ')) return [sql, p]; let x = this.inserts.get(sql);
    if (x === undefined) { const [head, table, columns] = /^INSERT INTO (\w+) \(([^)]*)\) VALUES \(/.exec(sql) ?? []; this.inserts.set(sql, (x = table && this.counted.has(table) && !/\bid\b/.test(columns!) ? { table, sql: `INSERT INTO ${table} (id,${columns}) VALUES (?,${sql.slice(head!.length)}` } : null)); }
    return x ? [x.sql, [this.nextId(x.table), ...p]] : [sql, p];
  }
  /** Before an arena stops in order: the rest of each block goes back, so that no gap is left. */
  handBack() { for (const [table, b] of this.ids) this.run('UPDATE sqlite_sequence SET seq=? WHERE name=? AND seq=?', b.next - 1, table, b.end); this.ids.clear(); }
  private nextId(table: string) {
    let b = this.ids.get(table);
    if (!b || b.next > b.end) {
      const last = this.get<{ seq: number }>('SELECT seq FROM sqlite_sequence WHERE name=?', table)?.seq, end = (last ?? 0) + BLOCK;
      this.run(last === undefined ? 'INSERT INTO sqlite_sequence (seq,name) VALUES (?,?)' : 'UPDATE sqlite_sequence SET seq=? WHERE name=?', end, table); this.ids.set(table, (b = { next: end - BLOCK + 1, end })); if (this.depth) this.taken.push(table);
    }
    return b.next++;
  }
  async migrate() {
    this.script('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
    for (const [name, text] of (await migrations()).sort(([a], [b]) => a.localeCompare(b))) {
      if (this.get('SELECT 1 FROM _migrations WHERE name=?', name)) continue;
      this.tx(() => { this.script(text); this.run('INSERT INTO _migrations VALUES (?,?)', name, Date.now()); });
    }
    for (const { name } of this.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND instr(sql,'AUTOINCREMENT')>0")) this.counted.add(name); this.inserts.clear();
  }
}
async function migrations(): Promise<[string, string][]> {
  // Bundles carry the SQL files; development reads them from disk.
  if (import.meta.env?.PROD) return Object.entries(import.meta.glob('../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(([k, v]) => [k.split('/').pop()!, v]);
  const { readdirSync, readFileSync } = await import('node:fs'), dir = new URL('../../migrations/', import.meta.url); return readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]);
}
