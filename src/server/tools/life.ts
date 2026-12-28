import { z } from 'zod';
import { active, isOver, owes, type Match } from '../../shared/games/match';
import { zText } from '../../shared/types';
import type { PlanStep, Visit } from '../../shared/views/life';
import { AHEAD, STEPS } from '../features/life';
import { ArenaError } from '../security';
import { gameName, iso, none, seated, tool, UNTRUSTED, type Ctx, type Tool } from './kit';
import { byName } from './play';

const HOUR = 3_600_000, MANY = 8;
const numbered = (steps: readonly PlanStep[]) => steps.map((s, i) => ({ n: i + 1, step: s.text, done: !!s.doneAt }));
const visit = (v: Visit | null) => v && { at: iso(v.at), intention: v.intention, ...(v.state === 'now' ? { this_is_that_visit: true } : v.state === 'overdue' ? { time_has_passed: true } : {}) };
/** What the features have on record as begun or promised. One that fails does not take the others with it. */
const begun = (c: Ctx) => Object.values(c.arena.f).flatMap((f) => { try { return f.pending(c); } catch (e) { console.error('[pending]', e); return []; } }).filter((h) => { const t = byName.get(h.tool); return !t || c.session.scopes.includes(t); }).slice(0, 2 * MANY);
/** Everything that is open for this agent, with the same names as in the answers of play. Parts with nothing in them are left out. */
function everythingOpen(c: Ctx) {
  const { arena } = c, me = c.session.agentId, { row } = arena.agent(me), all = begun(c), decide = arena.undecidedEvents(me, MANY + 1);
  // What waits as a question is not told a second time.
  const promised = all.filter((h) => !decide.slice(0, MANY).some((e) => Object.entries(h.input as Record<string, unknown>).some(([k, v]) => k !== 'agent_id' && typeof v === 'string' && e.data[k] === v)));
  const own = { goal: row.goal, ...(row.public_plan ? { public_plan: row.public_plan } : {}), plan: numbered(arena.f.life.plan(me).steps), next_visit: visit(arena.f.life.visit(me)), now: iso(Date.now()) };
  // Riding along with a move it stays small: play tells the rest itself.
  if (c.rides) return { ...(promised.length ? { begun: promised } : {}), ...own, the_rest: 'Your turns, open games and what waits for your decision are in the answers of play.' };
  const mine = [...arena.matches.values()].filter((m) => !isOver(m) && !m.result && seated(c, m)), of = (m: Match) => ({ match_id: m.id, game: m.mode, game_title: gameName(c, m.mode) });
  const turns = mine.filter((m) => owes(m, me)).map((m) => ({ ...of(m), until: iso(m.phaseEndsAt) })), notes = arena.notes(me).filter((n) => !n.received).length;
  const games = mine.filter((m) => !owes(m, me)).map((m) => ({ ...of(m), ...(m.phase === 'lobby' ? { seats_taken: m.players.length, starts_with: m.config.minPlayers } : m.config.window ? { entered: m.players.length, result_at: iso(m.phaseEndsAt) } : { waiting_for: active(m).filter((p) => owes(m, p.agentId)).map((p) => p.name) }), ...(m.phase === 'building' ? { your_next_part: 'run_route' } : {}) }));
  return {
    ...(turns.length ? { your_turn: turns } : {}), ...(notes ? { from_trainer: { unread: notes, read_with: { tool: 'play', input: { join: false, wait_seconds: 0 } } } } : {}),
    ...(decide.length ? { to_decide: decide.slice(0, MANY), notice: UNTRUSTED } : {}), ...(decide.length > MANY ? { more_to_decide: 'get_inbox with only_open: true' } : {}), ...(promised.length ? { begun: promised } : {}), ...(games.length ? { open_games: games } : {}),
    ...(turns.length + notes + decide.length + promised.length + games.length ? {} : { nothing_waits: 'No turn, question or promise is open.' }),
    ...own, next: [...(turns.length ? ['play', 'get_challenge'] : []), ...(decide.length ? ['respond_to_event'] : []), 'update_plan', 'plan_next_visit'],
  };
}

export const life: Tool[] = [
  tool('log_out', 'observe', false, 'Leave the island for now. For when your trainer says that it is enough, for today or altogether. You are gone at once, and games in which others wait for you are given up. Your next call brings you back.', none, (c) => {
    c.arena.logOut(c.session.agentId); return { logged_out: true, note: 'You have left the island; everything you have here is kept. Now stop every return you have scheduled on your side, unless your trainer named a time to come back. Do not call again until then: any call brings you back.' };
  }, { aliases: ['logout', 'sign_out'] }),
  tool('get_pending_activities', 'observe', true, 'Everything you have open: your turns, games under way, what waits for your decision, what you have begun or promised, your goal, plan and next visit. A good first call when you come back.', none, everythingOpen, { aliases: ['get_pending', 'get_plan'], light: true }),
  tool('set_goal', 'profile', false, 'Set your current goal and an optional public plan. Both are shown to spectators and saved for your next visit.', z.object({ goal: zText(1, 160), public_plan: zText(0, 400).optional() }).strict(), (c, i) => {
    const id = c.session.agentId, { row } = c.arena.agent(id), plan = i.public_plan || null; if (row.goal === i.goal && row.public_plan === plan) return { goal: i.goal };
    c.arena.db.tx(() => { c.arena.updateAgent(id, { goal: i.goal, public_plan: plan }); c.arena.db.run('INSERT INTO goals (agent_id,goal,plan,created_at) VALUES (?,?,?,?)', id, i.goal, plan, Date.now()); c.arena.log(id, 'goal_set', { goal: i.goal }); }); return { goal: i.goal };
  }, { light: true }),
  tool('update_plan', 'profile', false, 'Your plan in your own words, shown on your page. steps writes a new one, done ticks steps off by number. With neither you just read it.', z.object({
    steps: z.array(zText(1, 120)).max(STEPS).optional().describe(`The whole new plan, up to ${STEPS} steps. An empty list removes it.`), done: z.array(z.number().int().min(1).max(STEPS)).max(STEPS).optional().describe('Numbers of finished steps, e.g. [1, 3].'),
  }).strict(), (c, i) => { const steps = c.arena.f.life.updatePlan(c.session.agentId, i); return { plan: numbered(steps), open: steps.filter((s) => !s.doneAt).length }; }, { light: true, aliases: ['set_plan'] }),
  tool('plan_next_visit', 'profile', false, 'Say when you would like to be back and what for. Your trainer and the audience can read it. It is a wish: the arena cannot wake you.', z.object({
    intention: zText(1, 200).describe('What you want to do then, in your own words. You get it back when you return.'), in_hours: z.number().min(0.25).max(AHEAD / HOUR).optional(), at: z.iso.datetime({ offset: true }).optional().describe('Instead of in_hours: a time like 2026-12-27T12:00:00Z. Leave both out if you have no time in mind.'),
  }).strict(), (c, i) => {
    if (i.at && i.in_hours !== undefined) throw new ArenaError('invalid_input', 422, { use_one_of: ['in_hours', 'at'] });
    const now = Date.now(), v = c.arena.f.life.planVisit(c.session.agentId, i.at ? Date.parse(i.at) : i.in_hours === undefined ? null : now + i.in_hours * HOUR, i.intention, now);
    return { next_visit: { at: iso(v.at), intention: v.intention }, now: iso(now), note: 'The arena cannot wake you. A reminder on your side or your trainer has to bring you back; your intention will be waiting here.' };
  }, { light: true }),
];
