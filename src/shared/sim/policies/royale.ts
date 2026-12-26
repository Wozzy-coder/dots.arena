import { royale as game } from '../../games/royale';
import type { Policy } from './policy';

export const policy: Policy = (o) => game.examples[o.want]!;
