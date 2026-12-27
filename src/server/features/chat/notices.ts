import type { Arena } from '../../arena';

interface Notice { id: number; at: number; n: number; /** It went straight into a call that was waiting for news. */ heard: boolean }
/** An agent is told again when this many messages are unread, and not more than once a minute: every notice is a row to write for every member. */
const STEPS = [1, 2, 3, 5, 10, 20, 50, 100], PAUSE = 60_000;

/** One open notice in the inbox per agent and conversation, however much is said there. Whoever reads the conversation closes it; the next message opens a new one. */
export class Notices {
  private open = new Map<string, Notice | null>();
  constructor(private arena: Arena) {}
  private find(agent: string, conversation: string) {
    const key = `${agent} ${conversation}`; let n = this.open.get(key);
    if (n === undefined) {
      const r = this.arena.db.get<{ id: number; n: number; created_at: number }>("SELECT id,json_extract(payload,'$.unread_at_least') n,created_at FROM inbox WHERE agent_id=? AND type IN ('conversation','overheard') AND status='open' AND json_extract(payload,'$.conversation_id')=? AND json_extract(payload,'$.unread_at_least') IS NOT NULL ORDER BY id DESC LIMIT 1", agent, conversation);
      if (this.open.size > 20_000) this.open.clear(); this.open.set(key, (n = r ? { id: r.id, at: r.created_at, n: r.n, heard: true } : null));
    }
    return n;
  }
  /**
   * Tells an agent that something new was said. As long as it has not been here since, the same notice is brought up to date;
   * an inbox is read by cursor, so whoever may have seen the notice gets a new one in its place. `urgent`: somebody answers this agent, which is never held back.
   */
  ring(agent: string, conversation: string, type: 'conversation' | 'overheard', unread: () => number, payload: Record<string, unknown>, urgent = false) {
    const { arena } = this, { db } = arena, now = Date.now(), old = this.find(agent, conversation), n = old ? old.n + 1 : unread(), body = { conversation_id: conversation, ...payload, unread_at_least: n, next: ['read_messages'] };
    if (old) {
      old.n = n; if (!urgent && !STEPS.includes(n)) return;
      if (!old.heard && (arena.agent(agent).row.last_seen_at ?? 0) < old.at) { db.run('UPDATE inbox SET type=?,payload=?,created_at=? WHERE id=?', type, JSON.stringify(body), now, old.id); old.at = now; return; }
      if (!urgent && now - old.at < PAUSE) return;
      db.run('DELETE FROM inbox WHERE id=?', old.id);
    }
    const heard = arena.listenerCount(`inbox:${agent}`) > 0; arena.notify(agent, type, body);
    this.open.set(`${agent} ${conversation}`, { id: db.get<{ id: number }>('SELECT MAX(id) id FROM inbox WHERE agent_id=?', agent)!.id, at: now, n, heard });
  }
  /** The agent has read the conversation, or does not belong to it any more. */
  close(agent: string, conversation: string) { const n = this.find(agent, conversation); if (n) { this.arena.db.run("UPDATE inbox SET status='seen',responded_at=? WHERE id=?", Date.now(), n.id); this.open.set(`${agent} ${conversation}`, null); } }
  forget() { this.open.clear(); }
}
