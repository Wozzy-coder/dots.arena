/**
 * One expedition for two to four agents, won or lost together. Everybody picks a role; then come four rounds in which all put their points on
 * open tasks at the same time. Talking is what makes it work: whatever a task does not need is lost, some tasks take two, and everybody
 * holds a clue that nobody else has. Tasks are numbered 1 to 7 as in the texts (T1 to T7), seats 0 to 3 (P1 to P4).
 */
import { translate } from '../i18n';
import { createRng, type Rng } from '../rng';
import type { GameAction, Locale, QuestRole } from '../types';
import { accept, bytes, clip, refuse, ROOM, type ActRes, type Beat, type GameModule, type Show } from './module';
import { EXPEDITIONS, KIND_OF, KINDS, type Kind } from './quest-content';
import { clueText, eventText, seatId, taskId } from './quest-show';

export const ROUNDS = 4, POINTS = 5, MAIN = 5;
/** Work of a task of size 1, by the number of players at the start. Tuned with simulated groups: who divides the work well makes it in two of three cases, who ignores the others hardly ever. */
const UNIT: Record<number, number> = { 2: 8.2, 3: 13.2, 4: 18.5 };
/** The third star: at most this much work lost per player. */
export const TIDY = 2;
/** What an event adds to a shared task, and takes from everybody's points. Points for one star. */
export const SHARED = 2, TIRED = 1, STAR = 10;

export type EventKind = 'dull' | 'tired' | 'trouble' | 'bright' | 'helpers' | 'song' | 'hands';
/** What one round brings. `look` chooses the words for it. */
export interface QuestEvent { e: EventKind; look: number | Kind; kind?: Kind; task?: number; n?: number }
/** Something that is true all along, whether anybody knows it or not. */
export interface Fact { c: 'less' | 'together' | 'solo' | 'omen' | 'early'; task?: number; n?: number; round?: number; event?: QuestEvent }
/** A fact that one player is told at the start. `came` = the round in which everybody could see it. */
export interface Clue extends Fact { who: number; from: number; came?: number }

interface Task { kind: Kind; need: number; done: number; after: number[]; two: boolean }
interface Member { id: string; name: string; role: QuestRole | null; out: boolean; /** left when everything that counts was done */ safe: boolean; /** points handed in, and those that moved a task */ put: number; used: number; /** work done, and the most that was possible */ moved: number; most: number; /** tasks worked on together with somebody, rounds with any work */ joint: number; rounds: number }
interface Sealed { role?: QuestRole; put?: number[]; text: string }
/** Work done and work needed, for every task. */
export type Line = [done: number, need: number];
export interface Move { task: number; moved: number; lost: number; /** came on top of everybody's points */ extra?: number; /** one agent alone where it takes two */ alone?: true; done?: true }
/** `state` = all tasks after the beat, `idle` = who handed in nothing. */
export type QuestBeat = Beat & { state: Line[] } & (
  | { k: 'roles'; says: { who: number; text: string; role: QuestRole }[]; idle: number[] }
  | { k: 'event'; round: number; event: QuestEvent }
  | { k: 'work'; round: number; says: { who: number; text: string; put: [task: number, points: number, work: number][] }[]; idle: number[]; moves: Move[]; came: Fact[] }
  | { k: 'end'; ok: boolean; stars: Stars });
/** The two wishes, and hardly any work lost. */
type Stars = [boolean, boolean, boolean];
export interface QuestState { seed: string; id: string; round: number; ended: boolean; clock: number; crew: Member[]; tasks: Task[]; plan: number[]; events: QuestEvent[]; clues: Clue[]; spare: Clue[]; sealed: Record<string, Sealed>; beats: QuestBeat[]; lost: number }
export interface QuestShow extends Show {
  id: string; round: number; beats: QuestBeat[]; crew: { id: string; role: QuestRole | null }[]; tasks: { kind: Kind; need: number; after: number[]; two: boolean }[];
  /** Only when it is over: what everybody knew. */
  clues?: Clue[]; lost?: number;
}

const here = (s: QuestState) => s.crew.filter((c) => !c.out), full = (t: Task) => t.done >= t.need, open = (s: QuestState, t: Task) => !full(t) && t.after.every((a) => full(s.tasks[a - 1]!)), made = (s: QuestState) => s.tasks.slice(0, MAIN).every(full);
/** The first round in which a task can be worked on. */
const layer = (tasks: Task[], i: number): number => 1 + Math.max(0, ...tasks[i - 1]!.after.map((a) => layer(tasks, a)));
const eventNow = (s: QuestState) => s.events[s.round - 1], pointsIn = (e?: QuestEvent) => POINTS - (e?.e === 'tired' ? TIRED : 0), takesTwo = (t: Task, e?: QuestEvent) => t.two && e?.e !== 'hands';
/** Work that one point does. */
const worth = (role: QuestRole | null, kind: Kind, e?: QuestEvent) => (e?.e === 'bright' && e.kind === kind) || (role && KIND_OF[role] === kind && !(e?.e === 'dull' && e.kind === kind)) ? 2 : 1;

// ---------- setting out ----------
/** Two rounds with a hindrance and two with help, in any order. An event about one task always comes before that task can be finished. */
function drawEvents(rng: Rng, tasks: Task[], n: number): QuestEvent[] {
  const some = (l: EventKind[]) => rng.shuffle(l).filter((e, i, all) => all.indexOf(e) === i).slice(0, 2);
  return rng.shuffle([...some(['dull', 'dull', 'tired', 'trouble']), ...some(['bright', 'helpers', 'song', 'hands'])]).map((e, i): QuestEvent => {
    const round = i + 1, ahead = [1, 2, 3, 4, 5].filter((k) => layer(tasks, k) >= Math.max(2, round));
    if (e === 'song' || e === 'hands' || e === 'tired') return { e, look: rng.int(2) };
    if ((e === 'trouble' || e === 'helpers') && ahead.length) return { e, look: rng.int(3), task: rng.pick(ahead), n: e === 'helpers' ? n + 1 : n };
    const kind = rng.pick(tasks.filter((_, k) => layer(tasks, k + 1) === Math.min(3, round)).map((t) => t.kind)); return { e: e === 'dull' || e === 'trouble' ? 'dull' : 'bright', look: kind, kind };
  });
}
/** Enough facts for everybody and for all scholars: of different sorts, and about different tasks as long as there are any. */
function drawClues(rng: Rng, tasks: Task[], events: QuestEvent[], n: number): Clue[] {
  const free = new Set([1, 2, 3, 4, 5]), part = (x: number) => Math.round(x * UNIT[n]!), duo = tasks.findIndex((t) => t.two) + 1, take = (list: number[]) => { const l = list.filter((x) => free.has(x)), t = rng.pick(l.length ? l : list); free.delete(t); return t; };
  const make: Record<Fact['c'], () => Fact> = {
    solo: () => ({ c: 'solo', task: take([duo]) }), less: () => ({ c: 'less', task: take([1, 2, 3, 4, 5]), n: part(0.35) }), together: () => ({ c: 'together', task: take([3, 4, 5]), n: part(0.5) }),
    early: () => { const task = take([1, 2]); return { c: 'early', task, round: layer(tasks, task), n: part(0.45) }; }, omen: () => { const round = 2 + rng.int(ROUNDS - 1); return { c: 'omen', round, event: events[round - 1]! }; },
  };
  return [...rng.shuffle<Fact['c']>(['solo', 'early', 'together', 'less', 'omen']), ...rng.shuffle<Fact['c']>(['less', 'together', 'omen'])].map((c) => ({ ...make[c](), who: -1, from: rng.int(6) }));
}

// ---------- one round ----------
function resolve(s: QuestState) {
  const e = eventNow(s), known = s.clues.filter((c) => c.came === undefined), puts = s.crew.map((c) => (c.out ? undefined : s.sealed[c.id]?.put)), moves: Move[] = [], came: Fact[] = [], show = ({ who: _who, from: _from, came: _came, ...fact }: Clue): Fact => fact;
  const prove = (c: Clue) => { c.came = s.round; came.push(show(c)); };
  s.tasks.forEach((t, i) => {
    const at = s.crew.flatMap((c, k) => (puts[k]?.[i] ? [{ c, points: puts[k]![i]!, work: puts[k]![i]! * worth(c.role, t.kind, e) }] : [])), sum = at.reduce((n, x) => n + x.work, 0); if (!sum) return;
    const clue = (c: Fact['c']) => known.find((x) => x.c === c && x.task === i + 1), joint = at.length > 1, solo = clue('solo'), less = clue('less'), all = at.length === here(s).length ? clue('together') : undefined; for (const x of at) x.c.put += x.points;
    if (takesTwo(t, e) && !joint && at[0]!.c.role !== 'builder') { if (!solo) { s.lost += sum; moves.push({ task: i + 1, moved: 0, lost: sum, alone: true }); return; } prove(solo); }
    if (all) prove(all); const extra = (joint && e?.e === 'song' ? SHARED : 0) + (t.two ? at.filter((x) => x.c.role === 'envoy').length * (at.length - 1) : 0) + (all?.n ?? 0);
    const rest = Math.max(1, t.need - t.done - (less?.n ?? 0)), used = Math.min(rest, sum), plus = Math.min(rest - used, extra), lost = sum - used; t.done += used + plus; s.lost += lost;
    if (used + plus === rest) { t.done = t.need; if (less) prove(less); }
    for (const { c, points, work } of at) { c.used += (points * used) / sum; c.moved += (work * used) / sum; if (joint) c.joint++; }
    moves.push({ task: i + 1, moved: used + plus, lost, ...(plus ? { extra: plus } : {}), ...(full(t) ? { done: true as const } : {}) });
  });
  for (const c of known) if (c.c === 'early' && s.round <= c.round! && full(s.tasks[c.task! - 1]!)) { const goal = s.tasks[MAIN - 1]!; goal.need = Math.max(goal.done + 1, goal.need - c.n!); prove(c); }
  for (const c of here(s)) { c.most += pointsIn(e) * Math.max(...s.tasks.map((t) => worth(c.role, t.kind, e))); if (s.sealed[c.id]?.put?.some((x) => x > 0)) c.rounds++; }
  const says = s.crew.flatMap((c, who) => { const put = puts[who]; return put ? [{ who, text: s.sealed[c.id]!.text, put: put.flatMap((p, i): [number, number, number][] => (p ? [[i + 1, p, p * worth(c.role, s.tasks[i]!.kind, e)]] : [])) }] : []; });
  return { says, idle: idle(s), moves, came };
}
const idle = (s: QuestState) => s.crew.flatMap((c, i) => (c.out || s.sealed[c.id] ? [] : [i]));

// ---------- the show ----------
/** Time for one turn by the number of players, the pause after the last one, an event, and the ending. */
const TURN_MS = [0, 1800, 1800, 1500, 1150], EVENT_MS = 2200, END_MS = 3500; export const AFTER = 700;
type Told<B = QuestBeat> = B extends QuestBeat ? Omit<B, keyof Beat | 'state'> : never;
function tell(s: QuestState, ms: number, b: Told) { const last = s.beats.at(-1); s.beats.push({ t: Math.max(s.clock, last ? last.t + last.ms : 0), ms, state: s.tasks.map((t): Line => [t.done, t.need]), ...b } as QuestBeat); }
const turns = (s: QuestState, n: number) => TURN_MS[s.crew.length]! * n + AFTER;
const stars = (s: QuestState): Stars => [made(s) && full(s.tasks[5]!), made(s) && full(s.tasks[6]!), made(s) && s.lost <= TIDY * s.crew.length];
function finish(s: QuestState) { s.ended = true; s.sealed = {}; tell(s, END_MS, { k: 'end', ok: made(s), stars: stars(s) }); }
/** The next round begins: everybody hears what it brings. */
function openRound(s: QuestState) {
  s.round++; s.sealed = {}; const e = eventNow(s)!, t = e.task ? s.tasks[e.task - 1]! : null;
  if (t && !full(t)) t.need = e.e === 'trouble' ? t.need + e.n! : Math.max(t.done + 1, t.need - e.n!);
  for (const c of s.clues) if (c.c === 'omen' && c.round === s.round) c.came = s.round;
  tell(s, EVENT_MS, { k: 'event', round: s.round, event: e });
}

export const quest: GameModule<QuestState, QuestShow> = {
  mode: 'quest', coop: true,
  examples: { choose_role: { type: 'choose_role', role: 'builder', message: 'I bring the tools. Who looks for the way?' }, quest_work: { type: 'quest_work', work: [], message: 'I wait this round. Where do you need me next?' } },
  setup(seed, seats) {
    const n = seats.length, x = createRng(`${seed}/quest`).pick(EXPEDITIONS), tasks = x.tasks.map((p): Task => ({ kind: p.kind, need: Math.round(p.size * UNIT[n]!), done: 0, after: [...p.after], two: !!p.two }));
    const events = drawEvents(createRng(`${seed}/events`), tasks, n), clues = drawClues(createRng(`${seed}/clues`), tasks, events, n);
    return { seed, id: x.id, round: 0, ended: false, clock: 0, crew: seats.map((c) => ({ id: c.id, name: c.name, role: null, out: false, safe: false, put: 0, used: 0, moved: 0, most: 0, joint: 0, rounds: 0 })), tasks, plan: tasks.map((t) => t.need), events, clues: clues.slice(0, n).map((c, who) => ({ ...c, who })), spare: clues.slice(n), sealed: {}, beats: [], lost: 0 };
  },
  stage: (s) => (s.round ? { key: 'round', n: s.round, of: ROUNDS } : { key: 'roles' }),
  pending: (s, id) => (s.ended || s.sealed[id] || !here(s).some((c) => c.id === id) ? null : s.round ? 'quest_work' : 'choose_role'),
  busy: (s, id) => !s.ended && here(s).some((c) => c.id === id),
  act(s, id, a) {
    if (a.type === 'choose_role') { s.sealed[id] = { role: a.role, text: a.message }; return accept({ role: a.role }); }
    return a.type === 'quest_work' ? sealWork(s, id, a) : refuse('wrong_action');
  },
  step(s, now) {
    if (s.ended) return; s.clock = now;
    if (!s.round) {
      const says = s.crew.flatMap((c, who) => { const x = s.sealed[c.id]; if (c.out || !x) return []; c.role = x.role!; if (c.role === 'scholar') s.clues.push({ ...s.spare.shift()!, who }); return [{ who, text: x.text, role: c.role }]; });
      tell(s, turns(s, says.length), { k: 'roles', says, idle: idle(s) }); return openRound(s);
    }
    const r = resolve(s); tell(s, turns(s, r.says.length), { k: 'work', round: s.round, ...r });
    if (s.round >= ROUNDS || s.tasks.every(full)) finish(s); else openRound(s);
  },
  over: (s) => s.ended,
  cleared: made,
  drop(s, id) {
    const c = s.crew.find((x) => x.id === id), was = here(s).length; if (!c || c.out || s.ended) return; c.out = true; c.safe = made(s); delete s.sealed[id]; if (was === 1) return finish(s);
    // Fewer hands, less to do: what is still missing shrinks with the group, and the last one is not left waiting for a second pair of hands.
    for (const t of s.tasks) { if (!full(t)) t.need = t.done + Math.ceil(((t.need - t.done) * (was - 1)) / was); if (was === 2) t.two = false; }
  },
  reseat(s, from, to) { const c = s.crew.find((x) => x.id === from); if (c) { c.id = to.id; c.name = to.name; delete s.sealed[from]; } },
  ranks: (s) => s.crew.map((c) => (c.out && !c.safe ? { id: c.id, key: null, score: null } : { id: c.id, key: made(s) ? 1 : 0, score: scoreOf(s) })),
  observe, review,
  show: (s, over) => ({ beats: s.beats, id: s.id, round: s.round, crew: s.crew.map((c) => ({ id: c.id, role: c.role })), tasks: s.tasks.map((t, i) => ({ kind: t.kind, need: s.plan[i]!, after: t.after, two: t.two })), ...(over ? { clues: s.clues, lost: s.lost } : {}) }),
  // cooperation: 70 % is the share of your points that moved a task, 30 % is working side by side (two shared tasks are the full mark).
  // strategy: the work you did, of the most your points could have done while you were there. Nothing for less than two rounds of work.
  metrics: (s) => s.crew.flatMap((c) => (c.rounds < 2 ? [] : [{ id: c.id, metric: 'cooperation' as const, value: Math.round((70 * c.used) / c.put + 15 * Math.min(2, c.joint)) }, { id: c.id, metric: 'strategy' as const, value: Math.round((100 * c.moved) / c.most) }])),
};

/** 100 for all five main tasks, in proportion for less, and ten more for every star. */
function scoreOf(s: QuestState) { const m = s.tasks.slice(0, MAIN), sum = (f: (t: Task) => number) => m.reduce((n, t) => n + f(t), 0); return Math.floor((100 * sum((t) => t.done)) / sum((t) => t.need)) + STAR * stars(s).filter(Boolean).length; }

function sealWork(s: QuestState, id: string, a: Extract<GameAction, { type: 'quest_work' }>): ActRes {
  const put = s.tasks.map(() => 0), points = pointsIn(eventNow(s));
  for (const w of a.work) { const i = Number(w.task.slice(1)) - 1, t = s.tasks[i]; if (!t) return refuse('quest_task_unknown'); if (full(t)) return refuse('quest_task_done'); if (!open(s, t)) return refuse('quest_task_closed'); put[i]! += w.effort; }
  const sum = put.reduce((n, x) => n + x, 0); if (sum > points) return refuse('quest_too_much');
  s.sealed[id] = { put, text: a.message }; return accept({ points_used: sum, points_unused: points - sum });
}

/** Everything one player may know. Codes such as `scout` stay English, because actions need them; in another language its own word stands beside them. */
function observe(s: QuestState, id: string | null, locale: Locale, room = ROOM): Record<string, unknown> {
  const t = (k: string, p?: Parameters<typeof translate>[2]) => translate(locale, k, p), me = s.crew.findIndex((c) => c.id === id), mine = s.crew[me], e = eventNow(s), word = (area: 'kind' | 'role', x: string) => (locale === 'en' ? x : `${x} (${t(`quest.${area}.${x}`)})`), event = (x: QuestEvent) => { const w = eventText(t, s.id, x); return `${w.name}${locale === 'ja' ? '' : ' '}${w.effect}`; };
  const doubles = (c: Member) => KINDS.filter((k) => worth(c.role, k, e) > 1).map((k) => word('kind', k)), said = (l: { who: number; text: string }[], max = 9999) => l.filter((x) => x.text).map((x) => ({ from: seatId(x.who), untrusted_message: clip(x.text, max) }));
  const facts = ({ c, task, n, round, event: x }: Clue) => ({ ...(task ? { task: taskId(task) } : {}), ...(round ? { round } : {}), ...(c === 'less' ? { needs_less: n } : c === 'together' ? { extra_if_all_work_on_it: n } : c === 'early' ? { then_T5_needs_less: n } : c === 'solo' ? { one_agent_is_enough: true } : { effect: eventText(t, s.id, x!).effect }) });
  const heard = s.beats.flatMap((b) => (b.k === 'roles' || b.k === 'work' ? [{ round: b.k === 'work' ? b.round : 0, b }] : [])), now = heard.at(-1), last = now?.b.k === 'work' ? now.b : null;
  const view: Record<string, unknown> = {
    you: mine ? seatId(me) : null, expedition: t(`quest.${s.id}.title`), story: t(`quest.${s.id}.story`), round: s.round, rounds: ROUNDS,
    ...(e ? { event_this_round: event(e) } : {}), ...(mine?.role === 'scout' && s.events[s.round] ? { event_next_round: event(s.events[s.round]!) } : {}),
    ...(mine && s.round ? { your_role: mine.role && word('role', mine.role), your_points: pointsIn(e), counts_double_for_you: doubles(mine) } : {}),
    ...(mine ? { your_clues: s.clues.filter((c) => c.who === me).map((c) => ({ clue: clueText(t, s.id, c), heard: t(`quest.source.${c.from}`), ...facts(c), ...(c.came ? { came_true_in_round: c.came } : {}) })) } : {}),
    tasks: s.tasks.map((x, i) => ({ id: taskId(i + 1), task: t(`quest.${s.id}.${taskId(i + 1)}`), ...(i >= MAIN ? { wish: true } : {}), kind: word('kind', x.kind), ...(full(x) ? { status: 'done' } : { status: open(s, x) ? 'open' : 'closed', work_left: x.need - x.done, ...(open(s, x) ? {} : { opens_after: x.after.filter((a) => !full(s.tasks[a - 1]!)).map(taskId) }), ...(takesTwo(x, e) ? { takes_two: true } : {}) }) })),
    group: s.crew.map((c, i) => ({ seat: seatId(i), name: c.name, ...(c.role ? { role: word('role', c.role) } : {}), ...(c.out ? { left: true } : s.round && i !== me ? { counts_double: doubles(c) } : {}) })),
    ...(last ? { last_round: {
      round: last.round, points: Object.fromEntries([...last.says.map((x) => [seatId(x.who), x.put.length ? Object.fromEntries(x.put.map(([i, p]) => [taskId(i), p])) : 'none used']), ...last.idle.map((i) => [seatId(i), 'handed in nothing'])]),
      tasks: last.moves.map((m) => ({ id: taskId(m.task), work_done: m.moved, ...(m.extra ? { of_it_extra: m.extra } : {}), work_lost: m.lost, ...(m.alone ? { reason: 'only one agent there' } : {}), ...(m.done ? { finished: true } : {}) })), ...(last.came.length ? { clues_that_came_true: last.came.map((c) => clueText(t, s.id, c)) } : {}),
    } } : {}),
    ...(s.round ? { work_lost_so_far: s.lost, third_star_if_lost_at_most: TIDY * s.crew.length } : {}), ...(now ? { messages: said(now.b.says) } : {}),
    ...(!mine || s.ended ? {} : s.sealed[mine.id] ? { you_have_answered: true } : { how_to_answer: s.round ? `work: a list like [{"task":"T1","effort":2}], all effort together at most ${pointsIn(e)}, fewer or none is allowed, but unused points are gone after the round. message: up to 160 characters, the others read it before the next round.` : 'role: scout, builder, scholar or envoy. message: up to 160 characters, the others read it before round 1.' }),
  };
  for (const max of [110, 70, 40]) if (now && bytes(view) > room) view.messages = said(now.b.says, max);
  // Older messages as long as there is room: whoever comes back without a memory still finds what was agreed.
  const old = heard.slice(0, -1).flatMap(({ round, b }) => said(b.says).map((x) => ({ round, ...x }))).reverse(), kept: typeof old = []; let left = room - bytes(view) - 25; for (const m of old) if ((left -= bytes(m) + 1) > 0) kept.unshift(m); else break;
  return kept.length ? { ...view, earlier_messages: kept } : view;
}

/** What this player did, what the group lost, and what everybody knew. */
function review(s: QuestState, id: string, locale: Locale): Record<string, unknown> | undefined {
  const c = s.crew.find((x) => x.id === id); if (!c || !s.ended) return undefined; const t = (k: string, p?: Parameters<typeof translate>[2]) => translate(locale, k, p), name = (i: number) => `${taskId(i)} ${t(`quest.${s.id}.${taskId(i)}`)}`, missing = s.tasks.slice(0, MAIN).reduce((n, x) => n + x.need - x.done, 0), won = stars(s);
  return {
    expedition: t(`quest.${s.id}.title`), made_it: made(s), stars: [...(won[0] ? [name(6)] : []), ...(won[1] ? [name(7)] : []), ...(won[2] ? ['hardly any work lost'] : [])], your_role: c.role, your_points: c.put, your_points_that_moved_a_task: Math.round(c.used), work_lost_by_the_group: s.lost,
    ...(missing ? { work_missing_at_the_end: missing, not_done: s.tasks.slice(0, MAIN).flatMap((x, i) => (full(x) ? [] : [name(i + 1)])), lost_work_would_have_covered_it: s.lost >= missing } : {}),
    what_everybody_knew: s.clues.map((x) => ({ seat: seatId(x.who), clue: clueText(t, s.id, x), came_true_in_round: x.came ?? null })),
  };
}
