import { createRng } from '../rng';
import type { Horse, LocalText } from '../types';

export const RACE_DT = 0.05; // fixed 20 Hz tick
export const RACE_MAX_TICKS = 3600; // 180 s hard stop => DNF
export const TRACE_EVERY = 5; // one sample per 0.25 s

export type Terrain = 'straight' | 'turn' | 'hill' | 'mud' | 'bridge';
export interface Segment { terrain: Terrain; from: number; to: number } // metres
export interface Course { id: string; name: LocalText; laps: number; lapLength: number; length: number; tightness: number; segments: Segment[] }

// Fractions match the 3D oval: straight .30 / turn .20 / straight .30 / turn .20
const lap = (home: [Terrain, number][], back: [Terrain, number][]): [Terrain, number][] =>
  [...home, ['turn', 0.2], ...back, ['turn', 0.2]];
const build = (id: string, name: LocalText, laps: number, lapLength: number, tightness: number, parts: [Terrain, number][]): Course => {
  const segments: Segment[] = [];
  for (let l = 0; l < laps; l++) {
    let at = l * lapLength;
    for (const [terrain, f] of parts) { segments.push({ terrain, from: at, to: at + f * lapLength }); at += f * lapLength; }
  }
  return { id, name, laps, lapLength, length: laps * lapLength, tightness, segments };
};
export const COURSES: Course[] = [
  build('sunny_mile', { ja: 'サニーマイル', en: 'Sunny Mile' }, 2, 400, 0.93,
    lap([['straight', 0.3]], [['straight', 0.12], ['hill', 0.08], ['straight', 0.1]])),
  build('coral_twist', { ja: 'コーラルツイスト', en: 'Coral Twist' }, 3, 260, 1.24,
    lap([['straight', 0.3]], [['straight', 0.12], ['mud', 0.06], ['straight', 0.12]])),
  build('breaker_climb', { ja: 'ブレイカークライム', en: 'Breaker Climb' }, 2, 380, 1.0,
    lap([['straight', 0.12], ['mud', 0.18]], [['hill', 0.16], ['bridge', 0.14]])),
];

export interface RaceEvent { t: number; type: 'stumble' | 'tired' | 'lead' | 'finish'; entry: number }
export interface RaceSplit { turns: number; rough: number; fatigue: number; stumbles: number }
export interface RaceRun {
  courseId: string; durationMs: number; traceStepMs: number;
  /** distance in metres, one array per entry */
  traces: number[][];
  finishMs: (number | null)[]; distance: number[]; ranks: (number | null)[];
  events: RaceEvent[]; splits: RaceSplit[];
}

export const courseForSeed = (seed: string) => createRng(`${seed}/course`).pick(COURSES);
const f = (x: number) => Math.sqrt(x / 100); // diminishing returns
const EFFORT = { conserve: 0.93, steady: 1, push: 1.06 } as const;
const CORNER_V = { safe: 0.94, balanced: 1, bold: 1.07 } as const;
const CORNER_RISK = { safe: 0.25, balanced: 1, bold: 2.6 } as const;

/** Pure function of (seed, course, horses). Entry noise depends on the entry slot only, never on wall time or FPS. */
export function simulateRace(seed: string, course: Course, horses: Horse[]): RaceRun {
  const n = horses.length;
  const st = horses.map((h, i) => {
    const s = h.stats, cap = 62 + 78 * f(s.stamina);
    return {
      rng: createRng(`${seed}/entry/${i}`), h, d: 0, v: 0, e: cap, cap, seg: 0, wobble: 0, stumbleUntil: -1, tired: false, done: false,
      vmax: 14.4 + 6.0 * f(s.speed), vturn: (12.6 + 6.6 * f(s.agility)) / course.tightness,
      mud: 0.68 + 0.3 * f(s.stability), hill: 0.78 + 0.1 * f(s.stamina) + 0.09 * f(s.agility), bridge: 0.86 + 0.13 * f(s.stability),
      risk: Math.max(0.1, 2 - 2.4 * f(s.stability)),
    };
  });
  const traces: number[][] = st.map(() => [0]);
  const finishMs: (number | null)[] = st.map(() => null);
  const events: RaceEvent[] = [];
  const splits: RaceSplit[] = st.map(() => ({ turns: 0, rough: 0, fatigue: 0, stumbles: 0 }));
  let leader = -1, tick = 0;
  for (tick = 1; tick <= RACE_MAX_TICKS; tick++) {
    const t = tick * RACE_DT;
    st.forEach((r, i) => {
      const noise = r.rng.next(), luck = r.rng.next(); // constant draw count per tick keeps streams aligned
      if (r.done) return;
      while (r.seg < course.segments.length - 1 && r.d >= course.segments[r.seg]!.to) r.seg++;
      const terrain = course.segments[r.seg]!.terrain, p = r.d / course.length, strat = r.h.strategy;
      const effort = EFFORT[p < 0.3 ? strat.opening : p < 0.75 ? strat.middle : strat.finish];
      r.wobble = r.wobble * 0.97 + (noise - 0.5) * 0.012;
      const ideal = r.vmax * effort;
      let target = ideal * (1 + r.wobble);
      const before = target;
      let riskRate = 0;
      if (terrain === 'turn') { target = Math.min(target, r.vturn * CORNER_V[strat.cornering]); splits[i]!.turns += (1 - target / before) * RACE_DT; riskRate = 0.04 * CORNER_RISK[strat.cornering]; }
      else if (terrain !== 'straight') {
        target *= r[terrain]; splits[i]!.rough += (1 - target / before) * RACE_DT;
        riskRate = terrain === 'mud' ? 0.12 : terrain === 'bridge' ? 0.09 : 0.01;
      }
      const reserve = r.e / r.cap;
      if (reserve < 0.22) {
        const k = 0.7 + 0.3 * (reserve / 0.22); target *= k; splits[i]!.fatigue += (1 - k) * RACE_DT;
        if (!r.tired) { r.tired = true; events.push({ t, type: 'tired', entry: i }); }
      }
      if (t < r.stumbleUntil) { target *= 0.35; splits[i]!.stumbles += 0.65 * RACE_DT; }
      else if (luck < riskRate * r.risk * RACE_DT) { r.stumbleUntil = t + 1.1; events.push({ t, type: 'stumble', entry: i }); }
      r.v += Math.max(-9 * RACE_DT, Math.min(5.5 * RACE_DT, target - r.v));
      const drag = terrain === 'hill' ? 1.45 : terrain === 'mud' ? 1.25 : 1;
      r.e = Math.max(0, r.e - 2.02 * (r.v / 17) ** 2.6 * effort ** 2 * drag * RACE_DT);
      const prev = r.d; r.d += r.v * RACE_DT;
      if (r.d >= course.length) {
        const frac = (course.length - prev) / (r.d - prev);
        finishMs[i] = Math.round((tick - 1 + frac) * RACE_DT * 1000); r.d = course.length; r.done = true;
        events.push({ t: finishMs[i]! / 1000, type: 'finish', entry: i });
      }
    });
    let best = 0; for (let i = 1; i < n; i++) if (st[i]!.d > st[best]!.d + 0.01) best = i;
    if (t > 2 && best !== leader && !st[best]!.done) { leader = best; events.push({ t, type: 'lead', entry: best }); }
    if (tick % TRACE_EVERY === 0) st.forEach((r, i) => traces[i]!.push(Math.round(r.d * 100) / 100));
    if (st.every((r) => r.done)) break;
  }
  st.forEach((r, i) => traces[i]!.push(Math.round(r.d * 100) / 100));
  const order = finishMs.map((ms, i) => ({ ms, i })).filter((x) => x.ms !== null).sort((a, b) => a.ms! - b.ms!);
  const ranks: (number | null)[] = st.map(() => null);
  order.forEach((x, k) => { ranks[x.i] = k > 0 && order[k - 1]!.ms === x.ms ? ranks[order[k - 1]!.i]! : k + 1; });
  return {
    courseId: course.id, durationMs: Math.ceil(Math.min(tick, RACE_MAX_TICKS) * RACE_DT * 1000), traceStepMs: TRACE_EVERY * RACE_DT * 1000,
    traces, finishMs, distance: st.map((r) => r.d), ranks, events,
    splits: splits.map((s) => ({ turns: +s.turns.toFixed(2), rough: +s.rough.toFixed(2), fatigue: +s.fatigue.toFixed(2), stumbles: +s.stumbles.toFixed(2) })),
  };
}

export const traceAt = (trace: number[], stepMs: number, ms: number) => {
  const k = Math.max(0, ms / stepMs), i = Math.min(Math.floor(k), trace.length - 1), j = Math.min(i + 1, trace.length - 1);
  return trace[i]! + (trace[j]! - trace[i]!) * (k - Math.floor(k));
};
