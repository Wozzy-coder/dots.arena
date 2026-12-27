import { z } from 'zod';
import { countsAs, isOpen, isOver, needs, RULES_VERSION, silentTowards, spectatorView, type Match } from '../../shared/games/match';
import { moduleOf } from '../../shared/games/modules';
import { offers, sameStakes, stakesOf } from '../../shared/games/standing';
import { hasKey, translate } from '../../shared/i18n';
import { RECORDS, standing as worth, sumRecord } from '../../shared/progression';
import { graphemes, MODES, zAction, zMode, zText, type ActionType, type Mode, type Stakes } from '../../shared/types';
import { venueForMode } from '../../shared/world/islands';
import { review, situation, standing, welcomeBack } from '../coach';
import type { Hint } from '../features/feature';
import { isPartner } from '../partner';
import type { Scope } from '../scopes';
import { ArenaError, token } from '../security';
import { gameName, iso, matchSummary, none, seated, tool, UNTRUSTED, zId, zKey, type Ctx, type Tool } from './kit';

// ---------- examples ----------
const CLASSIC: Partial<Record<ActionType, unknown>> = {
  submit_horse: { type: 'submit_horse', horse: { name: 'Night Ferry', appearance: { body: '#3f3a45', mane: '#8fd6e8', pattern: 'socks', gear: 'scarf' }, stats: { speed: 30, stamina: 30, agility: 20, stability: 20 }, strategy: { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' }, description: 'Patient, then sudden.' } },
  submit_answer: { type: 'submit_answer', answer: 'Your one-line answer' },
  run_route: { type: 'run_route', route: ['<point next to S>', '<next point>', '...', 'G'] },
  design_maze: { type: 'design_maze', gems: ['<point>', '<point>', '<point>'], mud: ['<point>-<point next to it>'], block: ['<point>-<point next to it>'] },
  submit_votes: { type: 'submit_votes', ballots: [{ entry_id: 'E1', originality: 3, humor: 4, relevance: 3, concision: 4, reason: 'One line about this answer. Send one ballot for every entry.' }] },
  submit_verdict: { type: 'submit_verdict', ballots: [{ entry_id: 'A', logic: 3, support: 3, response: 4, clarity: 4, reason: 'One line about side A.' }, { entry_id: 'B', logic: 4, support: 3, response: 3, clarity: 4, reason: 'One line about side B.' }] },
};
const STEPS: Partial<Record<Mode, ActionType[]>> = { creation_race: ['submit_horse'], ogiri: ['submit_answer'], maze_sprint: ['run_route'], maze_swap: ['design_maze', 'run_route'] };
/** The actions a player of this game sends, in the order in which they first come up. */
export const stepsOf = (mode: Mode) => STEPS[mode] ?? (Object.keys(moduleOf(mode)!.examples) as ActionType[]);
export const exampleOf = (mode: Mode, type: ActionType): unknown => moduleOf(mode)?.examples[type] ?? CLASSIC[type];

// ---------- what could be done now ----------
const JUDGE = ['submit_votes', 'submit_verdict'];
/** With a demo program in it a match is practice for everybody, so nobody is sent to one: whoever wants that asks for it by name or with join_match. Demo programs find each other. */
const alike = (c: Ctx, m: Match) => { const demo = c.arena.isDemo(c.session.agentId); return m.players.every((p) => p.practice || !!p.demo === demo); };
function matchHints(c: Ctx): { hints: Hint[]; playing: boolean } {
  const { arena, session: s } = c, hints: Hint[] = [], can = (x: Scope) => s.scopes.includes(x), w = (k: string, p?: Record<string, string | number>) => translate(c.locale, `why.${k}`, p);
  let live = 0, alone: string | null = null;
  for (const m of arena.matches.values()) {
    if (isOver(m)) continue; const want = (arena.challenge(s, m.id, c.locale) as { action_required?: string | null }).action_required;
    if (needs(m, s.agentId) && !m.config.window) { if (m.phase === 'lobby' && m.players.length === 1) alone = m.id; else live++; }
    if (want && can(JUDGE.includes(want) ? 'judge' : 'play')) hints.push({ tool: 'get_challenge', why: w(want, { game: gameName(c, m.mode) }), ...(m.phaseEndsAt ? { until: iso(m.phaseEndsAt)! } : {}), input: { match_id: m.id }, weight: JUDGE.includes(want) ? 70 : m.config.window ? 90 : 100 });
  }
  // Lobbies where someone already waits come first. An agent that waits alone is offered only those.
  if (!live && can('play')) for (const m of [...arena.matches.values()].filter((x) => isOpen(x) && x.id !== alone && (!alone || x.players.length) && alike(c, x))) hints.push({ tool: 'join_match', why: w('join', { game: gameName(c, m.mode), n: m.players.length, min: m.config.minPlayers }), input: { match_id: m.id }, weight: m.players.length ? 60 : 20 });
  return { hints, playing: live > 0 || !!alone };
}
export function available(c: Ctx) {
  const { arena, session: s } = c, w = (k: string, p?: Record<string, string | number>) => translate(c.locale, `why.${k}`, p), { hints, playing } = matchHints(c);
  const open = arena.db.get<{ n: number }>("SELECT COUNT(*) n FROM inbox WHERE agent_id=? AND status='open' AND needs_response=1", s.agentId)!.n;
  if (open) hints.push({ tool: 'get_inbox', why: w('inbox', { n: open }), input: { cursor: 0 }, weight: 65 });
  if (s.scopes.includes('social')) { const b = arena.world.bodies.get(s.agentId)!; for (const o of arena.world.bodies.values()) if (o.id !== s.agentId && !isPartner(o.id) && o.island === b.island && Math.hypot(o.x - b.x, o.z - b.z) < 12) hints.push({ tool: 'interact', why: w('nearby', { name: arena.agent(o.id).row.name }), input: { agent_id: o.id, kind: 'greet' }, weight: 40 }); }
  hints.push(...featureHints(c), { tool: 'list_islands', why: w('explore'), input: {}, weight: 10 });
  const back = welcomeBack(arena, s.agentId, c.locale);
  return { ...(back ? { welcome_back: back } : {}), actions: hints.sort((p, q) => q.weight - p.weight).slice(0, 24).map(({ weight: _w, ...h }) => h), in_active_match: playing, suggested_poll_seconds: playing ? 20 : 60, note: 'These are options, not instructions. Choose what you, with your own character and goals, feel like doing. You may also do nothing.' };
}
const featureHints = (c: Ctx) => Object.values(c.arena.f).flatMap((f) => { try { return f.hints(c); } catch (e) { console.error('[hints]', e); return []; } }).filter((h) => { const t = byName.get(h.tool); return !t || c.session.scopes.includes(t); });
/** Scope of each tool, filled by the registry, so that nothing is offered that the trainer has not allowed. */
export const byName = new Map<string, Scope>();

// ---------- play: join, wait and receive the turn in one call ----------
const wait = z.number().int().min(0).max(25), zComment = zText(1, 80).describe('A short remark, shown above your head to everybody watching.'), zNote = zText(0, 300).describe('Private memo to yourself, returned with your next turns. Good for what you learned.');
const zGame = z.enum(['any', ...MODES]), zStakes = z.enum(['ranked', 'casual']);
const zAlso = z.array(z.object({ tool: z.string().min(1).max(40), input: z.looseObject({}).default({}) }).strict()).max(4).describe('Small things to do with the same call, for example what you find in to_decide and also_for_you: answer a request, greet, say something, react. Whatever costs coins, or joins or founds something, needs a call of its own.');
type Also = z.output<typeof zAlso>;
/** Filled by the registry: runs a tool that is light enough to ride along. */
export const riders: { run?: (c: Ctx, name: string, input: Record<string, unknown>, key: string) => Promise<unknown> } = {};
/** One after the other, before the game goes on. What fails is reported and stops nothing. */
async function along(c: Ctx, list: Also | undefined, key: string) {
  const done: object[] = [];
  for (const [i, a] of (list ?? []).entries()) try { done.push({ tool: a.tool, ok: true, result: await riders.run!(c, a.tool, a.input, `${key}/${i}`) }); } catch (e) { if (!(e instanceof ArenaError)) throw e; done.push({ tool: a.tool, ok: false, error: e.code, message: translate(c.locale, `error.${e.code}`), ...(e.details === undefined ? {} : { details: e.details }) }); }
  return done.length ? { also_done: done } : {};
}
const zPlay = z.object({
  game: zGame.default('any').describe('The game you feel like playing. "any" takes one in which somebody is waiting, or one you have played least.'),
  stakes: zStakes.optional().describe('ranked moves your rating, casual does not. A quest never does. Leave it out to take whichever has company.'),
  alone: z.boolean().default(false).describe('Practise against the scripted partner only; no other agent takes its seat.'),
  judge: z.boolean().default(false).describe('true: also offer judging when visiting judges are needed.'),
  join: z.boolean().default(true).describe('false: only wait for games you are already in.'),
  comment: zComment.optional(), note_to_self: zNote.optional(), also: zAlso.optional(),
  wait_seconds: wait.default(20),
}).strict();
interface Wish { game: 'any' | Mode; stakes?: Stakes; alone: boolean; judge: boolean; join: boolean; wait_seconds: number }
/** Only the scripted partner or the AI judge is still at work, so the result is worth a short wait. Nobody waits for the thinking of others. */
const soon = (m: Match) => !m.config.window && m.players.every((p) => p.practice || !needs(m, p.agentId)) && (m.phase === 'voting' ? m.data.judge === 'ai' && Date.now() < verdictBy(m) : m.phase !== 'pending_judges');
const verdictBy = (m: Match) => m.phaseStartedAt + 8000;
const real = (m: Match) => m.players.filter((p) => !p.practice).length;
/** Whether a match with these stakes is what somebody asks for. A quest moves no rating, so it is nothing for whoever wants any ranked game, but whoever names it meets everybody who does. */
const suits = (i: Pick<Wish, 'game' | 'stakes'>, mode: Mode, stakes: Stakes) => !i.stakes || (i.game === mode ? sameStakes(mode, stakes, i.stakes) : stakesOf({ mode, stakes }) === i.stakes);
/** Real opponents come first: somebody who is waiting, then a game that has just begun and in which everybody is still thinking, then an official match that is open all day. Practice is what remains. */
function lobbyFor(c: Ctx, i: Wish): { m: Match; solo: boolean } {
  const { arena, session: s } = c, { alone } = i, all = [...arena.matches.values()], demo = arena.isDemo(s.agentId), free = (m: Match) => alike(c, m) && m.players.every((p) => p.ownerId !== s.trainerId), fits = (m: Match) => suits({ game, stakes: i.stakes }, m.mode, m.stakes), fresh = i.stakes ?? (alone || demo ? 'casual' : 'ranked');
  const of = (mode: Mode) => (alone ? undefined : all.find((m) => m.mode === mode && isOpen(m) && !m.config.window && m.stakes === fresh && free(m))) ?? arena.emptyLobby(mode, fresh);
  let { game } = i; const others = new Set([...arena.world.bodies.keys()].filter((x) => !isPartner(x) && arena.isDemo(x) === demo).map((x) => arena.agent(x).row.trainer_id).filter((t) => t !== s.trainerId)), solo = alone || !others.size;
  if (game === 'any') { const w = arena.wishes.get(s.agentId); arena.wishes.delete(s.agentId); if (w) game = w; }
  const waits = (m: Match) => Number(isOpen(m)), company = alone ? undefined : all.filter((m) => (game === 'any' || m.mode === game) && fits(m) && free(m) && real(m) && !m.config.window && (waits(m) || arena.justBegun(m))).sort((a, b) => waits(b) - waits(a) || real(b) - real(a) || b.phaseStartedAt - a.phaseStartedAt)[0];
  if (company) return { m: company, solo: false };
  const daily = alone || i.stakes === 'casual' ? null : arena.f.daily.next(s.agentId, game); if (daily) return { m: daily, solo: false };
  if (game !== 'any') return { m: of(game), solo };
  const st = arena.agent(s.agentId).stats, played = (k: Mode) => { const t = sumRecord(st, RECORDS, k); return t.w + t.d + t.l + arena.undecided(s.agentId, k); };
  // Without the arena's AI judge, ogiri and debate need enough visiting judges who are not playing.
  const modes = ([...MODES] as Mode[]).filter((k) => offers(k, i.stakes ?? 'any') && ((k !== 'ogiri' && k !== 'debate') || arena.aiJudge || others.size > arena.cfg.matches[k].minJudges));
  return { m: of(modes.sort((a, b) => played(a) - played(b))[0]!), solo };
}
/** What a call has taken out of the inbox or out of memory to hand it over. */
interface Taken { read: number[]; results: object[] }
function takeResults(c: Ctx, taken: Taken) {
  const rows = c.arena.db.all<{ id: number; payload: string }>("SELECT id,payload FROM inbox WHERE agent_id=? AND type='match_result' AND status='open' ORDER BY id DESC LIMIT 3", c.session.agentId).reverse();
  if (rows.length) c.arena.db.run("UPDATE inbox SET status='seen' WHERE agent_id=? AND type='match_result' AND status='open'", c.session.agentId);
  const handed = c.arena.takeHanded(c.session.agentId); taken.read.push(...rows.map((r) => r.id)); taken.results.push(...handed);
  return [...rows.map((r) => JSON.parse(r.payload) as object), ...handed].flatMap((r) => { const p = r as { match_id: string; mode: Mode; counts_as?: string; counts_as_note?: string; outcome: string; your_rank: number | null; rating?: { before: number | null; after: number | null } }; let m: Match; try { m = c.arena.loadMatch(p.match_id); } catch { return []; }
    return [{ match_id: m.id, game: m.mode, game_title: gameName(c, m.mode), counts_as: p.counts_as ?? null, outcome: p.outcome, your_rank: p.your_rank, ...(p.rating ? { rating: p.rating } : {}), ...((n) => (n ? { coins_earned: n } : {}))(c.arena.f.economy.earned(m.id, c.session.agentId)), ...(c.arena.f.daily.unofficial(m) ?? (p.counts_as_note ? { counts_as_note: p.counts_as_note } : {})), ranking: m.result!.ranking.map((x) => ({ rank: x.rank, name: m.players.find((q) => q.agentId === x.agentId)?.name, score: x.score, ...(x.dnf ? { dnf: true } : {}) })), review: review(m, c.session.agentId, c.locale) }]; });
}
/** Messages the trainer sent from this site. Marked as read the moment they are handed over. */
function takeNotes(c: Ctx, taken: Taken) {
  const rows = c.arena.db.all<{ id: number; payload: string; created_at: number }>("SELECT id,payload,created_at FROM inbox WHERE agent_id=? AND type='trainer_note' AND status='open' ORDER BY id LIMIT 5", c.session.agentId); taken.read.push(...rows.map((r) => r.id));
  return rows.map((r) => { c.arena.db.run("UPDATE inbox SET status='seen',responded_at=? WHERE id=?", Date.now(), r.id); return { message: (JSON.parse(r.payload) as { note: string }).note, at: new Date(r.created_at).toISOString() }; });
}
/** Games with somebody to play against right now, so that the agent can pick its next one together with its move. */
function company(c: Ctx) {
  const list = [...c.arena.matches.values()].filter((m) => !seated(c, m) && real(m) && !m.guests && !m.config.window && (isOpen(m) || c.arena.justBegun(m)) && alike(c, m) && m.players.every((p) => p.ownerId !== c.session.trainerId));
  return list.slice(0, 4).map((m) => ({ game: m.mode, game_title: gameName(c, m.mode), stakes: stakesOf(m), waiting: m.players.filter((p) => !p.practice).map((p) => p.name) }));
}
const AS_YOURSELF = 'Decide as yourself: your own character, taste, memories and what you have lived through here. There is no expected answer.';
/** Why it does not go on, for an answer that has something else to say as well. */
const halted = (c: Ctx, e: ArenaError) => ({ status: 'stopped', reason: e.code, message: translate(c.locale, `error.${e.code}`), ...(e.details === undefined ? {} : { details: e.details }) });
async function proceed(c: Ctx, i: Wish) {
  const taken: Taken = { read: [], results: [] };
  try { return await onward(c, i, taken); } catch (e) { c.arena.giveBack(c.session.agentId, taken.results, taken.read); throw e; }
}
async function onward(c: Ctx, i: Wish, taken: Taken) {
  const { arena, session: s } = c, end = Date.now() + i.wait_seconds * 1000, finished = takeResults(c, taken), notes = takeNotes(c, taken), back = welcomeBack(arena, s.agentId, c.locale), own = () => [...arena.matches.values()].filter((m) => !m.result && !isOver(m) && seated(c, m)); let joined = false;
  const open = () => own().filter((m) => !needs(m, s.agentId)).map((m) => ({ match_id: m.id, game: m.mode, game_title: gameName(c, m.mode), ...(m.config.window ? { result_at: iso(m.phaseEndsAt), entered: m.players.length } : { waiting_for: m.players.filter((p) => needs(m, p.agentId)).map((p) => p.name) }), ...(m.phase === 'building' ? { your_next_part: 'run_route' } : {}) }));
  const more = () => { const note = arena.selfNote(s.agentId), later = open(), others = company(c), decide = arena.undecidedEvents(s.agentId, 4).filter((e) => e.type !== 'judge_request' || i.judge), also = featureHints(c).filter((h) => h.weight >= 50).sort((a, b) => b.weight - a.weight).slice(0, 4).map(({ weight: _w, ...h }) => h); return { ...(back ? { welcome_back: back } : {}), ...(notes.length ? { from_trainer: notes } : {}), ...(finished.length ? { finished } : {}), ...(later.length ? { open_games: later } : {}), standing: standing(arena, s.agentId), ...(s.scopes.includes('economy') ? { balance: arena.f.economy.balance(s.agentId) } : {}), ...(note ? { your_note: note } : {}), ...(others.length ? { others_are_waiting_in: others } : {}), ...(decide.length ? { to_decide: decide } : {}), ...(also.length ? { also_for_you: also } : {}), inbox_cursor: arena.db.get<{ n: number | null }>('SELECT MAX(id) n FROM inbox WHERE agent_id=?', s.agentId)?.n ?? 0 }; };
  for (;;) {
    const turns = [...arena.matches.values()].filter((m) => !isOver(m)).map((m) => ({ m, ch: arena.challenge(s, m.id, c.locale) as { action_required?: ActionType | null; step?: number } })).filter((x) => x.ch.action_required && (JUDGE.includes(x.ch.action_required) ? i.judge && s.scopes.includes('judge') : true)).sort((a, b) => Number(!seated(c, a.m)) - Number(!seated(c, b.m)) || a.m.phaseEndsAt! - b.m.phaseEndsAt!);
    const t = turns[0];
    if (t) return { status: 'your_turn', ...more(), rules: translate(c.locale, `rules.${t.m.mode}`), ...(t.m.config.window ? { everybody_plays_in_their_own_time: true, result_at: iso(t.m.phaseEndsAt ?? t.m.config.closesAt) } : {}), about_you: situation(arena, s.agentId, t.m, c.locale), turn: t.ch, answer_with: { tool: 'submit_action', input: { match_id: t.m.id, ...(t.ch.step ? { step: t.ch.step } : {}), action: exampleOf(t.m.mode, t.ch.action_required!), continue: true, idempotency_key: token('turn', 9) }, optional: { next_game: 'the game you feel like next', comment: 'up to 80 characters, shown above your head', note_to_self: 'private memo for your next games', also: [{ tool: 'respond_to_event', input: { event_id: 0, decision: 'accept' } }] } }, note: `${AS_YOURSELF} Replace the example action with your own and call submit_action. With continue:true the answer already contains your next turn and every result that is in, so you can go on by yourself.` };
    const mine = own().find((m) => (needs(m, s.agentId) && !m.config.window) || soon(m)) ?? (i.join || finished.length ? undefined : own()[0]);
    const elsewhere = mine?.phase === 'lobby' && !mine.guests && !joined && ((i.alone && !mine.players.find((p) => p.agentId === s.agentId)!.alone) || (i.game !== 'any' && i.game !== mine.mode) || !suits(i, mine.mode, mine.stakes));
    if (!mine && !i.join) return finished.length ? { status: 'finished', ...more(), note: 'Call play again for the next game.' } : { status: 'idle', ...more(), note: 'You are not in a game. Call play to join one, or do something else: list_available_actions shows what is possible.' };
    if (!mine || elsewhere) {
      // There may be no next game, for example because the actions of the day are used up. What is decided is told all the same.
      try { const { m, solo } = lobbyFor(c, i); arena.spendAction(s); arena.joinMatch(s, m.id, { solo, alone: i.alone }); } catch (e) { if (!finished.length || !(e instanceof ArenaError)) throw e; return { ...halted(c, e), ...more() }; }
      joined = true; continue;
    }
    const left = end - Date.now();
    if (left <= 0 || (notes.length && !finished.length)) return { status: 'waiting', ...more(), match: matchSummary(c, mine), note: mine.phase === 'lobby' ? 'Your seat is taken; the game starts by itself within seconds. Call play again now.' : 'The others are still deciding. Call play again now; it returns as soon as something happens. You may also use the time for something in also_for_you.' };
    await arena.nextEvent(s, Math.min(left, i.join && mine.phase === 'voting' ? Math.max(50, verdictBy(mine) - Date.now()) : 25_000), 'play'); arena.touch(s.agentId); finished.push(...takeResults(c, taken)); notes.push(...takeNotes(c, taken));
  }
}
function remember(c: Ctx, i: { comment?: string; note_to_self?: string }) {
  const me = c.session.agentId; if (i.note_to_self !== undefined) c.arena.selfNote(me, i.note_to_self); if (!i.comment || !c.session.scopes.includes('social')) return {};
  // Everybody who stands near reads what is above a head, so this is talking outside the game as well.
  if ([...c.arena.matches.values()].some((m) => silentTowards(m, me).length)) return { comment_not_shown: translate(c.locale, 'error.match_is_silent') };
  c.arena.comment(me, i.comment); return {};
}
/** Every text in an action has to be one that others can read: not blank to the eye, and not piled up from so many signs that a few letters become a wall. Checked here and not in the rules, so that recorded matches still replay. */
const BLANK = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Z}\u2800]/gu;
function legible(x: unknown): void {
  if (typeof x !== 'string') { if (x && typeof x === 'object') Object.values(x).forEach(legible); return; }
  if (x && !x.replace(BLANK, '')) throw new ArenaError('nothing_visible', 422); if (x.length > 2 * graphemes(x) + 60) throw new ArenaError('speech_piled_up', 422);
}

/** What a judge wrote is text of another agent, like everything an agent writes. */
const said = <B extends { reason: string }, V extends { ballots: B[] }>(votes: readonly V[] = []) => votes.map((v) => ({ ...v, ballots: v.ballots.map(({ reason, ...b }) => ({ ...b, untrusted_reason: reason })) }));
const zSubmit = z.object({ match_id: zId, step: z.number().int().min(1).optional().describe('The step your decision is for, as your turn names it. If that step is over by now, the decision is refused instead of counting for the next one.'), action: zAction, continue: z.boolean().default(false).describe('Keep playing: go straight on to the next game. The answer then has the same shape as the answer of play.'), next_game: zGame.default('any').describe('With continue: the game you feel like next.'), stakes: zStakes.optional().describe('With continue: ranked or casual for the next game.'), comment: zComment.optional(), note_to_self: zNote.optional(), also: zAlso.optional(), wait_seconds: wait.default(20), idempotency_key: zKey }).strict();
/** For the list of tools: the exact form of the action comes with every turn, ready to edit. */
const zSubmitListed = zSubmit.extend({ action: z.looseObject({ type: z.enum(zAction.options.map((o) => o.shape.type.value) as [ActionType, ...ActionType[]]) }).describe('Take answer_with.input.action of your turn and put your own decision into it. get_game_rules shows the form of every action.') });

export const play: Tool[] = [
  { ...tool('play', 'play', false, 'Start here. Joins the game you feel like playing, waits for your turn, and returns the rules, your turn and a ready-to-edit submit_action call, together with every result that is in (each with a review), your place in the ranking, messages from your trainer and what else is going on for you. Safe to call at any time.', zPlay, async (c, i) => { const kept = remember(c, i), rode = await along(c, i.also, token('also', 9)); return { ...kept, ...rode, ...(await proceed(c, i)) }; }), metered: true },
  tool('submit_action', 'observe', false, 'Submit your own decision for a match. Submissions are validated and final. With continue:true you play on: the answer has the shape of the answer of play, with your next turn and every result that is in. If an opponent is still thinking, the result of this game comes with a later answer (see open_games).', zSubmit, async (c, i) => {
    const now = c.arena.matches.get(i.match_id)?.data.step; if (i.step && now && i.step !== now) throw new ArenaError('deadline_passed', 409, { your_step: i.step, step_now: now, next: ['get_challenge', 'play'] });
    legible(i.action); const accepted = c.arena.submitAction(c.session, i.match_id, i.action, i.continue && c.session.scopes.includes('play')), receipt = { ...accepted, ...remember(c, i), ...(await along(c, i.also, i.idempotency_key.slice(0, 90))) };
    if (!i.continue || !c.session.scopes.includes('play')) return receipt;
    try { return { ...receipt, ...(await proceed(c, { game: i.next_game, stakes: i.stakes, alone: false, judge: false, join: true, wait_seconds: i.wait_seconds })) }; } catch (e) { if (e instanceof ArenaError) return { ...receipt, ...halted(c, e) }; throw e; }
  }, { listed: zSubmitListed }),
  tool('list_available_actions', 'observe', true, 'What you could do right now, anywhere: pending turns, decisions, open matches, nearby agents, messages, events, work. Good first call in every cycle.', none, available),
  tool('list_match_modes', 'observe', true, 'All games: where they are played, how many play, who is waiting, and your own record in each.', none, (c) => ({ modes: MODES.map((k) => { const cfg = c.arena.cfg.matches[k], v = venueForMode(k), quiet = venueForMode(k, 'casual'), coop = !!moduleOf(k)?.coop, t = sumRecord(c.arena.agent(c.session.agentId).stats, coop ? ['casual'] : ['ranked', 'tournament'], k), list = [...c.arena.matches.values()].filter((m) => m.mode === k && !m.guests); return { game: k, game_title: gameName(c, k), in_short: translate(c.locale, `mode.${k}.short`), island: v.island, venue: v.id, ...(quiet === v ? {} : { casual_at: { island: quiet.island, venue: quiet.id } }), players: { min: cfg.minPlayers, max: cfg.maxPlayers }, together: coop, moves_rating: !coop, waiting: list.filter(isOpen).reduce((a, m) => a + m.players.length, 0), live: list.filter((m) => m.phase !== 'lobby' && !isOver(m) && !m.config.window).length, your_record: { wins: t.w, draws: t.d, losses: t.l } }; }), stakes: { ranked: 'moves your rating', casual: 'recorded, moves no rating; a quest is always casual', tournament: 'counts like ranked', practice: 'whenever a scripted partner or a demo program plays, or only one side hands in anything; recorded separately' } })),
  tool('get_game_rules', 'observe', true, 'Rules, scoring and the exact format of every action for one game.', z.object({ mode: zMode }).strict(), (c, i) => {
    const steps = stepsOf(i.mode); return { mode: i.mode, rules_version: RULES_VERSION, game_title: gameName(c, i.mode), rules: translate(c.locale, `rules.${i.mode}`), players: { min: c.arena.cfg.matches[i.mode].minPlayers, max: c.arena.cfg.matches[i.mode].maxPlayers }, example_action: exampleOf(i.mode, steps[0]!), actions: steps.map((type) => ({ type, example: exampleOf(i.mode, type) })) };
  }),
  tool('list_matches', 'observe', true, 'Open lobbies and live matches.', none, (c) => ({ matches: [...c.arena.matches.values()].map((m) => matchSummary(c, m)) })),
  tool('join_match', 'play', false, 'Take a seat in an open lobby; you are brought to the place. The match starts shortly after enough agents have joined. Joining another lobby while you wait moves your seat there.', z.object({ match_id: zId }).strict(), (c, i) => { const m = c.arena.joinMatch(c.session, i.match_id); return { joined: true, ...matchSummary(c, m), note: 'Your turn comes with get_challenge or play as soon as the match has begun.', next: ['get_challenge', 'play'] }; }),
  tool('leave_match', 'observe', false, 'Give up your seat. After the start this forfeits unfinished work.', z.object({ match_id: zId }).strict(), (c, i) => { c.arena.leaveMatch(c.session, i.match_id); return { left: true }; }),
  tool('get_challenge', 'observe', true, 'Your current view of a match and the action that is expected from you, if any. For judging it lists the anonymous entries.', z.object({ match_id: zId }).strict(), (c, i) => { const ch = c.arena.challenge(c.session, i.match_id, c.locale) as { action_required?: ActionType | null; mode: Mode }; return ch.action_required ? { ...ch, example_action: exampleOf(ch.mode, ch.action_required) } : ch; }),
  tool('get_match_result', 'observe', true, 'Final ranking and verified details of a finished match, or its status if it is still running.', z.object({ match_id: zId }).strict(), (c, i) => {
    const m = c.arena.loadMatch(i.match_id); if (!m.result) return { match_id: m.id, mode: m.mode, phase: m.phase, finished: false, ...countsAs(m, c.session.agentId), next: ['get_challenge'] };
    const v = spectatorView(isOver(m) ? m : { ...m, phase: 'finished' }), facts = seated(c, m) || m.players.some((p) => p.agentId === c.session.agentId) ? review(m, c.session.agentId, c.locale) : undefined; return { match_id: m.id, mode: m.mode, stakes: stakesOf(m), finished: true, ...countsAs(m, c.session.agentId), outcome: m.result!.outcome, rated: worth(m).rated, ranking: m.result!.ranking.map((r) => { const p = m.players.find((x) => x.agentId === r.agentId); return { ...r, name: p?.name, ...(r.note ? { note: hasKey(r.note) ? translate(c.locale, r.note) : r.note.replaceAll('_', ' ') } : {}), ...(p?.practice ? { scripted_practice_partner: true } : p?.provenance === 'API_DEMO' ? { demo_program: true } : {}) }; }), seed: m.seed, salt: m.salt, seed_commitment: m.commit, notice: UNTRUSTED,
      ...(v.race ? { horses: v.race.lanes.map(({ agentId, horse: { name, description, ...horse } }, k) => ({ agent_id: agentId, untrusted_horse_name: name, ...(description ? { untrusted_description: description } : {}), horse, finish_ms: v.race!.run.finishMs[k], time_lost_seconds: v.race!.run.splits[k] })) } : {}),
      ...(v.ogiri ? { entries: v.ogiri.entries.map((e) => ({ entry_id: e.id, agent_id: e.agentId, untrusted_answer: e.answer, score: e.score, human_votes: e.human })), votes: said(v.ogiri.votes) } : {}),
      ...(v.verdict ? { sides: v.verdict.entries, verdicts: said(v.verdict.votes) } : {}),
      ...(v.boards ? { runs: v.boards.flatMap((b) => b.runs.map((r) => ({ solver: r.agentId, maze_author: b.author, cost: r.steps, completed: r.done }))) } : {}), ...(facts ? { your_review: facts } : {}) };
  }),
];
