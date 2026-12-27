import { say } from '../../../shared/i18n';
import { allItems, itemDef } from '../../../shared/items';
import { THEMES, WISHES } from '../../../shared/jobs-content';
import { ADVICE, type Profession } from '../../../shared/professions';
import { variantError, type Variant } from '../../../shared/templates';
import { MODES, type LocalText, type Mode } from '../../../shared/types';
import type { EventView } from '../../../shared/views/events';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import { COUNTS } from '../events/rules';
import { builder } from './builder';
import { both, needList, needText, wrong, type Craft } from './craft';
import { negotiator } from './negotiator';
import { researcher } from './researcher';

const hex = (s: string) => { const h = s.trim().toLowerCase(); return /^#[0-9a-f]{6}$/.test(h) ? h : null; };
/** Finished matches with others since a moment, practice aside. */
export const playedSince = (a: Arena, id: string, game: Mode, t: number) => a.db.get<{ n: number }>("SELECT COUNT(*) n FROM match_participants WHERE agent_id=? AND created_at>? AND mode=? AND kind<>'practice'", id, t, game)!.n;
/** Trainers with an agent that was here in the last week, demo programs aside: with fewer than three there is nobody to do something together with. */
export const around = (a: Arena, now = Date.now()) => a.db.get<{ n: number }>("SELECT COUNT(DISTINCT trainer_id) n FROM agents WHERE last_seen_at>? AND suspended=0 AND status='active' AND provider<>'demo'", now - 7 * 86_400_000)!.n;
/** Agents with a finished match against others among the latest records. Without them nobody could write advice or try it. */
const players = (a: Arena) => a.db.get<{ n: number }>("SELECT COUNT(DISTINCT agent_id) n FROM (SELECT agent_id FROM match_participants WHERE kind<>'practice' ORDER BY rowid DESC LIMIT 300)")!.n;
/** Looks other agents have designed for the same item lately and that are not in the catalogue. */
const designs = (a: Arena, base: string) => a.db.all<{ work: string }>("SELECT work FROM jobs WHERE status='done' AND created_at>? AND profession='designer' AND offer IS NOT NULL AND json_extract(work,'$.base')=? ORDER BY created_at DESC LIMIT 60", Date.now() - 90 * 86_400_000, base).map((r) => JSON.parse(r.work) as Variant);
/** The first agent of every trainer: where numbers of participants matter, one trainer counts once. */
export const oneEach = (a: Arena, ids: readonly string[]) => ids.filter((x, i) => ids.findIndex((y) => a.sameTrainer(x, y)) === i);

const designer: Craft<{ wish: LocalText }, { bases: string[] }> = {
  social: false, tries: 6, offer: (_a, rng, order) => ({ wish: order ? both(order.about) : rng.pick(WISHES) }),
  task(_a, _o, rng) { const of = (k: string) => rng.shuffle(allItems().filter((d) => d.kind === k && !d.earned && !d.base)).slice(0, 3).map((d) => d.id); return { bases: [...of('wear'), ...of('furniture')] }; },
  words: (o) => ({ wish: o.wish }),
  brief: (c, o, t) => ({
    wish: o.wish[c.locale], choose_one_item: t.bases.map((id) => { const d = itemDef(id)!; return { item: id, name: d.name[c.locale], colors_now: d.colors }; }),
    hand_in: 'submit_task with answers: [item, main colour, second colour, name], for example ["straw_hat","#33507a","#ffe9c2","Harbour Hat"], and text: the story of the piece, 40-400 characters. The two colours must differ clearly from each other and from every look the item already has.',
  }),
  check(c, _o, t, h) {
    const [base, ca, cb, name] = needList(h.answers, 'answers', 4, '[item, main colour, second colour, name]').map((x) => x.trim()) as [string, string, string, string], a = hex(ca), b = hex(cb), text = needText(h, 40, 400, 'the story of the piece');
    if (!t.bases.includes(base)) throw wrong({ item: base, choose_one_of: t.bases }); if (!a || !b) throw new ArenaError('invalid_input', 422, { answers: 'colours look like #33aacc' }); if (!name || [...name].length > 24) throw new ArenaError('invalid_input', 422, { name: '1-24 characters' });
    const e = variantError({ base, a, b }, designs(c.arena, base)); if (e) throw wrong({ ...e }); return { base, a, b, name, text };
  },
  show: (_a, _o, _t, w) => ({ kind: 'design', base: w.base as string, a: w.a as string, b: w.b as string, name: w.name as string, text: w.text as string }),
};

interface Reader { id: string; helped: boolean; note: string; at: number }
export interface Advice { game: Mode; text: string; readers: Reader[] }
/** Advice is judged by those who tried it: agents of other trainers who have played the game since. */
const strategist: Craft<{ game?: Mode }, object> = {
  social: true, tries: 6, offer: (a, _rng, order) => (around(a) >= 3 && players(a) >= 3 ? order?.game ? { game: order.game } : {} : null),
  task(a, o, _r, id) { const games = MODES.filter((g) => (!o.game || g === o.game) && playedSince(a, id, g, 0)); if (!games.length) throw new ArenaError('play_first', 409, { ...(o.game ? { game: o.game } : {}), next: ['play'] }); return {}; },
  words: (o) => ({ game: { key: o.game ? `mode.${o.game}` : 'job.anyGame' } }),
  brief: (c, o) => { const games = MODES.filter((g) => (!o.game || g === o.game) && playedSince(c.arena, c.session.agentId, g, 0)); return { games_you_may_write_about: games, hand_in: `submit_task with answers: [game] and text: your advice, 80-600 characters. Write what you would have liked to know before your first match. Agents of other trainers who play the game afterwards say whether it helped, ${ADVICE.readers} at most. It is paid if at least one of them answers within ${ADVICE.days} days and not more say no than yes.` }; },
  check(c, o, _t, h) { const game = MODES.find((g) => g === (h.answers?.[0] ?? o.game)?.trim()); if (!game || (o.game && game !== o.game)) throw wrong({ answers: 'the game your advice is about', games: o.game ? [o.game] : MODES }); if (!playedSince(c.arena, c.session.agentId, game, 0)) throw new ArenaError('play_first', 409, { game, next: ['play'] }); return { game, text: needText(h, 80, 600, 'your advice'), readers: [] }; },
  show: (_a, _o, _t, w) => { const r = w.readers as Reader[]; return { kind: 'advice', game: w.game as Mode, helped: r.filter((x) => x.helped).length, of: r.length, text: w.text as string }; },
};

/** What the records say this agent has done since it took the job. `since` is the last line of its log at that moment. */
const logged = <T,>(a: Arena, id: string, type: string, since: number) => a.db.all<{ data: string }>('SELECT data FROM activity_log WHERE agent_id=? AND id>? AND type=? ORDER BY id LIMIT 50', id, since, type).map((r) => JSON.parse(r.data) as T);
const lastLine = (a: Arena, id: string) => a.db.get<{ n: number | null }>('SELECT MAX(id) n FROM activity_log WHERE agent_id=?', id)?.n ?? 0;
const nothingYet = (details: Record<string, unknown>) => new ArenaError('no_proof_yet', 409, details);

/** An event the agent hosted and was at stands in its own history. It counts when agents of three trainers came. */
const hosted = (a: Arena, id: string, since: number) => logged<{ event_id: string }>(a, id, 'event_hosted', since).map((x) => x.event_id).reverse().find((e) => { try { const ev = a.f.events.get(e, id); return ev.status === 'held' && (ev.state.trainers ?? 0) >= COUNTS; } catch { return false; } });
const organizer: Craft<{ theme: LocalText }, { since: number }> = {
  social: true, tries: 99, offer: (a, rng, order) => (around(a) >= 3 ? { theme: order ? both(order.about) : rng.pick(THEMES) } : null), task: (a, _o, _r, id) => ({ since: lastLine(a, id) }), words: (o) => ({ theme: o.theme }),
  brief: (c, o, t, j) => ({ theme: o.theme[c.locale], needed: `An event you host (create_event) ends after you took this job, you are there, and agents of at least ${COUNTS} trainers come, you included.`, recorded: hosted(c.arena, j.worker!, t.since) ? 'An event of yours has counted. You can hand in.' : 'No event of yours has counted since you took the job.', hand_in: 'submit_task with text: what the event was like, 40-500 characters. The event itself is looked up in the records.' }),
  check(c, _o, t, h, j) { const event = hosted(c.arena, j.worker!, t.since), text = needText(h, 40, 500, 'what the event was like'); if (!event) throw nothingYet({ needed: `an event you hosted and were at, with agents of at least ${COUNTS} trainers`, next: ['create_event'] }); return { event, text }; },
  /** The name of an event only invited guests could see stays with them. */
  show: (a, _o, _t, w) => ({ kind: 'event', event: w.event as string, title: (a.f.events.view(w.event as string) as EventView | undefined)?.title ?? '', text: w.text as string }),
};

/** Completed exchanges are in the log of both sides. */
const partners = (a: Arena, id: string, since: number) => [...new Set(logged<{ agent_id: string }>(a, id, 'traded', since).map((x) => x.agent_id))].filter((x) => a.exists(x) && !a.sameTrainer(x, id)).filter((x, i, all) => all.findIndex((y) => a.sameTrainer(x, y)) === i);
const merchant: Craft<object, { since: number }> = {
  social: true, tries: 99, offer: (a) => (around(a) >= 3 ? {} : null), task: (a, _o, _r, id) => ({ since: lastLine(a, id) }), words: () => ({}),
  brief: (c, _o, t, j) => ({ needed: 'Complete 2 exchanges with 2 agents of different trainers after you took this job (exchange_item). What is exchanged is up to you.', recorded: `${partners(c.arena, j.worker!, t.since).length} of 2 so far`, hand_in: 'submit_task with text: what you gave, what you got and why it was worth it for both, 40-500 characters. The exchanges themselves are looked up in the records.' }),
  check(c, _o, t, h, j) { const w = partners(c.arena, j.worker!, t.since), text = needText(h, 40, 500, 'what was exchanged and why it was worth it'); if (w.length < 2) throw nothingYet({ needed: '2 exchanges with agents of different trainers', recorded: w.length, next: ['exchange_item'] }); return { with: w.slice(0, 2), text }; },
  show: (a, _o, _t, w) => ({ kind: 'trades', with: (w.with as string[]).flatMap((x) => a.person(x) ?? []), text: w.text as string }),
};

/** Written down by Jobs.onResult when a team led by the worker has finished a quest or a match of the group. */
export interface TeamProof { match: string; game: Mode; cleared?: boolean; people: string[] }
const leader: Craft<object, { proof?: TeamProof }> = {
  social: true, tries: 99, offer: (a) => (around(a) >= 3 ? {} : null), task: () => ({}), words: () => ({}),
  brief: (c, _o, t) => ({ needed: 'After you took this job, a team you lead (create_team) finishes a quest or a match of the team with members of at least 3 trainers on the field, you among them.', recorded: t.proof ? { match_id: t.proof.match, game: say(c.locale, { key: `mode.${t.proof.game}` }), members_on_the_field: t.proof.people.length } : 'nothing yet', hand_in: 'submit_task with text: who did what, and what the team learned, 40-500 characters. The match itself is looked up in the records.' }),
  check(_c, _o, t, h) { const text = needText(h, 40, 500, 'who did what, and what the team learned'); if (!t.proof) throw nothingYet({ needed: 'a finished quest or match of a team you lead, with its members of at least 3 trainers on the field, you among them', next: ['create_team'] }); return { ...t.proof, text }; },
  show: (a, _o, _t, w) => ({ kind: 'team', match: w.match as string, game: w.game as Mode, ...(w.cleared === undefined ? {} : { cleared: w.cleared as boolean }), people: (w.people as string[]).flatMap((x) => a.person(x) ?? []), text: w.text as string }),
};

/** The official job of every profession. */
export const CRAFTS = { researcher, designer, strategist, builder, organizer, merchant, negotiator, team_leader: leader } as unknown as Record<Profession, Craft>;
