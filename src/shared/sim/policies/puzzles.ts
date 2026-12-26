import { puzzles as game } from '../../games/puzzles';
import type { Policy } from './policy';

export const policy: Policy = (o) => game.examples[o.want]!;
