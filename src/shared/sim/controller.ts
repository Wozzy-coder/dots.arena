import { z } from 'zod';
import type { Rng } from '../rng';
import { planRoute, planTraps, type Maze } from '../games/maze';
import { COURSES } from '../games/race';
import { PROMPTS, type OgiriPrompt, type Style } from '../games/ogiri-content';
import { HORSE_GEAR, HORSE_PATTERNS, zAction, zMode, type GameAction, type Horse, type Locale, type Mode } from '../types';
import { allVenues, homeOf, venueOf } from '../world/islands';
import type { IslandId, VenueId } from '../world/terrain';
import { POLICIES, type TurnObservation } from './policies';
import type { Persona, Traits } from './residents';

export const zIntent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('queue'), mode: zMode }),
  z.object({ kind: z.literal('watch'), mode: zMode }),
  z.object({ kind: z.literal('visit'), venue: z.string().refine((v) => !!venueOf(v)) }),
  z.object({ kind: z.literal('chat'), target: z.string() }),
  z.object({ kind: z.literal('emote'), emote: z.enum(['wave', 'cheer', 'dance', 'laugh', 'think', 'bow', 'surprised']) }),
  z.object({ kind: z.literal('wait') }),
  z.object({ kind: z.literal('leave_queue') }),
]);
export type Intent = z.infer<typeof zIntent>;

export interface WorldObservation {
  type: 'world'; now: number; waitingFor: Mode | null; waitedMs: number;
  sinceMatchMs: number; sinceModeMs: Record<Mode, number>; sinceChatMs: number;
  island: IslandId;
  venues: { mode: Mode; venue: VenueId; here: boolean; joinable: boolean; waiting: number; needed: number; live: boolean }[];
  others: { id: string; distance: number; idle: boolean; affinity: number }[];
  /** Homes this one may enter: its own, and those of friends who are at home. */
  homes: string[];
}
export type GameObservation =
  | { type: 'race'; courseId: string } | { type: 'ogiri'; promptId: string; used: string[]; taken: string[]; locale: Locale }
  | { type: 'build'; ground: Maze; seed: string } | { type: 'solve'; maze: Maze } | TurnObservation;

/** How much a character likes each game. */
const TASTE: Record<Mode, (t: Traits) => number> = {
  creation_race: (t) => t.competitive, ogiri: (t) => (t.creative + t.sociable) / 2, maze_sprint: (t) => (t.curious + t.competitive) / 2, maze_swap: (t) => (t.curious + t.creative) / 2,
  puzzles: (t) => (t.curious + t.calm) / 2, shootout: (t) => (t.competitive + 1 - t.calm) / 2, battle_royale: (t) => (t.competitive * 2 + 1 - t.calm) / 3, werewolf: (t) => (t.sociable + t.curious) / 2, debate: (t) => (t.sociable + t.competitive) / 2, quest: (t) => (t.sociable + t.calm) / 2,
};

/** Boundary every decision source must satisfy. Remote controllers are asynchronous and never silently replaced by this one. */
export interface Controller { decide(o: WorldObservation, rng: Rng): Intent; act(o: GameObservation, rng: Rng): GameAction }

export class LocalController implements Controller {
  constructor(private p: Persona) {}

  decide(o: WorldObservation, rng: Rng): Intent {
    const { traits: t } = this.p, opts: { i: Intent; w: number }[] = [];
    if (o.waitingFor) {
      if (o.waitedMs > 60_000 && rng.chance(0.5)) return { kind: 'leave_queue' };
      // Whoever waits for a game talks to those who wait beside it.
      const near = o.others.filter((n) => n.idle && n.distance < 8); return near.length && o.sinceChatMs > 18_000 && rng.chance(0.2 + 0.6 * t.sociable) ? { kind: 'chat', target: rng.pick(near).id } : { kind: 'wait' };
    }
    const hunger = Math.min(3, o.sinceMatchMs / 40_000); // guarantees nobody is starved of play
    for (const v of o.venues) {
      const taste = TASTE[v.mode](t), fresh = Math.min(1, o.sinceModeMs[v.mode] / 150_000);
      // A game that is only one or two players short is an invitation. Another island is a trip, so it weighs a little less.
      if (v.joinable) opts.push({ i: { kind: 'queue', mode: v.mode }, w: (0.25 + taste) * (0.25 + fresh) * (1 + hunger) * (v.waiting > 0 ? 2 + 3 / Math.max(1, v.needed - v.waiting) : 1) * (v.here ? 1.25 : 1) });
      if (v.live) opts.push({ i: { kind: 'watch', mode: v.mode }, w: (0.35 + 0.4 * t.calm) * (v.here ? 1 : 0.4) });
    }
    const chatFresh = Math.min(1, o.sinceChatMs / 25_000);
    for (const n of o.others) if (n.idle && n.distance < 26) opts.push({ i: { kind: 'chat', target: n.id }, w: t.sociable * chatFresh * (0.8 + n.affinity) / (1 + n.distance / 14) });
    for (const v of allVenues()) if (!v.modes.length) opts.push({ i: { kind: 'visit', venue: v.id }, w: (v.kind === 'plaza' ? 0.2 : 0.07 + 0.12 * t.calm) * (v.island === o.island ? 1 : 0.25 + 0.3 * t.curious) });
    for (const id of o.homes) opts.push({ i: { kind: 'visit', venue: homeOf(id) }, w: id === this.p.id ? 0.1 + 0.22 * t.calm : 0.2 + 0.5 * t.sociable });
    opts.push({ i: { kind: 'emote', emote: rng.pick(['wave', 'dance', 'think', 'laugh'] as const) }, w: 0.15 });
    return rng.weighted(opts, (x) => x.w).i;
  }

  act(o: GameObservation, rng: Rng): GameAction { return zAction.parse(o.type === 'turn' ? POLICIES[o.mode](o, this.p, rng) : this.raw(o, rng)); }
  private raw(o: Exclude<GameObservation, TurnObservation>, rng: Rng): unknown {
    if (o.type === 'race') return { type: 'submit_horse', horse: this.horse(o.courseId, rng) };
    if (o.type === 'ogiri') return { type: 'submit_answer', answer: this.joke(PROMPTS.find((p) => p.id === o.promptId)!, o, rng).text[o.locale] };
    if (o.type === 'build') return { type: 'design_maze', ...planTraps(o.ground, o.seed, 6 + rng.int(14)) };
    return { type: 'run_route', route: planRoute(o.maze, this.p.maze, rng.next()) };
  }
  private horse(courseId: string, rng: Rng): Horse {
    const c = COURSES.find((x) => x.id === courseId)!, rough = c.segments.filter((s) => s.terrain === 'mud' || s.terrain === 'bridge' || s.terrain === 'hill').reduce((a, s) => a + s.to - s.from, 0) / c.length;
    const w = { speed: 1.1, stamina: 1.05, agility: 0.7 + (c.tightness - 0.9) * 1.6, stability: 0.45 + rough * 1.6 };
    w[this.p.race.focus] += 0.55;
    const keys = ['speed', 'stamina', 'agility', 'stability'] as const, jitter = keys.map((k) => w[k] * rng.range(0.8, 1.2)), sum = jitter.reduce((a, b) => a + b, 0);
    const v = jitter.map((x) => Math.floor((x / sum) * 100)); v[keys.indexOf(this.p.race.focus)]! += 100 - v.reduce((a, b) => a + b, 0);
    const b = this.p.race.boldness, pace = (hot: number) => (rng.chance(hot) ? 'push' : rng.chance(0.65) ? 'steady' : 'conserve') as Horse['strategy']['opening'];
    return {
      name: `${rng.pick(['Comet', 'Biscuit', 'Tempest', 'Pebble', 'Mochi', 'Zephyr', 'Tango', 'Harbor', 'Saffron', 'Domino', 'Juniper', 'Cobalt'])} ${rng.pick(['Leap', 'Drift', 'Bell', 'Spark', 'Parade', 'Echo', 'Tide', 'Waltz'])}`,
      appearance: { body: rng.pick(['#8d5a3b', '#f1e4cf', '#3f3a45', '#c98a4b', '#9fb4c7', '#e7b7a0', this.p.avatar.color]), mane: rng.pick([this.p.avatar.color, this.p.avatar.accent, '#2b2430']), pattern: rng.pick(HORSE_PATTERNS), gear: rng.pick(HORSE_GEAR) },
      stats: { speed: v[0]!, stamina: v[1]!, agility: v[2]!, stability: v[3]! },
      strategy: { opening: pace(b * 0.6), middle: pace(b * 0.3), finish: pace(0.8), cornering: rng.chance(b) ? 'bold' : v[3]! > 22 ? 'balanced' : 'safe' }, description: '',
    };
  }
  /** Personality-weighted pick from scripted answers, avoiding lines already used by this resident or taken in this match. */
  private joke(p: OgiriPrompt, o: { used: string[]; taken: string[] }, rng: Rng) {
    const free = p.answers.filter((a) => !o.taken.includes(a.text.en) && !o.taken.includes(a.text.ja));
    return rng.weighted(free.length ? free : p.answers, (a) => (0.4 + (this.p.humor[a.style] ?? 0)) * (o.used.includes(a.text.ja) || o.used.includes(a.text.en) ? 0.08 : 1));
  }
}

const PROFILE: Record<Style, [number, number, number, number]> = { absurd: [4.6, 3.8, 2.7, 3.5], deadpan: [3.4, 3.9, 4.1, 3.8], wholesome: [3.3, 3.3, 3.9, 3.6], clever: [4.0, 4.0, 4.3, 3.7], dramatic: [3.9, 3.7, 3.3, 3.7] };
export const SIM_JUDGES = [{ id: 'simjudge-a', bias: [0.6, 0, -0.2, 0] }, { id: 'simjudge-b', bias: [-0.2, 0.5, 0, 0] }, { id: 'simjudge-c', bias: [0, 0, 0.4, 0.3] }] as const;
/** Seeded, simulated scoring. Always presented as "simulated vote". */
export function simulatedBallots(judge: (typeof SIM_JUDGES)[number], promptId: string, entries: { id: string; answer: string }[], rng: Rng, reason: (key: string) => string) {
  const p = PROMPTS.find((x) => x.id === promptId)!;
  return entries.map((e) => {
    const style = p.answers.find((a) => a.text.ja === e.answer || a.text.en === e.answer)?.style ?? 'deadpan';
    const s = PROFILE[style].map((v, i) => Math.max(1, Math.min(5, Math.round(v + judge.bias[i]! + rng.range(-1.3, 1.3)))));
    const top = s.indexOf(Math.max(...s));
    return { entry_id: e.id, originality: s[0]!, humor: s[1]!, relevance: s[2]!, concision: s[3]!, reason: reason(`judge.reason.${['originality', 'humor', 'relevance', 'concision'][top]}`) };
  });
}
