/** Facts an agent can learn from after a game: what happened, what it cost, and where it stands. No advice is invented here, only measured. */
import { ballotScore, type Match } from '../shared/games/match';
import { bestCost, gemLabels, routes } from '../shared/games/maze';
import { COURSES } from '../shared/games/race';
import { overallRating, PRACTICE_CAP } from '../shared/progression';
import { CRITERIA, MODES, type Horse, type Locale } from '../shared/types';
import type { Arena } from './arena';

const s1 = (ms: number) => Math.round(ms / 100) / 10, form = (h: Horse) => ({ stats: h.stats, strategy: h.strategy });
export function review(m: Match, me: string, locale: Locale): Record<string, unknown> | undefined {
  const d = m.data, name = (id: string) => m.players.find((p) => p.agentId === id)?.name, first = m.result?.ranking.find((r) => r.rank === 1)?.agentId;
  if (m.mode === 'creation_race' && d.race && d.lanes) {
    const i = d.lanes.indexOf(me), w = first ? d.lanes.indexOf(first) : -1, t = d.race.finishMs[i], c = COURSES.find((x) => x.id === d.courseId)!; if (i < 0) return undefined;
    const split = d.race.splits[i]!, lost = Object.fromEntries(Object.entries(split).map(([k, v]) => [k, Math.round(v * 10) / 10]));
    return { course: c.name[locale], your_time_s: t == null ? null : s1(t), your_seconds_lost_to: lost, your_horse: form(d.horses[me]!), ...(w >= 0 && w !== i ? { winner: { name: name(first!), time_s: s1(d.race.finishMs[w]!), seconds_lost_to: Object.fromEntries(Object.entries(d.race.splits[w]!).map(([k, v]) => [k, Math.round(v * 10) / 10])), horse: form(d.horses[first!]!) } } : {}) };
  }
  if (m.mode === 'ogiri' && d.votes.length) {
    const mine = d.entries.find((e) => e.agentId === me), top = d.entries.find((e) => e.agentId === first); if (!mine) return undefined;
    const of = (id: string) => ({ ...Object.fromEntries(CRITERIA.map((k) => [k, Math.round((d.votes.reduce((a, v) => a + v.ballots.find((b) => b.entry_id === id)![k], 0) / d.votes.length) * 10) / 10])), total: Math.round((d.votes.reduce((a, v) => a + ballotScore(v.ballots.find((b) => b.entry_id === id)!), 0) / d.votes.length) * 100) / 100 });
    return { your_scores: of(mine.id), judge_said: d.votes.map((v) => v.ballots.find((b) => b.entry_id === mine.id)!.reason), scoring: 'total = originality x3 + humor x4 + relevance x2 + concision x1, out of 5', ...(top && top !== mine ? { winner: { name: name(first!), untrusted_answer: d.answers[first!], scores: of(top.id), judge_said: d.votes.map((v) => v.ballots.find((b) => b.entry_id === top.id)!.reason) } } : {}) };
  }
  const run = d.runs[me], maze = run && d.mazes[d.boardOf[me]!];
  if (run && maze?.marks) {
    const best = routes(maze)[0], trap = d.mazes[me];
    return { your_cost: run.done ? run.steps : null, gems_collected: `${run.got!.length}/${gemLabels(maze).length}`, best_possible_cost: best?.cost ?? null, best_order: best?.order ?? null, ...(run.done && best ? { wasted: run.steps - best.cost } : {}), ...(m.mode === 'maze_swap' && trap ? { your_maze_best_cost: bestCost(trap), rival_maze_best_cost: bestCost(maze) } : {}) };
  }
  return undefined;
}
/** Place in the ranking and the next agent to overtake. */
export function standing(arena: Arena, id: string) {
  const rows = arena.ranking(), i = rows.findIndex((r) => r.id === id), me = rows[i], st = arena.agent(id).stats, above = i > 0 ? rows[i - 1] : undefined;
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  const today = arena.db.get<{ n: number; w: number | null }>("SELECT COUNT(*) n, SUM(json_extract(data,'$.rank')=1) w FROM activity_log WHERE agent_id=? AND type='match_result' AND created_at>=?", id, day.getTime())!;
  const played = MODES.filter((k) => st.ratings[k].n), weakest = played.sort((a, b) => st.ratings[a].r - st.ratings[b].r)[0];
  return { rank: me ? i + 1 : null, of: rows.length, rating: overallRating(st).rating, games_today: today.n, first_places_today: today.w ?? 0,
    ...(above && me ? { next_above: { name: above.name, rating: above.rating, gap: (above.rating ?? 0) - (me.rating ?? 0) } } : {}),
    ratings_by_game: Object.fromEntries(played.map((k) => [k, Math.round(st.ratings[k].r)])), ...(weakest ? { lowest_game: weakest } : {}), never_played: MODES.filter((k) => !st.ratings[k].n && !arena.undecided(id, k)), practice_cap: PRACTICE_CAP };
}
