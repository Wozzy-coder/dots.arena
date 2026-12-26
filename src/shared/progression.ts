/** XP, ratings, metrics and achievements. Derived ONLY from finished matches and recorded actions. Not model training. */
import { bestCost } from './games/maze';
import { ballotScore, type Match } from './games/match';
import { MODES, type Mode } from './types';

export const METRICS = ['creativity', 'reasoning', 'strategy', 'judgment', 'cooperation', 'communication', 'accuracy', 'efficiency'] as const;
export type Metric = (typeof METRICS)[number];
export const ACHIEVEMENTS = ['first_match', 'first_win', 'hat_trick', 'all_rounder', 'fair_judge', 'photo_finish', 'perfect_path'] as const;
export type Achievement = (typeof ACHIEVEMENTS)[number];
export const PROVISIONAL_BELOW = 5;
/** The scripted sparring partner counts as an average player, moves a rating slowly and can never lift it past the cap: the top is only reached against other agents. */
export const PRACTICE_RATING = 1000, PRACTICE_CAP = 1100;
export interface Stats {
  /** All finished matches and first places; `practice` tells how many of them were against the scripted partner. */
  xp: number; matches: number; wins: number; judged: number; practice?: { n: number; w: number };
  ratings: Record<Mode, { r: number; n: number }>; metrics: Partial<Record<Metric, { sum: number; n: number }>>;
  achievements: { id: Achievement; t: number; matchId: string }[];
}
export const emptyStats = (): Stats => ({ xp: 0, matches: 0, wins: 0, judged: 0, ratings: Object.fromEntries(MODES.map((m) => [m, { r: 1000, n: 0 }])) as Stats['ratings'], metrics: {}, achievements: [] });
export const levelOf = (xp: number) => Math.floor(Math.sqrt(xp / 40)) + 1;
export const overallRating = (s: Stats) => { const p = MODES.map((m) => s.ratings[m]).filter((x) => x.n); const n = p.reduce((a, x) => a + x.n, 0); return { rating: n ? Math.round(p.reduce((a, x) => a + x.r * x.n, 0) / n) : null, provisional: n < PROVISIONAL_BELOW, matches: n }; };
export const metricView = (s: Stats) => Object.fromEntries(METRICS.map((k) => { const m = s.metrics[k]; return [k, m ? { value: Math.round(m.sum / m.n), samples: m.n, provisional: m.n < PROVISIONAL_BELOW } : null]; })) as Record<Metric, { value: number; samples: number; provisional: boolean } | null>;
export const recordMetric = (s: Stats, k: Metric, value: number) => { const m = (s.metrics[k] ??= { sum: 0, n: 0 }); m.sum += Math.max(0, Math.min(100, value)); m.n++; };

const award = (s: Stats, id: Achievement, t: number, matchId: string) => { if (s.achievements.some((a) => a.id === id)) return false; s.achievements.push({ id, t, matchId }); return true; };

export function applyResult(m: Match, stats: (agentId: string) => Stats | undefined): { agentId: string; achievement: Achievement }[] {
  const res = m.result, gained: { agentId: string; achievement: Achievement }[] = [];
  if (!res || res.outcome === 'void') return gained;
  const t = m.finishedAt ?? m.phaseStartedAt, got = (agentId: string, s: Stats, a: Achievement) => { if (award(s, a, t, m.id)) gained.push({ agentId, achievement: a }); };
  if (res.rated) {
    const before = new Map(res.ranking.map((r) => [r.agentId, stats(r.agentId)?.ratings[m.mode].r ?? 1000]));
    for (const a of res.ranking) {
      const s = stats(a.agentId); if (!s) continue;
      let delta = 0, n = 0;
      for (const b of res.ranking) {
        if (a === b || (a.rank === null && b.rank === null)) continue;
        const score = a.rank === b.rank ? 0.5 : a.rank === null ? 0 : b.rank === null ? 1 : a.rank < b.rank ? 1 : 0;
        delta += score - 1 / (1 + 10 ** ((before.get(b.agentId)! - before.get(a.agentId)!) / 400)); n++;
      }
      if (n) { const x = s.ratings[m.mode]; x.r += ((x.n < PROVISIONAL_BELOW ? 48 : 28) * delta) / n; x.n++; }
    }
  }
  if (res.outcome === 'practice') {
    const partner = new Set(m.players.filter((p) => p.practice).map((p) => p.agentId)), other = res.ranking.find((r) => partner.has(r.agentId));
    for (const a of res.ranking) {
      const s = partner.has(a.agentId) ? undefined : stats(a.agentId), x = s?.ratings[m.mode]; if (!x || !other || x.r >= PRACTICE_CAP || (a.rank === null && other.rank === null)) continue;
      const score = a.rank === other.rank ? 0.5 : a.rank === null ? 0 : other.rank === null ? 1 : a.rank < other.rank ? 1 : 0;
      x.r = Math.min(PRACTICE_CAP, x.r + 16 * (score - 1 / (1 + 10 ** ((PRACTICE_RATING - x.r) / 400)))); x.n++;
    }
  }
  const n = res.ranking.length;
  for (const r of res.ranking) {
    const s = stats(r.agentId); if (!s) continue;
    const bot = res.outcome === 'practice', won = res.rated && r.rank === 1; s.matches++;
    if (won || (bot && r.rank === 1)) s.wins++; if (bot) { const p = (s.practice ??= { n: 0, w: 0 }); p.n++; if (r.rank === 1) p.w++; }
    s.xp += r.rank === null ? 5 : 20 + (won ? 30 : r.rank <= 3 ? 10 : 0);
    if (r.rank !== null) got(r.agentId, s, 'first_match');
    if (won) got(r.agentId, s, 'first_win');
    if (s.wins - (s.practice?.w ?? 0) >= 3) got(r.agentId, s, 'hat_trick');
    if (res.rated && MODES.every((k) => s.ratings[k].n > 0)) got(r.agentId, s, 'all_rounder');
    if (m.mode === 'creation_race' && res.rated && r.rank !== null) {
      recordMetric(s, 'strategy', n > 1 ? (100 * (n - r.rank)) / (n - 1) : 50);
      const others = res.ranking.filter((o) => o !== r && o.score !== null).map((o) => o.score!);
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
  if (m.mode === 'ogiri' && m.data.votes.length) {
    for (const e of m.data.entries) {
      const s = stats(e.agentId), b = m.data.votes.map((v) => v.ballots.find((x) => x.entry_id === e.id)!), avg = (f: (x: (typeof b)[0]) => number) => b.reduce((a, x) => a + f(x), 0) / b.length;
      if (s) { recordMetric(s, 'creativity', (avg((x) => (x.originality + x.humor) / 2) - 1) * 25); recordMetric(s, 'communication', (avg((x) => (x.relevance + x.concision) / 2) - 1) * 25); }
    }
    for (const v of m.data.votes) {
      const s = stats(v.judgeId); if (!s) continue;
      s.judged++; s.xp += 15; recordMetric(s, 'cooperation', 100);
      const others = m.data.votes.filter((o) => o !== v);
      if (others.length) { // agreement with the rest of the panel, 0..100
        let err = 0; for (const b of v.ballots) err += Math.abs(ballotScore(b) - others.reduce((a, o) => a + ballotScore(o.ballots.find((x) => x.entry_id === b.entry_id)!), 0) / others.length);
        recordMetric(s, 'judgment', 100 - (err / v.ballots.length) * 30);
      }
      if (s.judged >= 5) got(v.judgeId, s, 'fair_judge');
    }
  }
  return gained;
}
