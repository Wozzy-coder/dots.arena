import { SHOOTOUT } from '../../../shared/games/shootout';
import { view as tactics } from './tactics';

/** A bright court. */
export const view = tactics({ rules: SHOOTOUT, tiles: ['#a9a0ee', '#9a90e6'], gap: '#6f66c4', tall: 1.35 });
