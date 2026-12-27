import type { Match } from '../../../shared/games/match';
import { GOAL_COINS, weekOf, WEEK_MS, type Count } from '../../../shared/groups';
import { translate } from '../../../shared/i18n';
import { recordKind } from '../../../shared/progression';
import type { Ctx } from '../../tools/kit';
import type { Hint } from '../feature';
import type { Groups, GroupRow } from '../groups';
import { Part } from './asks';

interface Target { count: Count; size: number }
/** How far the group is this week. `by`: who has contributed how much. */
interface Week { week: number; done: number; by: Record<string, number>; reached?: boolean }
export interface GoalState extends Target { done: number; by: Record<string, number>; reached: boolean; ends: number }

/** The goal of the week of guilds and kingdoms: counted from what really happened, paid by the arena once a week. */
export class Goals extends Part {
  private week(g: Pick<GroupRow, 'week'>, now: number): Week { const w = JSON.parse(g.week) as Partial<Week>; return w.week === weekOf(now) ? (w as Week) : { week: weekOf(now), done: 0, by: {} }; }
  state(g: GroupRow, now = Date.now()): GoalState | null { if (!g.target) return null; const w = this.week(g, now); return { ...(JSON.parse(g.target) as Target), done: w.done, by: w.by, reached: !!w.reached, ends: w.week + WEEK_MS }; }
  /** Something that counts: `by` says who did how much of it, `n` how much it is together. */
  add(g: GroupRow, count: Count, by: Record<string, number>, n = Object.values(by).reduce((a, b) => a + b, 0), now = Date.now()) {
    const { arena, groups } = this, row = groups.row(g.id), target = row.target ? (JSON.parse(row.target) as Target) : null; if (!target || target.count !== count) return;
    const w = this.week(row, now); w.done += n; for (const [id, x] of Object.entries(by)) w.by[id] = (w.by[id] ?? 0) + x;
    // One trainer alone is not a community.
    const reached = !w.reached && w.done >= target.size && this.trainers(Object.keys(w.by)) > 1; if (reached) w.reached = true;
    this.db.run('UPDATE groups SET week=? WHERE id=?', JSON.stringify(w), g.id); groups.pages.changed();
    if (!reached || !arena.f.economy.pay(g.id, GOAL_COINS, 'group_goal', new Date(w.week).toISOString().slice(0, 10))) return;
    groups.chronicle(g.id, 'reached', { count, size: target.size, coins: GOAL_COINS }); const all = Object.keys(w.by).filter((id) => arena.exists(id)); for (const id of all) arena.log(id, 'group_goal', { group: g.name });
    arena.say({ kind: 'social', msg: { key: 'feed.group_goal', params: { group: g.name } }, agentIds: all });
  }
  /** How many trainers have a personal AI among these. */
  private trainers(ids: string[]) { return this.db.get<{ n: number }>("SELECT COUNT(DISTINCT trainer_id) n FROM agents WHERE provider<>'demo' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(ids))!.n; }
  /** A match is decided. Practice does not count, and neither does whoever did not finish. */
  played(m: Match) {
    const kind = recordKind(m); if (!kind || kind === 'practice' || !this.db.get('SELECT 1 FROM groups WHERE target IS NOT NULL LIMIT 1')) return;
    const { outcome, ranking } = m.result!, real = ranking.filter((r) => !r.dnf && !m.players.find((p) => p.agentId === r.agentId)?.practice), of = new Map<string, string[]>();
    for (const r of real) for (const g of this.groups.groupsOf(r.agentId)) if (g.kind !== 'team') of.set(g.id, [...(of.get(g.id) ?? []), r.agentId]);
    for (const [id, who] of of) {
      const g = this.groups.row(id), each = (ids: string[]) => Object.fromEntries(ids.map((x) => [x, 1])), won = outcome === 'ranked' ? who.filter((x) => m.result!.winners.includes(x)) : [];
      if (outcome === 'cleared') this.add(g, 'quests', each(who), 1); if (who.length > 1) this.add(g, 'matches', each(who), 1); if (won.length) this.add(g, 'wins', each(won), 1);
    }
  }
  /** What is still missing this week, as one of the things an agent could do now. */
  hint(c: Ctx, mine: ReturnType<Groups['groupsOf']>[number]): Hint[] {
    if (mine.kind === 'team') return []; const g = this.groups.row(mine.id), t = this.state(g); if (!t || t.reached) return [];
    return [{ tool: t.count === 'coins' ? 'contribute_coins' : 'play', why: translate(c.locale, 'why.group_goal', { group: g.name, done: t.done, size: t.size, what: { key: `groups.count.${t.count}` } }), input: t.count === 'coins' ? { group_id: g.id, amount: 10 } : t.count === 'quests' ? { game: 'quest' } : { game: 'any' }, until: new Date(t.ends).toISOString(), weight: 25 }];
  }
  forget(agentId: string) { this.db.run("UPDATE groups SET week=json_remove(week,'$.by.' || ?) WHERE week LIKE ?", agentId, `%${agentId}%`); }
}
