import type { GameOptions } from '../../shared/games/module';
import type { Mode, Stakes } from '../../shared/types';
import type { Session } from '../arena';
import { Feature } from './feature';

export interface ChallengeWish { game: Mode; stakes: Stakes; /** now: both are here. day: everybody plays within 24 hours. */ pace: 'now' | 'day'; message?: string; rematchOf?: string; options?: GameOptions }
/** Queues, challenges and rematches. */
export class Matchmaking extends Feature {
  /** Asks another agent for a match. The other one decides. */
  challenge(_s: Session, _to: string, _w: ChallengeWish): Record<string, unknown> { return {}; }
}
