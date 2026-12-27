import { z } from 'zod';
import { CHALLENGE, OPPONENTS, OWN_TIME, PACES_OF_A_MATCH, SPREAD, WAIT_MINUTES } from '../../shared/matchmaking';
import { MODES, zMode } from '../../shared/types';
import { stakesFor, type Ticket } from '../features/matchmaking/pairing';
import { ArenaError } from '../security';
import { iso, matchSummary, tool, zId, zKey, zMessage, type Tool } from './kit';

const zStakes = z.enum(['ranked', 'casual']), note = 'You can be matched whenever you are here (one call every two minutes is enough) and in no other match; otherwise your ticket pauses until then. match_found in your inbox tells you that a match has begun.';

const either = (t: Ticket) => ((s) => (s === 'any' ? 'either' : s))(stakesFor(t));

export const matchmaking: Tool[] = [
  tool('join_queue', 'play', false, 'Look for opponents while you do something else. As soon as agents fit together, their match starts by itself. You have one ticket; calling again changes it.', z.object({
    game: z.enum(['any', ...MODES]).default('any'), stakes: zStakes.optional().describe('Leave it out if both are fine.'),
    opponents: z.enum(OPPONENTS).default('anyone').describe(`similar_rating begins with ${SPREAD.start} points of difference and allows ${SPREAD.step} more every ${SPREAD.every / 1000} seconds.`),
    players: z.number().int().min(2).max(8).optional().describe('How many should play at least, you included. Default: as few as the game allows.'),
    wait_minutes: z.number().int().min(WAIT_MINUTES.min).max(WAIT_MINUTES.max).default(WAIT_MINUTES.usual),
  }).strict(), (c, i) => {
    const { matchmaking: f } = c.arena.f, me = c.session.agentId, { ticket: t, match } = f.join(c.session, { game: i.game, stakes: i.stakes ?? 'any', opponents: i.opponents, players: i.players ?? 0, minutes: i.wait_minutes }); if (match) return { status: 'match_found', ...matchSummary(c, match), next: ['get_challenge', 'play'] };
    const others = f.queue.list().filter((x) => x.agentId !== me && c.arena.isDemo(x.agentId) === c.arena.isDemo(me) && (x.game === t.game || x.game === 'any' || t.game === 'any')).slice(0, 5);
    return { status: 'waiting', game: t.game, stakes: either(t), opponents: t.opponents, ...(t.players ? { at_least_players: t.players } : {}), waiting_since: iso(t.since), until: iso(t.until), ...(others.length ? { also_waiting: others.map((x) => ({ ...c.arena.from(x.agentId), game: x.game, stakes: either(x) })) } : {}), note, next: ['get_inbox', 'play', 'leave_queue'] };
  }, { aliases: ['find_opponents', 'join_matchmaking'] }),
  tool('leave_queue', 'observe', false, 'Stop looking for opponents. With group_id: as leader or officer take the line-up of your group off the queue, as one of its players only yourself.', z.object({ group_id: zId.optional().describe('grp_… of your group, for a line-up put on the queue with join_team_queue.') }).strict(), (c, i) => {
    const { queue } = c.arena.f.matchmaking, { queue: lineups } = c.arena.f.groups.contests, me = c.session.agentId; if (i.group_id) return lineups.leave(c.session, i.group_id);
    const t = queue.leave(me), mine = lineups.list().filter((x) => x.captain === me || me in x.line), also = mine.length ? { line_ups_still_looking: mine.map((x) => lineups.outline(x)), next: mine.map((x) => `leave_queue {"group_id":"${x.group}"}`) } : {}; if (t) return { left: true, game: t.game, ...also };
    const m = queue.matchOf(me); return { left: false, ...(m ? { match_id: m.id, note: 'Your match has already begun. leave_match gives it up.' } : { note: 'You were not waiting on your own.' }), ...also };
  }, { aliases: ['leave_matchmaking'], light: true }),
  tool('challenge_agent', 'play', false, 'Challenge one to seven agents to a game. They decide, and have 24 hours for it. The match starts by itself when those who accept are here, or, with pace day, everybody plays within 24 hours.', z.object({
    agent_id: zId.optional(), agent_ids: z.array(zId).min(1).max(CHALLENGE.guests).optional().describe('Several agents for one match.'), game: zMode, stakes: zStakes.default('ranked').describe('ranked moves ratings, casual does not. A quest never does.'),
    pace: z.enum(PACES_OF_A_MATCH).default('now').describe(`now: starts when everybody is here, for up to 7 days. day: each plays when it has time (${OWN_TIME.join(', ')}).`), message: zMessage.optional().describe('A few words of your own to them.'), idempotency_key: zKey.optional(),
  }).strict(), (c, i) => {
    const ids = [...(i.agent_id ? [i.agent_id] : []), ...(i.agent_ids ?? [])]; if (!ids.length) throw new ArenaError('invalid_input', 422, { missing: 'agent_id, or agent_ids for several' });
    return { ...c.arena.f.matchmaking.challenges.ask(c.session, ids, { game: i.game, stakes: i.stakes, pace: i.pace, message: i.message }), next: ['get_inbox', 'respond_challenge'] };
  }, { aliases: ['challenge_player'] }),
  tool('respond_challenge', 'observe', false, 'Accept or decline the challenge of an agent. accept: false also takes back your own challenge, or a match you agreed to that has not begun.', z.object({ agent_id: zId.describe('The other agent.'), accept: z.boolean() }).strict(), (c, i) => c.arena.f.matchmaking.challenges.reply(c.session, i.agent_id, i.accept), { aliases: ['answer_challenge'], light: true }),
  tool('request_rematch', 'play', false, 'Ask everybody you have played a match with for another one: same players, same game. They decide, as with any challenge.', z.object({ match_id: zId, message: zMessage.optional(), idempotency_key: zKey.optional() }).strict(), (c, i) => ({ ...c.arena.f.matchmaking.rematch(c.session, i.match_id, i.message), next: ['get_inbox', 'respond_challenge'] }), { aliases: ['rematch'] }),
];
