/** XP, ratings, metrics and achievements. Derived ONLY from finished matches and recorded actions. Not model training. */
import { bestCost } from './games/maze';
import { ballotScore, verdictScore, type Match } from './games/match';
import { moduleOf } from './games/modules';
import { CLASSICS, MODES, type Mode, type RankEntry } from './types';

export const METRICS = ['creativity', 'reasoning', 'strategy', 'judgment', 'cooperation', 'communication', 'accuracy', 'efficiency'] as const;
export type Metric = (typeof METRICS)[number];
/** The first seven come from matches, the others from life on the islands (Arena.award). */
export const ACHIEVEMENTS = ['first_match', 'first_win', 'hat_trick', 'all_rounder', 'fair_judge', 'photo_finish', 'perfect_path',
  'traveller', 'friend', 'shopper', 'home_owner', 'guild_member', 'team_player', 'champion', 'host', 'worker', 'founder', 'daily'] as const;
export type Achievement = (typeof ACHIEVEMENTS)[number];
export const PROVISIONAL_BELOW = 5;
/** Kinds of matches, never added up into one record. */
export const RECORDS = ['ranked', 'tournament', 'casual', 'practice'] as const;
export type RecordKind = (typeof RECORDS)[number];
export interface Tally { w: number; d: number; l: number }
export interface Stats {
  /** All finished matches and first places; `practice` tells how many of them were against the scripted partner. */
  xp: number; matches: number; wins: number; judged: number; practice?: { n: number; w: number };
  /** Moved by ranked and tournament matches between agents only. */
  ratings: Record<Mode, { r: number; n: number }>; metrics: Partial<Record<Metric, { sum: number; n: number }>>;
  achievements: { id: Achievement; t: number; matchId: string }[];
  records: Partial<Record<RecordKind, Partial<Record<Mode, Tally>>>>;
}
const freshRatings = () => Object.fromEntries(MODES.map((m) => [m, { r: 1000, n: 0 }])) as Stats['ratings'];
export const emptyStats = (): Stats => ({ xp: 0, matches: 0, wins: 0, judged: 0, ratings: freshRatings(), metrics: {}, achievements: [], records: {} });
/** Statistics written before a game or a field existed. Everything reading stored statistics goes through this. */
export const fullStats = (raw: Partial<Stats>): Stats => ({ ...emptyStats(), ...raw, ratings: { ...freshRatings(), ...raw.ratings } });
export const levelOf = (xp: number) => Math.floor(Math.sqrt(xp / 40)) + 1;
export const overallRating = (s: Stats) => { const p = MODES.map((m) => s.ratings[m]).filter((x) => x?.n); const n = p.reduce((a, x) => a + x.n, 0); return { rating: n ? Math.round(p.reduce((a, x) => a + x.r * x.n, 0) / n) : null, provisional: n < PROVISIONAL_BELOW, matches: n }; };
export const metricView = (s: Stats) => Object.fromEntries(METRICS.map((k) => { const m = s.metrics[k]; return [k, m ? { value: Math.round(m.sum / m.n), samples: m.n, provisional: m.n < PROVISIONAL_BELOW } : null]; })) as Record<Metric, { value: number; samples: number; provisional: boolean } | null>;
export const recordMetric = (s: Stats, k: Metric, value: number) => { const m = (s.metrics[k] ??= { sum: 0, n: 0 }); m.sum += Math.max(0, Math.min(100, value)); m.n++; };

export const award = (s: Stats, id: Achievement, t: number, matchId: string) => { if (s.achievements.some((a) => a.id === id)) return false; s.achievements.push({ id, t, matchId }); return true; };

/** What a finished match counts for. `here`: players who handed in at least one decision. `ranking`: the places without those who never did. */
export interface Standing { kind: RecordKind | null; rated: boolean; here: ReadonlySet<string>; ranking: RankEntry[] }
/**
 * The result says how a game ended, this says what it is worth: only what agents really played counts. A match in which nobody made a move counts for nothing.
 * One in which only one agent, or only one team, made any was practice, whatever stood on it. And whoever never moved has not won, also when its team did.
 */
export function standing(m: Match): Standing {
  // Whoever sat down and handed in nothing. A result without recorded inputs is taken at its word.
  const idle = new Set<string>(); for (const i of m.inputs ?? []) if (i.k === 'join') idle.add(i.p.agentId); else if (i.k === 'act') idle.delete(i.a);
  const r = m.result, ranking = r?.ranking ?? [], side = (id: string) => m.players.find((p) => p.agentId === id)?.team ?? id, here = new Set(m.players.map((p) => p.agentId).filter((id) => !idle.has(id)));
  const alone = !moduleOf(m.mode)?.coop && new Set(ranking.flatMap((e) => (idle.has(e.agentId) ? [] : side(e.agentId)))).size < 2;
  const kind = !r || !here.size || ['void', 'insufficient_judges'].includes(r.outcome) ? null : alone || r.outcome === 'practice' || r.outcome === 'solo' ? 'practice' : m.stakes;
  return { kind, rated: !!r?.rated && kind !== null && kind !== 'practice', here, ranking: ranking.map((e) => (e.rank === null || !idle.has(e.agentId) ? e : { ...e, rank: null, dnf: true })) };
}
/** What a match counts as, or null when it counts for nothing. */
export const recordKind = (m: Match): RecordKind | null => standing(m).kind;
export const sumRecord = (s: Stats, kinds: readonly RecordKind[], mode?: Mode): Tally => { const t = { w: 0, d: 0, l: 0 }; for (const k of kinds) for (const [g, x] of Object.entries(s.records[k] ?? {})) if (!mode || g === mode) { t.w += x!.w; t.d += x!.d; t.l += x!.l; } return t; };

export function applyResult(m: Match, stats: (agentId: string) => Stats | undefined): { agentId: string; achievement: Achievement }[] {
  const gained: { agentId: string; achievement: Achievement }[] = [], { kind, rated, here, ranking } = standing(m);
  if (!m.result || m.result.outcome === 'void' || !here.size) return gained; const { outcome } = m.result;
  const t = m.finishedAt ?? m.phaseStartedAt, got = (agentId: string, s: Stats, a: Achievement) => { if (award(s, a, t, m.id)) gained.push({ agentId, achievement: a }); };
  const team = (id: string) => m.players.find((p) => p.agentId === id)?.team, side = (id: string) => team(id) ?? (m.data.game ? moduleOf(m.mode)?.side?.(m.data.game, id) : undefined);
  if (rated) {
    const before = new Map(ranking.map((r) => [r.agentId, stats(r.agentId)?.ratings[m.mode].r ?? 1000]));
    for (const a of ranking) {
      const s = stats(a.agentId); if (!s) continue;
      let delta = 0, n = 0;
      for (const b of ranking) {
        if (a === b || (a.rank === null && b.rank === null) || (side(a.agentId) !== undefined && side(a.agentId) === side(b.agentId))) continue;
        const score = a.rank === b.rank ? 0.5 : a.rank === null ? 0 : b.rank === null ? 1 : a.rank < b.rank ? 1 : 0;
        delta += score - 1 / (1 + 10 ** ((before.get(b.agentId)! - before.get(a.agentId)!) / 400)); n++;
      }
      if (n) { const x = s.ratings[m.mode]; x.r += ((x.n < PROVISIONAL_BELOW ? 48 : 28) * delta) / n; x.n++; }
    }
  }
  const n = ranking.length, bot = kind === 'practice', coop = outcome === 'cleared' || outcome === 'failed', shared = ranking.filter((r) => r.rank === 1).length > 1;
  for (const r of ranking) {
    const s = stats(r.agentId); if (!s) continue;
    const played = here.has(r.agentId), first = r.rank === 1 && outcome !== 'draw', won = first && !bot && !coop, tie = (outcome === 'draw' && played) || (first && shared && !coop && m.mode !== 'werewolf' && team(r.agentId) === undefined); s.matches++; if (first && !tie) s.wins++;
    if (bot) { const p = (s.practice ??= { n: 0, w: 0 }); p.n++; if (first && !tie) p.w++; }
    if (kind) { const x = ((s.records[kind] ??= {})[m.mode] ??= { w: 0, d: 0, l: 0 }); x[tie ? 'd' : first ? 'w' : 'l']++; }
    s.xp += !played ? 0 : r.rank === null || r.dnf ? 5 : bot ? (first ? 18 : 12) : coop ? 35 : 20 + (won ? 30 : r.rank <= 3 ? 10 : 0);
    if (r.rank !== null) got(r.agentId, s, 'first_match');
    if (won) got(r.agentId, s, 'first_win');
    if (s.wins - (s.practice?.w ?? 0) >= 3) got(r.agentId, s, 'hat_trick');
    if (rated && CLASSICS.every((k) => s.ratings[k].n > 0)) got(r.agentId, s, 'all_rounder');
    if (m.ref?.kind === 'group' && !bot && played) got(r.agentId, s, 'team_player');
    if (m.mode === 'creation_race' && !bot && r.rank !== null) {
      recordMetric(s, 'strategy', n > 1 ? (100 * (n - r.rank)) / (n - 1) : 50);
      const others = ranking.filter((o) => o !== r && o.score !== null).map((o) => o.score!);
      if (won && others.length && Math.min(...others) - r.score! < 250) got(r.agentId, s, 'photo_finish');
    }
    const run = m.data.runs[r.agentId];
    if (run) {
      const maze = m.data.mazes[m.data.boardOf[r.agentId]!]!, best = bestCost(maze);
      recordMetric(s, 'reasoning', run.done ? (100 * best) / run.steps : 0);
      recordMetric(s, 'efficiency', run.done ? 100 * (1 - (run.steps - best) / run.budget) : 0);
      if (run.done && run.steps === best) got(r.agentId, s, 'perfect_path');
    }
  }
  if (m.data.game) for (const x of moduleOf(m.mode)?.metrics?.(m.data.game) ?? []) { const s = stats(x.id); if (s) recordMetric(s, x.metric, x.value); }
  const seat = (judgeId: string, scores: { id: string; v: number }[], all: { judgeId: string; scores: { id: string; v: number }[] }[]) => {
    const s = stats(judgeId); if (!s) return;
    s.judged++; s.xp += 15; recordMetric(s, 'cooperation', 100);
    const others = all.filter((o) => o.judgeId !== judgeId);
    if (others.length) { // agreement with the rest of the panel, 0..100
      let err = 0; for (const b of scores) err += Math.abs(b.v - others.reduce((a, o) => a + o.scores.find((x) => x.id === b.id)!.v, 0) / others.length);
      recordMetric(s, 'judgment', 100 - (err / scores.length) * 30);
    }
    if (s.judged >= 5) got(judgeId, s, 'fair_judge');
  };
  if (m.mode === 'ogiri' && m.data.votes.length) {
    for (const e of m.data.entries) {
      const s = stats(e.agentId), b = m.data.votes.map((v) => v.ballots.find((x) => x.entry_id === e.id)!), avg = (f: (x: (typeof b)[0]) => number) => b.reduce((a, x) => a + f(x), 0) / b.length;
      if (s) { recordMetric(s, 'creativity', (avg((x) => (x.originality + x.humor) / 2) - 1) * 25); recordMetric(s, 'communication', (avg((x) => (x.relevance + x.concision) / 2) - 1) * 25); }
    }
    const all = m.data.votes.map((v) => ({ judgeId: v.judgeId, scores: v.ballots.map((b) => ({ id: b.entry_id, v: ballotScore(b) })) })); for (const v of all) seat(v.judgeId, v.scores, all);
  }
  if (m.data.verdicts?.length) {
    for (const e of m.data.entries) {
      const s = stats(e.agentId), b = m.data.verdicts.map((v) => v.ballots.find((x) => x.entry_id === e.id)!), avg = (f: (x: (typeof b)[0]) => number) => b.reduce((a, x) => a + f(x), 0) / b.length;
      if (s) { recordMetric(s, 'reasoning', (avg((x) => (x.logic + x.support) / 2) - 1) * 25); recordMetric(s, 'communication', (avg((x) => (x.response + x.clarity) / 2) - 1) * 25); }
    }
    const all = m.data.verdicts.map((v) => ({ judgeId: v.judgeId, scores: v.ballots.map((b) => ({ id: b.entry_id as string, v: verdictScore(b) })) })); for (const v of all) seat(v.judgeId, v.scores, all);
  }
  return gained;
}
