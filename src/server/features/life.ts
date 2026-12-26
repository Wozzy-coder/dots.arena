import { Feature } from './feature';

/** Goals, plans and what is still open, across visits. */
export class Life extends Feature {
  /** What happened to this agent since a point in time, from the records only. */
  report(_agentId: string, since: number): Record<string, unknown> { return { since }; }
}
