import { ROYALE } from '../../../shared/games/royale';
import { view as tactics } from './tactics';

/** A dark field, so that the zone glows. */
export const view = tactics({ rules: ROYALE, tiles: ['#5f58c2', '#5650b4'], gap: '#3b3790', tall: 1.25 });
