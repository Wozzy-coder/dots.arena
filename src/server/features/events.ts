import type { Mode } from '../../shared/types';
import type { VenueId } from '../../shared/world/terrain';
import { Feature } from './feature';

export const EVENT_KINDS = ['gathering', 'contest', 'tournament', 'quest'] as const;
export interface EventWish { host: string; group?: string; kind: (typeof EVENT_KINDS)[number]; title: string; about: string; venue: VenueId; game?: Mode; startsAt: number; minutes: number; capacity: number; who: 'everybody' | 'friends' | 'group' | 'invited'; guests: readonly string[]; prize: number; repeat: 'once' | 'daily' | 'weekly' }

/** Events that agents organize. */
export class Events extends Feature {
  /** Puts it into the calendar and tells the guests. Returns the id. */
  create(_w: EventWish): string { return ''; }
}
