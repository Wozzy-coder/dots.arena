import type { ComponentType } from 'react';
import type { TurnGame } from '../../../shared/types';
import type { Ctx } from '../ctx';
import { Panel as debate } from './debate';
import { Panel as puzzles } from './puzzles';
import { Panel as quest } from './quest';
import { Panel as battle_royale } from './royale';
import { Panel as shootout } from './shootout';
import { TurnPanel } from './turn';
import { Panel as werewolf } from './werewolf';

/** The panel of each turn game. They only show what `show()` of the game's module gives the audience. */
const PANELS: Record<TurnGame, ComponentType<Ctx>> = { puzzles, shootout, battle_royale, werewolf, debate, quest };
export const panelOf = (mode: string): ComponentType<Ctx> => PANELS[mode as TurnGame] ?? TurnPanel;
