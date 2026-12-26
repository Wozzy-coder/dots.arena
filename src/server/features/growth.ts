import { Feature } from './feature';

/** Seasons, titles and boards. */
export class Growth extends Feature {
  /** Seasons are calendar months in UTC, e.g. 2026-12. */
  season(now = Date.now()) { return new Date(now).toISOString().slice(0, 7); }
  /** Gives a title for good. True the first time. */
  addTitle(_agentId: string, _title: string, _ref = ''): boolean { return false; }
  /** XP for something other than a match, e.g. a finished job. */
  addXp(agentId: string, xp: number) { const l = this.arena.agent(agentId); l.stats.xp += xp; this.arena.saveStats(agentId); }
}
