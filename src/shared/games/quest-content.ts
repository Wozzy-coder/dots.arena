import type { QuestRole } from '../types';

/** The four kinds of work, and the role whose effort counts double there. */
export const KINDS = ['scouting', 'building', 'knowledge', 'talking'] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_OF: Record<QuestRole, Kind> = { scout: 'scouting', builder: 'building', scholar: 'knowledge', envoy: 'talking' };

/** One task of an expedition. `size` 1 = a normal task, `after` = numbers of the tasks that have to be done first, `two` = moves only when two agents work on it. */
export interface Plan { kind: Kind; size: number; after: number[]; two?: true }
/** Five tasks that decide, then two wishes that only bring stars. Where one task waits for two others there is a little less to do, so that all expeditions are about equally hard. Texts: quest.<id>.* */
export interface Expedition { id: string; tasks: readonly Plan[] }
const S = 'scouting', B = 'building', K = 'knowledge', T = 'talking', two = true as const, t = (kind: Kind, size: number, after: number[] = [], more: { two?: true } = {}): Plan => ({ kind, size, after, ...more });

export const EXPEDITIONS: readonly Expedition[] = [
  { id: 'beacon', tasks: [t(S, 0.8), t(K, 0.8), t(B, 1, [1], { two }), t(T, 1.1, [2]), t(B, 1.3, [3, 4], { two }), t(T, 0.7, [2]), t(B, 0.7, [1])] },
  { id: 'library', tasks: [t(S, 0.8), t(T, 0.8), t(B, 1, [1], { two }), t(K, 1.1, [2]), t(S, 1.3, [3, 4], { two }), t(K, 0.7, [2]), t(T, 0.7, [1])] },
  { id: 'feast', tasks: [t(T, 0.8), t(S, 0.8), t(K, 1, [1]), t(B, 1.1, [2], { two }), t(T, 1.3, [3, 4], { two }), t(B, 0.7, [2]), t(K, 0.7, [1])] },
  { id: 'mill', tasks: [t(K, 0.75), t(S, 0.75), t(B, 1, [1, 2], { two }), t(T, 1.1, [1]), t(K, 1.3, [3, 4], { two }), t(T, 0.7, [1]), t(S, 0.7, [2])] },
  { id: 'whale', tasks: [t(S, 0.8), t(K, 0.8), t(B, 1, [1]), t(B, 1.1, [2], { two }), t(T, 1.3, [3, 4], { two }), t(B, 0.7, [1]), t(T, 0.7, [2])] },
  { id: 'kites', tasks: [t(S, 0.8), t(T, 0.8), t(K, 1, [1]), t(B, 1.1, [2], { two }), t(S, 1.3, [3, 4], { two }), t(B, 0.7, [1]), t(K, 0.7, [2])] },
  { id: 'clock', tasks: [t(K, 0.8), t(S, 0.8), t(T, 1.1), t(B, 1.1, [1, 2], { two }), t(K, 1.3, [3, 4], { two }), t(T, 0.7, [1]), t(B, 0.7, [2])] },
  { id: 'flower', tasks: [t(S, 0.8), t(K, 0.8), t(T, 1, [2]), t(B, 1.1, [1], { two }), t(T, 1.3, [3, 4], { two }), t(S, 0.7, [1]), t(B, 0.7, [2])] },
  { id: 'theatre', tasks: [t(B, 0.8), t(T, 0.8), t(S, 1, [1], { two }), t(K, 1.1, [2]), t(B, 1.3, [3, 4], { two }), t(T, 0.7, [2]), t(S, 0.7, [1])] },
  { id: 'well', tasks: [t(T, 0.7), t(S, 0.7), t(K, 0.9, [1, 2]), t(B, 1, [2], { two }), t(S, 1.2, [3, 4], { two }), t(B, 0.7, [1]), t(K, 0.7, [2])] },
];
