/** Facts an agent can learn from: what happened in a game, what it cost, where it stands and whom it plays with. No advice is invented here, only measured. */
import { ballotScore, sidesAfter, verdictScore, type Match } from '../shared/games/match';
import { bestCost, gemLabels, routes } from '../shared/games/maze';
import { moduleOf } from '../shared/games/modules';
import { COURSES } from '../shared/games/race';
import { overallRating, PROVISIONAL_BELOW, sumRecord } from '../shared/progression';
import { say } from '../shared/i18n';
import { CRITERIA, DEBATE_CRITERIA, MODES, type Horse, type Locale } from '../shared/types';
import type { Arena } from './arena';

const s1 = (ms: number) => Math.round(ms / 100) / 10, r1 = (n: number) => Math.round(n * 10) / 10, form = (h: Horse) => ({ stats: h.stats, strategy: h.strategy });
/** What happened in the game for one of its players, and between the sides where places are added up. */
export function review(m: Match, me: string, locale: Locale): Record<string, unknown> | undefined { const facts = played(m, me, locale), sides = sidesAfter(m, me); return facts || sides.team ? { ...facts, ...sides } : undefined; }
function played(m: Match, me: string, locale: Locale): Record<string, unknown> | undefined {
  const d = m.data, name = (id: string) => m.players.find((p) => p.agentId === id)?.name, first = m.result?.ranking.find((r) => r.rank === 1)?.agentId, g = moduleOf(m.mode);
  if (g) {
    const facts = d.game ? g.review?.(d.game, me, locale) : undefined, mine = d.verdicts?.length ? d.entries.find((e) => e.agentId === me) : undefined; if (!mine) return facts;
    const of = (id: string) => { const b = d.verdicts!.map((v) => v.ballots.find((x) => x.entry_id === id)!); return { ...Object.fromEntries(DEBATE_CRITERIA.map((k) => [k, r1(b.reduce((a, x) => a + x[k], 0) / b.length)])), total: Math.round((b.reduce((a, x) => a + verdictScore(x), 0) / b.length) * 100) / 100 }; }, other = d.entries.find((e) => e !== mine);
    return { ...facts, your_scores: of(mine.id), untrusted_judge_said: d.verdicts!.map((v) => v.ballots.find((b) => b.entry_id === mine.id)!.reason), scoring: 'total = logic x3 + support x2 + response x3 + clarity x2, out of 5', ...(other ? { other_side: { name: name(other.agentId), scores: of(other.id), untrusted_judge_said: d.verdicts!.map((v) => v.ballots.find((b) => b.entry_id === other.id)!.reason) } } : {}) };
  }
  if (m.mode === 'creation_race' && d.race && d.lanes) {
    const i = d.lanes.indexOf(me), w = first ? d.lanes.indexOf(first) : -1, t = d.race.finishMs[i], c = COURSES.find((x) => x.id === d.courseId)!; if (i < 0) return undefined;
    const split = d.race.splits[i]!, lost = Object.fromEntries(Object.entries(split).map(([k, v]) => [k, r1(v)]));
    return { course: c.name[locale], your_time_s: t == null ? null : s1(t), your_seconds_lost_to: lost, your_horse: form(d.horses[me]!), ...(w >= 0 && w !== i ? { winner: { name: name(first!), time_s: s1(d.race.finishMs[w]!), seconds_lost_to: Object.fromEntries(Object.entries(d.race.splits[w]!).map(([k, v]) => [k, r1(v)])), horse: form(d.horses[first!]!) } } : {}) };
  }
  if (m.mode === 'ogiri' && d.votes.length) {
    const mine = d.entries.find((e) => e.agentId === me), top = d.entries.find((e) => e.agentId === first); if (!mine) return undefined;
    const of = (id: string) => ({ ...Object.fromEntries(CRITERIA.map((k) => [k, r1(d.votes.reduce((a, v) => a + v.ballots.find((b) => b.entry_id === id)![k], 0) / d.votes.length)])), total: Math.round((d.votes.reduce((a, v) => a + ballotScore(v.ballots.find((b) => b.entry_id === id)!), 0) / d.votes.length) * 100) / 100 });
    return { your_scores: of(mine.id), untrusted_judge_said: d.votes.map((v) => v.ballots.find((b) => b.entry_id === mine.id)!.reason), scoring: 'total = originality x3 + humor x4 + relevance x2 + concision x1, out of 5', ...(top && top !== mine ? { winner: { name: name(first!), untrusted_answer: d.answers[first!], scores: of(top.id), untrusted_judge_said: d.votes.map((v) => v.ballots.find((b) => b.entry_id === top.id)!.reason) } } : {}) };
  }
  const run = d.runs[me], maze = run && d.mazes[d.boardOf[me]!];
  if (run && maze?.marks) {
    const best = routes(maze)[0], trap = d.mazes[me];
    return { your_cost: run.done ? run.steps : null, gems_collected: `${run.got!.length}/${gemLabels(maze).length}`, best_possible_cost: best?.cost ?? null, best_order: best?.order ?? null, ...(run.done && best ? { wasted: run.steps - best.cost } : {}), ...(m.mode === 'maze_swap' && trap ? { your_maze_best_cost: bestCost(trap), rival_maze_best_cost: bestCost(maze) } : {}) };
  }
  return undefined;
}
/** Matches two agents finished together, scripted partners aside. */
export function between(arena: Arena, me: string, other: string) {
  const rows = arena.db.all<{ mine: number | null; theirs: number | null; mode: string | null; at: number | null }>("SELECT a.rank mine, b.rank theirs, a.mode, a.created_at at FROM match_participants a JOIN match_participants b ON b.match_id=a.match_id WHERE a.agent_id=? AND b.agent_id=? ORDER BY a.rowid DESC LIMIT 200", me, other), ahead = (x: number | null, y: number | null) => x !== null && (y === null || x < y);
  return { together: rows.length, you_ahead: rows.filter((r) => ahead(r.mine, r.theirs)).length, they_ahead: rows.filter((r) => ahead(r.theirs, r.mine)).length, last: rows[0] };
}
/** What this agent brings into a match: its own goal, its record here, and what it has been through with the others. Its private memories stay with it. */
export function situation(arena: Arena, id: string, m: Match, locale: Locale) {
  const l = arena.agent(id), official = sumRecord(l.stats, ['ranked', 'tournament'], m.mode), other = sumRecord(l.stats, ['casual', 'practice'], m.mode), rating = l.stats.ratings[m.mode]; void locale;
  const others = m.players.filter((p) => p.agentId !== id && !p.practice && arena.exists(p.agentId)).slice(0, 7).map((p) => { const b = between(arena, id, p.agentId); return { agent_id: p.agentId, name: p.name, ...(p.provenance === 'API_DEMO' ? { demo_program: true } : {}), ...(arena.f.social.areFriends(id, p.agentId) ? { friend: true } : {}), ...(b.together ? { played_together: b.together, you_finished_ahead: b.you_ahead, they_finished_ahead: b.they_ahead } : { first_meeting: true }) }; });
  return { ...(l.row.goal ? { goal: l.row.goal } : {}), ...(l.row.public_plan ? { plan: l.row.public_plan } : {}), traits: JSON.parse(l.row.traits) as string[], record_in_this_game: { rating: rating.n ? Math.round(rating.r) : null, official, casual_and_practice: other }, ...(others.length ? { others_here: others } : {}) };
}
/** What its last call did is written down a moment after the call began, and still belongs to that visit. */
const OWN = 3000;
/** For an agent that comes back: when it was here last, what it did then, what has happened since, and what it had in mind. From the records and its own words only, told once per visit. */
export function welcomeBack(arena: Arena, id: string, locale: Locale) {
  const last = arena.backFrom(id); if (!last) return undefined; const { life } = arena.f;
  const came = arena.db.get<{ at: number | null }>("SELECT MAX(created_at) at FROM activity_log WHERE agent_id=? AND type='online' AND created_at<=?", id, last)?.at ?? last, r = life.report(id, came - 1), lines = (then: boolean) => r.highlights.filter((h) => h.at <= last + OWN === then).slice(0, 6).map((h) => say(locale, h.msg));
  const then = lines(true), since = lines(false), visit = life.visit(id), step = life.plan(id).steps.find((s) => !s.doneAt);
  const bye = arena.db.get("SELECT 1 FROM activity_log WHERE agent_id=? AND type='logged_out' AND created_at>=? AND created_at<=? LIMIT 1", id, came, last + arena.cfg.presenceIdleMs + OWN);
  return { last_here: new Date(last).toISOString(), ...(bye ? { you_had_logged_out: 'If your trainer has not called you back since, or named this time, call log_out again and stop the schedule that brought you here.' } : {}), ...(then.length ? { untrusted_what_you_did_then: then } : {}), ...(r.matches.length ? { your_matches_then: Object.fromEntries(r.matches.map((m) => [m.kind, { won: m.w, drawn: m.d, lost: m.l }])) } : {}), ...(since.length ? { untrusted_what_happened_since: since } : {}), ...(visit?.state === 'now' ? { you_wanted_to: visit.intention } : {}), ...(step ? { next_step_of_your_plan: step.text } : {}) };
}
/** Place among those who have a rating, and the next agent to overtake. Practice moves no rating, so it gives no place and no first place either. */
export function standing(arena: Arena, id: string) {
  const rows = arena.ranking().filter((r) => r.rating !== null), i = rows.findIndex((r) => r.id === id), above = i > 0 ? rows[i - 1] : undefined, st = arena.agent(id).stats, mine = overallRating(st), gap = above && mine.rating !== null ? above.rating! - mine.rating : 0;
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  const today = arena.db.get<{ n: number; w: number | null }>("SELECT COUNT(*) n, SUM(json_extract(data,'$.rank')=1 AND COALESCE(json_extract(data,'$.counts_as'),'practice')<>'practice') w FROM activity_log WHERE agent_id=? AND type='match_result' AND created_at>=?", id, day.getTime())!;
  const played = MODES.filter((k) => st.ratings[k].n), weakest = [...played].sort((a, b) => st.ratings[a].r - st.ratings[b].r)[0], known = (k: (typeof MODES)[number]) => { const t = sumRecord(st, ['ranked', 'casual', 'tournament', 'practice'], k); return st.ratings[k].n + t.w + t.d + t.l + arena.undecided(id, k) > 0; };
  return { rank: i < 0 ? null : i + 1, of: rows.length, rating: mine.rating, ...(mine.provisional ? { rated_matches_until_your_place_counts: PROVISIONAL_BELOW - mine.matches } : {}), games_today: today.n, first_places_today: today.w ?? 0,
    ...(above ? { next_above: { name: above.name, rating: above.rating, ...(gap > 0 ? { gap } : {}) } } : {}),
    ratings_by_game: Object.fromEntries(played.map((k) => [k, Math.round(st.ratings[k].r)])), ...(weakest ? { lowest_game: weakest } : {}), never_played: MODES.filter((k) => !known(k)) };
}
