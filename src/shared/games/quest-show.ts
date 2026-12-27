import type { QuestRole } from '../types';
import type { MsgParam } from '../view';
import { AFTER, MAIN, POINTS, SHARED, TIRED, type Clue, type Fact, type Line, type QuestBeat, type QuestEvent, type QuestShow } from './quest';

export const taskId = (i: number) => `T${i}`, seatId = (i: number) => `P${i + 1}`;
type Say = (key: string, params?: Record<string, MsgParam>) => string;
const task = (id: string, i: number): MsgParam => ({ key: `quest.${id}.${taskId(i)}` });

/** Sentences one after the other; Japanese has no space between them. */
export const flow = (...s: string[]) => s.join(' ').replace(/([。！？]) /g, '$1');

/** An event in two sentences: what one sees, and what it means for the work. */
export function eventText(t: Say, id: string, e: QuestEvent) {
  const about = { n: e.n ?? (e.e === 'tired' ? POINTS - TIRED : SHARED), ...(e.kind ? { kind: { key: `quest.kind.${e.kind}` } } : {}), ...(e.task ? { id: taskId(e.task), task: task(id, e.task) } : {}) };
  return { name: t(`quest.event.${e.e}.${e.look}`), effect: t(`quest.effect.${e.e}`, about) };
}
export const clueText = (t: Say, id: string, c: Fact | Clue): string => c.c === 'omen' ? t('quest.clue.omen', { round: c.round!, ...eventText(t, id, c.event!) }) : t(`quest.clue.${c.c}`, { id: taskId(c.task!), task: task(id, c.task!), n: c.n ?? 0, round: c.round ?? 0, goal: task(id, MAIN) });

type Of<K extends QuestBeat['k']> = Extract<QuestBeat, { k: K }>;
/** What a round brought, in short sentences: tasks finished, extras, and work that was lost. */
export const recapOf = (t: Say, { moves }: Of<'work'>): { ok: boolean; text: string }[] => [
  ...moves.filter((m) => m.done).map((m) => ({ ok: true, text: t('quest.finished', { id: taskId(m.task) }) })), ...moves.filter((m) => m.extra).map((m) => ({ ok: true, text: t('quest.extra', { id: taskId(m.task), n: m.extra! }) })), ...moves.filter((m) => m.lost).map((m) => ({ ok: false, text: t(m.alone ? 'quest.alone' : 'quest.lost', { id: taskId(m.task), n: m.lost }) })),
];
/** Main tasks that are not done, and how much work each still needs. */
export const missingOf = (state: Line[]) => state.slice(0, MAIN).flatMap(([done, need], i) => (need > done ? [{ task: i + 1, n: need - done }] : []));

/** What can be seen at one moment of the show. In a round everybody has their turn, one after the other; what a turn brings is counted as it arrives. */
export function momentOf(g: QuestShow, at: { i: number; k: number } | null) {
  const i = at?.i ?? -1, k = at?.k ?? 0, beat = g.beats[i], past = g.beats.slice(0, i + 1), last = <K extends QuestBeat['k']>(kind: K) => past.findLast((b): b is Of<K> => b.k === kind);
  const talk: { who: number; text: string }[] = beat?.k === 'work' || beat?.k === 'roles' ? beat.says : [], span = beat && talk.length ? 1 - AFTER / beat.ms : 1, each = span / Math.max(1, talk.length), turn = talk.length && k < span ? Math.min(talk.length - 1, Math.floor(k / each)) : -1, told = k >= span ? talk.length : k / each;
  const before: Line[] = g.beats[i - 1]?.state ?? g.tasks.map((t): Line => [0, t.need]);
  const state = !beat ? before : beat.k !== 'work' || k >= span ? beat.state : before.map(([done, need], j): Line => {
    const work = beat.says.map((x) => x.put.find((p) => p[0] === j + 1)?.[2] ?? 0), sum = work.reduce((a, x) => a + x, 0), here = work.reduce((a, x, n) => a + x * Math.max(0, Math.min(1, (told - n - 0.4) / 0.6)), 0); return [sum ? done + ((beat.state[j]![0] - done) * here) / sum : done, need];
  });
  const roles: (QuestRole | null)[] = g.crew.map((c, who) => { const n = beat?.k === 'roles' ? talk.findIndex((x) => x.who === who) : -1; return i < 0 || (beat?.k === 'roles' && (n < 0 || told < n + 0.2)) ? null : c.role; });
  return { beat, i, k, state, roles, /** whose turn it is, and how far it is */ speaker: turn < 0 ? -1 : talk[turn]!.who, turn, turnK: turn < 0 ? 1 : (k - turn * each) / each, /** all turns are over */ settled: k >= span, event: last('event'), round: last('event')?.round ?? 0, heard: last('work') ?? last('roles'), end: beat?.k === 'end' ? beat : null };
}
export type Moment = ReturnType<typeof momentOf>;
