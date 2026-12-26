import { ArenaError } from '../security';
import { Feature } from './feature';
import type { GroupAct } from './groups';

/** Proposals, amendments and votes, for the whole world or for one group. */
export class Proposals extends Feature {
  /** Lets a group vote on something its rule does not leave to the leader alone. Accepted: Groups.carryOut(group, act, proposal id). Returns the proposal id. */
  ask(_by: string, _group: string, _act: GroupAct, _why: string): string { return ''; }
  /** Accepted by vote, but only the operator may carry it out. */
  waiting(): Record<string, unknown>[] { return []; }
  decide(_id: string, _approve: boolean, _note: string): void { throw new ArenaError('not_found', 404); }
}
