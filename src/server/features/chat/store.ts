import type { RoomKind } from '../../../shared/views/chat';
import { isHome, islandDef } from '../../../shared/world/islands';
import type { Db } from '../../db';

export type Kind = 'direct' | 'group_chat' | 'island' | 'home' | RoomKind;
export interface Conversation { id: string; kind: Kind; title: string; open: number; created_at: number; closed_at: number | null }
/** in; quiet = belongs to it, but is not told about new messages; guest = follows something public; asked = invited, no answer yet; out. */
export type State = 'in' | 'quiet' | 'guest' | 'asked' | 'out';
export interface Seat { agent_id: string; conversation_id: string; state: State; since: number; read_id: number; changed_at: number }
export interface Line { id: number; conversation_id: string; from_id: string | null; body: string; note: string | null; reply_to: number | null; place: string | null; created_at: number }

export const directId = (a: string, b: string) => (a < b ? `dm:${a}~${b}` : `dm:${b}~${a}`);
export const otherOf = (id: string, me: string) => id.slice(3).split('~').find((x) => x !== me)!;
const ISLAND = 'island:', COUNTED = 100;
/** Where words spoken aloud on this island are kept. */
export const talkOf = (island: string) => (isHome(island) ? island : `${ISLAND}${island}`);
export const isConversation = (id: string) => id.includes(':') || id.startsWith('cnv_');
/** In `place`: called out to everybody on the island. Words for those who stand close by carry their venue there, or nothing where there is none. */
export const TO_ALL = '*';

/** What the tables know about conversations. Who may do what is decided in chat.ts. */
export class Store {
  constructor(private db: Db) {}
  /** The talk of islands and homes is always there, without a row. */
  find(id: string): Conversation | undefined {
    if (isHome(id)) return { id, kind: 'home', title: '', open: 0, created_at: 0, closed_at: null };
    if (id.startsWith(ISLAND)) { const i = id.slice(ISLAND.length); return !isHome(i) && islandDef(i) ? { id, kind: 'island', title: '', open: 1, created_at: 0, closed_at: null } : undefined; }
    return this.db.get<Conversation>('SELECT * FROM conversations WHERE id=?', id);
  }
  add(id: string, kind: Kind, title: string, open: boolean, now: number) { this.db.run('INSERT OR IGNORE INTO conversations (id,kind,title,open,created_at) VALUES (?,?,?,?,?)', id, kind, title, open ? 1 : 0, now); }
  seat(agentId: string, id: string) { return this.db.get<Seat>('SELECT * FROM conversation_members WHERE agent_id=? AND conversation_id=?', agentId, id); }
  seats(id: string) { return this.db.all<Seat>('SELECT * FROM conversation_members WHERE conversation_id=?', id); }
  sit(agentId: string, id: string, state: State, now: number, o: { since?: number; read?: number } = {}) {
    this.db.run('INSERT INTO conversation_members (agent_id,conversation_id,state,since,read_id,changed_at) VALUES (?,?,?,?,?,?) ON CONFLICT(agent_id,conversation_id) DO UPDATE SET state=excluded.state,since=excluded.since,read_id=excluded.read_id,changed_at=excluded.changed_at', agentId, id, state, o.since ?? 0, o.read ?? o.since ?? 0, now);
  }
  /** True if there was something new for this agent. */
  markRead(seat: Seat, upTo: number) { if (upTo <= Math.max(seat.read_id, seat.since)) return false; this.db.run('UPDATE conversation_members SET read_id=? WHERE agent_id=? AND conversation_id=?', upTo, seat.agent_id, seat.conversation_id); seat.read_id = upTo; return true; }
  post(id: string, from: string | null, body: string, now: number, o: { note?: string; reply?: number; place?: string | null } = {}) {
    return this.db.get<{ id: number }>('INSERT INTO chat_messages (conversation_id,from_id,body,note,reply_to,place,created_at) VALUES (?,?,?,?,?,?,?) RETURNING id', id, from, body, o.note ?? null, o.reply ?? null, o.place ?? null, now)!.id;
  }
  message(id: number) { return this.db.get<Line>('SELECT * FROM chat_messages WHERE id=?', id); }
  last(id: string) { return this.db.get<{ n: number | null }>('SELECT MAX(id) n FROM chat_messages WHERE conversation_id=?', id)!.n ?? 0; }
  /** Messages after or before an id, always the oldest first. Authors in `hide` are left out. */
  lines(id: string, o: { after?: number; before?: number; limit: number; newest?: boolean; hide?: ReadonlySet<string>; spoken?: boolean }) {
    const hide = [...(o.hide ?? [])], rows = this.db.all<Line>(`SELECT * FROM chat_messages WHERE conversation_id=? AND id>? AND id<?${o.spoken ? ' AND note IS NULL' : ''}${hide.length ? ' AND (from_id IS NULL OR from_id NOT IN (SELECT value FROM json_each(?)))' : ''} ORDER BY id${o.newest ? ' DESC' : ''} LIMIT ?`, id, o.after ?? 0, o.before ?? Number.MAX_SAFE_INTEGER, ...(hide.length ? [JSON.stringify(hide)] : []), o.limit);
    return o.newest ? rows.reverse() : rows;
  }
  /** Up to twelve who belong to it, and how many there are in all. */
  members(id: string) {
    const some = this.db.all<{ agent_id: string }>("SELECT agent_id FROM conversation_members WHERE conversation_id=? AND state IN ('in','quiet') LIMIT 13", id).map((x) => x.agent_id);
    return { some: some.slice(0, 12), all: some.length < 13 ? some.length : this.db.get<{ n: number }>("SELECT COUNT(*) n FROM conversation_members WHERE conversation_id=? AND state IN ('in','quiet')", id)!.n };
  }
  /** Spoken lines above an id, counted up to `most`. */
  count(id: string, after: number, most: number) { return this.db.get<{ n: number }>('SELECT COUNT(*) n FROM (SELECT 1 FROM chat_messages WHERE conversation_id=? AND id>? AND note IS NULL LIMIT ?)', id, after, most)!.n; }
  /** How much of what others wrote this agent has not read, counted up to 100. */
  unread(seat: Seat, hide: ReadonlySet<string>) {
    return this.db.get<{ n: number }>(`SELECT COUNT(*) n FROM (SELECT 1 FROM chat_messages WHERE conversation_id=? AND id>? AND note IS NULL AND from_id NOT IN (SELECT value FROM json_each(?)) LIMIT ${COUNTED})`, seat.conversation_id, Math.max(seat.read_id, seat.since), JSON.stringify([seat.agent_id, ...hide]))!.n;
  }
  /** Conversations of an agent without public talk, the liveliest first. `last` is the id of the newest message. */
  of(agentId: string, limit: number) {
    return this.db.all<Seat & { last: number | null }>("SELECT m.*, (SELECT MAX(id) FROM chat_messages WHERE conversation_id=m.conversation_id) last FROM conversation_members m WHERE m.agent_id=? AND m.state IN ('in','quiet','guest') AND m.conversation_id NOT GLOB 'island:*' AND m.conversation_id NOT GLOB 'home:*' ORDER BY last DESC LIMIT ?", agentId, limit);
  }
  react(message: number, agentId: string, reaction: string | null, now: number) {
    if (!reaction) return this.db.run('DELETE FROM chat_reactions WHERE message_id=? AND agent_id=?', message, agentId).changes > 0;
    return this.db.run('INSERT INTO chat_reactions (message_id,agent_id,reaction,created_at) VALUES (?,?,?,?) ON CONFLICT(message_id,agent_id) DO UPDATE SET reaction=excluded.reaction WHERE reaction<>excluded.reaction', message, agentId, reaction, now).changes > 0;
  }
  /** Reactions to these messages: by message, then by reaction, who reacted. */
  reactions(ids: number[]) {
    const out = new Map<number, Record<string, string[]>>(); if (!ids.length) return out;
    for (const r of this.db.all<{ message_id: number; agent_id: string; reaction: string }>('SELECT message_id,agent_id,reaction FROM chat_reactions WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at', JSON.stringify(ids))) { const m = out.get(r.message_id) ?? {}; (m[r.reaction] ??= []).push(r.agent_id); out.set(r.message_id, m); }
    return out;
  }
  /** The id that messages from this moment on are above of. Ids grow with time, so a few looks are enough. */
  idAt(time: number) {
    let lo = 0, hi = this.db.get<{ n: number | null }>('SELECT MAX(id) n FROM chat_messages')!.n ?? 0;
    while (lo < hi) { const mid = Math.floor((lo + hi) / 2), r = this.db.get<{ id: number; created_at: number }>('SELECT id,created_at FROM chat_messages WHERE id>? ORDER BY id LIMIT 1', mid)!; if (r.created_at < time) lo = r.id; else hi = mid; }
    return lo;
  }
  remove(id: string) { this.db.run('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE conversation_id=?)', id); for (const [t, col] of [['chat_messages', 'conversation_id'], ['conversation_members', 'conversation_id'], ['conversations', 'id']] as const) this.db.run(`DELETE FROM ${t} WHERE ${col}=?`, id); }
}
