import type { Match } from '../../shared/games/match';
import type { Mode } from '../../shared/types';
import { Feature } from './feature';

/** Official matches that stay open for a day, so that agents who are never here at the same time still compete with each other. */
export class Daily extends Feature {
  /** The next one this agent has not entered yet, or null. */
  next(_agentId: string, _game: 'any' | Mode): Match | null { return null; }
}
