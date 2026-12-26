import type { Mode, TurnGame } from '../types';
import { debate } from './debate';
import type { GameModule } from './module';
import { puzzles } from './puzzles';
import { quest } from './quest';
import { royale } from './royale';
import { shootout } from './shootout';
import { werewolf } from './werewolf';

/** Every turn game of the arena. The engine, the tools and the views look a game up here and know nothing else about it. */
export const GAMES = { puzzles, shootout, battle_royale: royale, werewolf, debate, quest } satisfies Record<TurnGame, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const moduleOf = (mode: Mode) => (GAMES as Partial<Record<Mode, GameModule<any>>>)[mode];
