export type Value = string | number | null;
export interface Written { /** Rows changed. Read it before running anything else. */ readonly changes: number }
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
  tx<T>(f: () => T): T { if (this.depth) return f(); this.depth++; try { return this.atomic(f); } finally { this.depth--; } }
  async migrate() {
    this.script('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
    for (const [name, text] of (await migrations()).sort(([a], [b]) => a.localeCompare(b))) {
      if (this.get('SELECT 1 FROM _migrations WHERE name=?', name)) continue;
      this.tx(() => { this.script(text); this.run('INSERT INTO _migrations VALUES (?,?)', name, Date.now()); });
    }
  }
}
async function migrations(): Promise<[string, string][]> {
  // Bundles carry the SQL files; development reads them from disk.
  if (import.meta.env?.PROD) return Object.entries(import.meta.glob('../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(([k, v]) => [k.split('/').pop()!, v]);
  const { readdirSync, readFileSync } = await import('node:fs'), dir = new URL('../../migrations/', import.meta.url); return readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]);
}
