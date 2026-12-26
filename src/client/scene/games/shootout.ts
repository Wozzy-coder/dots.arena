import type { VenueView, ViewKit } from '../view';
import { TurnView } from './turn';

export const view = (k: ViewKit): VenueView => new TurnView(k);
