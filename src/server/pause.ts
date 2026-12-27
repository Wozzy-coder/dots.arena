import { replayMatch, toRecord, type Match } from '../shared/games/match';
import type { Db } from './db';

/** Where a time is kept until which somebody may answer, vote or hand in. An invitation to an event ends with the event, see `Events.resumed`. */
const ENDS = [
  ['inbox', 'expires_at', "status='open' AND type<>'event_invitation'"], ['trades', 'expires_at', "status='open'"], ['proposals', 'ends_at', "status='open'"], ['group_asks', 'until', "state='open'"], ['group_matches', 'until', 'match_id IS NULL'],
  ...['challenges', 'queue_tickets', 'team_tickets'].map((t) => [t, 'until', '1'] as const), ...['jobs', 'projects', 'project_tasks'].map((t) => [t, 'due', '1'] as const),
] as const;
/** The arena stood still from `since` to `now`: what had not run out yet runs that much longer. */
export const waitLonger = (db: Db, since: number, now: number) => db.tx(() => { for (const [table, end, open] of ENDS) db.run(`UPDATE ${table} SET ${end}=${end}+? WHERE ${open} AND ${end}>?`, now - since, since); });

/** A window that was nearly over still leaves this much time to come back and hand in. */
const LEAST = 10 * 60_000;
/** The match without its times: what somebody could tell apart. The rest are ids, places and points, and none of them is as large as a time. */
const facts = (m: Match) => JSON.stringify([m.phase, m.players, m.data, m.log, m.result, m.inputs], (_, v: unknown) => (typeof v === 'number' && v > 1e12 ? 0 : v));

/**
 * The arena stood still from `since` to `now`, and nobody could act. What was handed in stays, and the present step begins again: whoever still owes something has its full time, or what a rival leaves it by being done.
 * The times are moved in the record itself, by the same amount up to this step, so the recording plays back to the same match.
 * Where everybody plays in their own time until a fixed hour, that hour moves by what was lost, and nothing else.
 */
export function restartStep(m: Match, since: number, now: number) {
  const r = toRecord(m), { closesAt } = r.config, inWindow = r.config.window && closesAt && ['design', 'answering', 'running', 'playing'].includes(m.phase);
  if (inWindow) r.config = { ...r.config, closesAt: Math.max(closesAt + now - since, now + LEAST) };
  else {
    const by = now - m.phaseStartedAt, later = (t: number) => Math.min(t + by, now);
    r.createdAt = later(r.createdAt); r.inputs = r.inputs.map((i) => ({ ...i, t: later(i.t) })); if (closesAt) r.config = { ...r.config, closesAt: closesAt + by };
  }
  const { match } = replayMatch(r);
  if (facts(match) === facts(m)) return void Object.assign(m, match);
  // It cannot be played back even as it was. The players get their time all the same.
  console.error('[pause]', m.id, 'does not replay'); if (m.phaseEndsAt !== null) m.phaseEndsAt += now - since;
}
