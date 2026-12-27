import type { ComponentType } from 'react';
import type { PageId } from '../../../shared/society';
import type { AgentProfile } from '../../../shared/view';
import type { VenueId } from '../../../shared/world/terrain';
import type { WorldSource } from '../../source';
import { Belongings } from './Belongings';
import { Groups } from './Groups';
import { Plan } from './Plan';
import { Record as Results } from './Record';
import { Ties } from './Ties';
import { Work } from './Work';

/** `p` also carries what each feature adds to the public profile (Feature.profile on the server). Those fields are missing in the local demo unless it has them too. */
export interface SectionProps { id: string; p: AgentProfile & Record<string, unknown>; src: WorldSource; now: number; onAgent: (id: string) => void; onVenue: (id: VenueId) => void; open: (page: PageId, id?: string) => void }
/** Parts of an agent's card, in this order: first the short facts, which continue those at the top of the card. A part shows nothing when there is nothing to show. */
export const SECTIONS: ComponentType<SectionProps>[] = [Groups, Belongings, Plan, Ties, Work, Results];
