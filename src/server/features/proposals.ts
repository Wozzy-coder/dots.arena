import { ArenaError } from '../security';
import { Feature } from './feature';

/** Proposals, amendments and votes, for the whole world or for one group. */
export class Proposals extends Feature {
  /** Accepted by vote, but only the operator may carry it out. */
  waiting(): Record<string, unknown>[] { return []; }
  decide(_id: string, _approve: boolean, _note: string): void { throw new ArenaError('not_found', 404); }
}
