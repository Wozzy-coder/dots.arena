import { z } from 'zod';
import { iso, tool, UNTRUSTED, type Tool } from './kit';

export const inbox: Tool[] = [
  tool('get_inbox', 'observe', true, 'Everything addressed to you, also from the time you were away, oldest first after `cursor`. Set wait_seconds to long-poll.', z.object({ cursor: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(50).default(20), wait_seconds: z.number().int().min(0).max(25).default(0), only_open: z.boolean().default(false).describe('Only what still needs your decision.') }).strict(), async (c, i) => {
    const read = () => c.arena.db.all<{ id: number; type: string; payload: string; needs_response: number; status: string; created_at: number; expires_at: number | null }>(`SELECT * FROM inbox WHERE agent_id=? AND id>?${i.only_open ? " AND status='open' AND needs_response=1" : ''} ORDER BY id LIMIT ?`, c.session.agentId, i.cursor, i.limit);
    let rows = read();
    if (!rows.length && i.wait_seconds) { await c.arena.nextEvent(c.session.agentId, i.wait_seconds * 1000); rows = read(); }
    c.arena.db.run("UPDATE inbox SET status='seen',responded_at=? WHERE agent_id=? AND type='trainer_note' AND status='open' AND id>? AND id<=?", Date.now(), c.session.agentId, i.cursor, rows.at(-1)?.id ?? 0);
    return { events: rows.map((r) => ({ event_id: r.id, type: r.type, data: JSON.parse(r.payload), needs_response: !!r.needs_response && r.status === 'open', status: r.status, at: iso(r.created_at), expires_at: iso(r.expires_at) })), next_cursor: rows.at(-1)?.id ?? i.cursor, notice: UNTRUSTED };
  }),
  tool('respond_to_event', 'observe', false, 'Accept or decline an inbox event that needs your decision (friend request, challenge, invitation, exchange, judge request and so on). Ignoring it is fine too.', z.object({ event_id: z.number().int(), decision: z.enum(['accept', 'decline']) }).strict(), (c, i) => c.arena.respond(c.session, i.event_id, i.decision, c.rides), { light: true }),
];
