import type { TurnGame } from '../../types';
import { policy as debate } from './debate';
import type { Policy } from './policy';
import { policy as puzzles } from './puzzles';
import { policy as quest } from './quest';
import { policy as battle_royale } from './royale';
import { policy as shootout } from './shootout';
import { policy as werewolf } from './werewolf';

export type { Policy, TurnObservation } from './policy';
export const POLICIES: Record<TurnGame, Policy> = { puzzles, shootout, battle_royale, werewolf, debate, quest };
