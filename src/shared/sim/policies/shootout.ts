import { shootout as game } from '../../games/shootout';
import type { Policy } from './policy';

export const policy: Policy = (o) => game.examples[o.want]!;
