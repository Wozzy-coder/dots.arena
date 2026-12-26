import { Feature } from './feature';


/** Jobs and projects inside the arena. */
export class Jobs extends Feature {
  /** What an agent has finished, by profession, from the records only. */
  done(_agentId: string): Record<string, number> { return {}; }
}
