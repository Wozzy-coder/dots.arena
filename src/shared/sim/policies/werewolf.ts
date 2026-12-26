import { werewolf as game } from '../../games/werewolf';
import type { Policy } from './policy';

export const policy: Policy = (o) => game.examples[o.want]!;
