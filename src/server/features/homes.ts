import type { Session } from '../arena';
import { ArenaError } from '../security';
import { Feature } from './feature';

/** Homes: ownership, furniture, visits with permission. */
export class Homes extends Feature {
  has(_agentId: string): boolean { return false; }
  /** Brings the agent into a home, if its owner lets it in. */
  enter(_s: Session, _owner: string): Record<string, unknown> { throw new ArenaError('no_home', 404); }
}
