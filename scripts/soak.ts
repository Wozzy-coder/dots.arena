/** Unattended soak of the local world in simulated time: npm run test:soak -- [minutes] */
import { LocalSimulation } from '../src/shared/sim/simulation';
import { MODES } from '../src/shared/types';
import { replayMatch } from '../src/shared/games/match';
const minutes = Number(process.argv[2] ?? 30), sim = new LocalSimulation('soak');
const byMode: Record<string, number> = {}, played = new Map<string, number>(); let maxConcurrent = 0, first = 0, worstGap = 0, overlap = 0;
sim.onResult = (m) => { byMode[m.mode] = (byMode[m.mode] ?? 0) + 1; m.players.forEach((p) => played.set(p.name, (played.get(p.name) ?? 0) + 1)); first ||= sim.time; };
const t0 = performance.now();
for (let i = 0; i < minutes * 600; i++) {
  sim.step();
  const live = [...sim.matches.values()].filter((m) => !['lobby', 'finished', 'void'].includes(m.phase)).length; maxConcurrent = Math.max(maxConcurrent, live);
  for (const a of sim.agents.values()) worstGap = Math.max(worstGap, sim.time - a.lastMatch);
  const bs = [...sim.world.bodies.values()]; for (let x = 0; x < bs.length; x++) for (let y = x + 1; y < bs.length; y++) if (Math.hypot(bs[x]!.x - bs[y]!.x, bs[x]!.z - bs[y]!.z) < 0.5) overlap++;
}
console.log({ minutes, completed: sim.completed, byMode, played: Object.fromEntries(played), maxConcurrent, firstResultS: first / 1000, worstGapS: worstGap / 1000, overlapTicks: overlap, msPerSimMinute: +((performance.now() - t0) / minutes).toFixed(1), replaysVerified: sim.replays.every((r) => replayMatch(r).verified), modes: MODES.length });
