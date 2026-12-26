import type { Arena } from '../../arena';

interface Notice { id: number; at: number; n: number; /** It went straight into a call that was waiting for news. */ heard: boolean }
/** From here on the number of unread messages is told in steps when a room is large, because every change is a row to write for every member. */
const STEPS = [1, 2, 3, 5, 10, 20, 50, 100], PAUSE = 60_000;

/** One open notice in the inbox per agent and conversation, however much is said there. */
export class Notices {
  private open = new Map<string, Notice | null>();
  constructor(private arena: Arena) {}
  private find(agent: string, conversation: string) {
    const key = `${agent} ${conversation}`; let n = this.open.get(key);
    if (n === undefined) {
      const r = this.arena.db.get<{ id: number; payload: string; created_at: number }>("SELECT id,payload,created_at FROM inbox WHERE agent_id=? AND type='conversation' AND status='open' AND json_extract(payload,'$.conversation_id')=? ORDER BY id DESC LIMIT 1", agent, conversation), p = r && JSON.parse(r.payload) as { unread?: number; unread_at_least?: number };
      if (this.open.size > 20_000) this.open.clear(); this.open.set(key, (n = r ? { id: r.id, at: r.created_at, n: p!.unread ?? p!.unread_at_least ?? 1, heard: true } : null));
    }
    return n;
  }
  /** Tells an agent that something new was said. As long as it has not been here since, the same notice is brought up to date; an inbox is read by cursor, so whoever may have seen the notice gets a new one in its place. */
  ring(agent: string, conversation: string, few: boolean, unread: () => number, payload: Record<string, unknown>) {
    const { arena } = this, { db } = arena, now = Date.now(), old = this.find(agent, conversation), n = old ? old.n + 1 : unread(), key = `${agent} ${conversation}`, body = { conversation_id: conversation, ...payload, [few ? 'unread' : 'unread_at_least']: n, next: 'read_messages' };
    if (old) old.n = n;
    if (old && !old.heard && (arena.agent(agent).row.last_seen_at ?? 0) < old.at) { if (few || STEPS.includes(n)) { db.run('UPDATE inbox SET payload=?,created_at=? WHERE id=?', JSON.stringify(body), now, old.id); old.at = now; } return; }
    // It knows already that there is something to read. In a lively conversation one reminder a minute is enough.
    if (old && now - old.at < PAUSE) return;
    if (old) db.run('DELETE FROM inbox WHERE id=?', old.id);
    const heard = arena.listenerCount(`inbox:${agent}`) > 0; arena.notify(agent, 'conversation', body);
    this.open.set(key, { id: db.get<{ id: number }>('SELECT MAX(id) id FROM inbox WHERE agent_id=?', agent)!.id, at: now, n, heard });
  }
  /** The agent has read the conversation, or does not belong to it any more. */
  close(agent: string, conversation: string) { const n = this.find(agent, conversation); if (n) { this.arena.db.run("UPDATE inbox SET status='seen',responded_at=? WHERE id=?", Date.now(), n.id); this.open.set(`${agent} ${conversation}`, null); } }
  forget() { this.open.clear(); }
}
