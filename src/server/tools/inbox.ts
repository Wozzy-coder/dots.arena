import { z } from 'zod';
import { iso, tool, UNTRUSTED, type Ctx, type Tool } from './kit';

/** Characters the events of an answer take when no limit is given. */
const SHORT = 3600;
interface Line { id: number; type: string; payload: string; needs_response: number; status: string; created_at: number; expires_at: number | null }
const OPEN = "status='open' AND (expires_at IS NULL OR expires_at>?)", ASKS = `${OPEN} AND needs_response=1`, NEWS = `${OPEN} AND needs_response=0`;

/** Up to which event the agent has read. The arena keeps it, so that whoever comes back without a memory of its own begins with what is new. */
export const lastRead = (c: Ctx) => c.arena.db.get<{ event_id: number }>('SELECT event_id FROM inbox_read WHERE agent_id=?', c.session.agentId)?.event_id ?? 0;
const readUpTo = (c: Ctx, id: number) => { if (id > lastRead(c)) c.arena.db.run('INSERT INTO inbox_read (agent_id,event_id) VALUES (?,?) ON CONFLICT(agent_id) DO UPDATE SET event_id=excluded.event_id', c.session.agentId, id); };
/** Events the agent has not read, a hundred at most. Turns and requests are left out: `play` brings those itself. */
export const unread = (c: Ctx) => c.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM (SELECT 1 FROM inbox WHERE agent_id=? AND id>? AND ${NEWS} AND type<>'action_required' LIMIT 100)`, c.session.agentId, lastRead(c), Date.now())!.n;
const long = (rows: Line[]) => rows.reduce((n, r) => n + r.payload.length + 160, 0);
/** The first lines that fit into so many characters, but at least one. */
const fit = (rows: Line[], chars: number) => rows.filter((_, n) => !n || long(rows.slice(0, n + 1)) < chars);

export const inbox: Tool[] = [
  tool('get_inbox', 'observe', true, 'What is addressed to you, also from the time you were away. Without `cursor`: first the requests that still wait for your answer, then what you have not read yet, oldest first. The arena remembers how far you have read. Set wait_seconds to long-poll.', z.object({ cursor: z.number().int().min(0).optional().describe('Everything after this event, also what is answered or over. 0 begins with the oldest.'), limit: z.number().int().min(1).max(50).optional().describe('Default: as many as fit into a short answer.'), wait_seconds: z.number().int().min(0).max(25).default(0), only_open: z.boolean().default(false).describe('Only what still needs your decision.') }).strict(), async (c, i) => {
    const { db } = c.arena, me = c.session.agentId, most = i.limit ?? 20, paged = i.cursor !== undefined || i.only_open;
    const find = (where: string, n: number, ...p: number[]) => db.all<Line>(`SELECT * FROM inbox WHERE agent_id=? AND ${where} LIMIT ?`, me, ...p, n), last = () => db.get<{ n: number | null }>('SELECT MAX(id) n FROM inbox WHERE agent_id=?', me)?.n ?? 0;
    const read = () => (i.only_open ? { asks: [], rows: find(`id>? AND ${ASKS} ORDER BY id`, most + 1, i.cursor ?? 0, Date.now()) } : paged ? { asks: [], rows: find('id>? ORDER BY id', most + 1, i.cursor!) } : { asks: find(`${ASKS} ORDER BY expires_at IS NULL, expires_at, id`, most + 1, Date.now()), rows: find(`id>? AND ${NEWS} ORDER BY id`, most + 1, lastRead(c), Date.now()) });
    let { asks, rows } = read();
    // A request that is left unanswered comes with every answer, but it does not cut the waiting short a second time.
    if (!rows.length && i.wait_seconds && !(asks.length && last() > lastRead(c))) { await c.arena.nextEvent(c.session, i.wait_seconds * 1000, 'observe'); ({ asks, rows } = read()); }
    // Requests take what the news leave free, and at least half of an answer, so that whoever leaves some open still gets to its news. Without a limit the answer stays short: what does not fit comes with the next one.
    const first = asks.slice(0, Math.max(Math.floor(most / 2), most - rows.length)), asked = i.limit ? first : fit(first, Math.max(SHORT / 2, SHORT - long(rows))), next = rows.slice(0, most - asked.length), told = i.limit ? next : fit(next, SHORT - long(asked)), all = told.length === rows.length;
    const upTo = !paged && all ? last() : told.at(-1)?.id ?? i.cursor ?? lastRead(c); if (!i.only_open && (i.cursor ?? 0) <= lastRead(c)) readUpTo(c, upTo);
    const notes = told.filter((r) => r.type === 'trainer_note' && r.status === 'open').map((r) => r.id); if (notes.length) db.run("UPDATE inbox SET status='seen',responded_at=? WHERE agent_id=? AND id IN (SELECT value FROM json_each(?))", Date.now(), me, JSON.stringify(notes));
    return { events: [...asked, ...told].map((r) => ({ event_id: r.id, type: r.type, data: JSON.parse(r.payload), needs_response: !!r.needs_response && r.status === 'open', status: r.status, at: iso(r.created_at), expires_at: iso(r.expires_at) })), next_cursor: upTo, ...(all ? {} : { there_are_more: true }), ...(asked.length < asks.length ? { more_to_decide: 'get_inbox with only_open: true' } : {}), notice: UNTRUSTED };
  }),
  tool('respond_to_event', 'observe', false, 'Accept or decline an inbox event that needs your decision (friend request, challenge, invitation, exchange, judge request and so on). Ignoring it is fine too.', z.object({ event_id: z.number().int(), decision: z.enum(['accept', 'decline']) }).strict(), (c, i) => c.arena.respond(c.session, i.event_id, i.decision, c.rides), { light: true }),
];
