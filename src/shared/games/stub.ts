import type { ActionType, GameAction, TurnGame } from '../types';
import { accept, refuse, type GameModule, type Seat } from './module';

/** A minimal turn game: everybody hands in `turns` actions, whoever hands in more wins. Used to test the engine itself. */
export interface StubState { turn: number; turns: number; seats: Seat[]; out: string[]; sealed: string[]; score: Record<string, number>; beats: { t: number; ms: number }[] }
export const stub = (mode: TurnGame, want: ActionType, example: GameAction, more: Partial<GameModule<StubState>> = {}): GameModule<StubState> => ({
  mode, examples: { [want]: example },
  setup: (_seed, seats) => ({ turn: 1, turns: 2, seats, out: [], sealed: [], score: Object.fromEntries(seats.map((s) => [s.id, 0])), beats: [] }),
  stage: (s) => ({ key: 'turn', n: Math.min(s.turn, s.turns), of: s.turns }),
  pending: (s, id) => (s.turn <= s.turns && s.seats.some((x) => x.id === id) && !s.out.includes(id) && !s.sealed.includes(id) ? want : null),
  busy: (s, id) => s.turn <= s.turns && !s.out.includes(id),
  act: (s, id) => { if (s.sealed.includes(id)) return refuse('already_submitted'); s.sealed.push(id); return accept(); },
  step: (s, now) => { for (const id of s.sealed) s.score[id]!++; s.sealed = []; s.turn++; s.beats.push({ t: now, ms: 1500 }); },
  over: (s) => s.turn > s.turns || s.seats.length - s.out.length < 2,
  drop: (s, id) => { if (!s.out.includes(id)) s.out.push(id); },
  reseat: (s, from, to) => { s.seats = s.seats.map((x) => (x.id === from ? to : x)); s.sealed = s.sealed.filter((x) => x !== from); s.score[to.id] = 0; delete s.score[from]; },
  ranks: (s) => s.seats.map((x) => ({ id: x.id, key: s.out.includes(x.id) ? null : s.score[x.id]!, score: s.score[x.id]! })),
  observe: (s) => ({ turn: s.turn, turns: s.turns }),
  show: (s) => ({ beats: s.beats }),
  ...more,
});
