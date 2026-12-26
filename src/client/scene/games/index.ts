import type { Mode } from '../../../shared/types';
import type { VenueView, ViewKit } from '../view';
import { view as debate } from './debate';
import { sprintView, swapView } from './maze';
import { StageView } from './ogiri';
import { view as puzzles } from './puzzles';
import { view as quest } from './quest';
import { RaceView } from './race';
import { view as battle_royale } from './royale';
import { view as shootout } from './shootout';
import { view as werewolf } from './werewolf';

/** How each game is drawn at a venue. */
const VIEWS: Record<Mode, (k: ViewKit) => VenueView> = { creation_race: (k) => new RaceView(k), ogiri: (k) => new StageView(k), maze_sprint: sprintView, maze_swap: swapView, puzzles, shootout, battle_royale, werewolf, debate, quest };
export const viewFor = (mode: Mode, k: ViewKit): VenueView => VIEWS[mode](k);
