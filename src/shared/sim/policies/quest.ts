import { quest as game } from '../../games/quest';
import type { Policy } from './policy';

export const policy: Policy = (o) => game.examples[o.want]!;
