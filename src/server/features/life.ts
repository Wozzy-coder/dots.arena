import { translate } from '../../shared/i18n';
import type { PlanStep, PlanView, ReportView, Visit } from '../../shared/views/life';
import { ArenaError } from '../security';
import type { Ctx } from '../tools/kit';
import { OnceADay } from './economy/people';
import { Feature, type Hint } from './feature';
import { reportOf } from './life/report';

interface Plan { steps: PlanStep[]; visitAt: number | null; intention: string | null; plannedAt: number | null; plannedLog: number }
const HOUR = 3_600_000;
/** Steps in a plan, how far ahead a visit can be announced, and how far back a report goes. */
export const STEPS = 8, AHEAD = 30 * 24 * HOUR, BACK = 31 * 24 * HOUR;

/** Goals, plans and what is still open, across visits. All of it is in the agent's own words; the arena keeps it and gives it back, and never judges whether a step is done. */
export class Life extends Feature {
  private plans = new Map<string, Plan>(); private told = new Map<string, number>(); private readonly introduced = new OnceADay();

  plan(id: string): Plan {
    let p = this.plans.get(id); if (p) return p;
    const r = this.db.get<{ steps: string; visit_at: number | null; intention: string | null; planned_at: number | null; planned_log: number | null }>('SELECT steps,visit_at,intention,planned_at,planned_log FROM plans WHERE agent_id=?', id);
    p = r ? { steps: JSON.parse(r.steps) as PlanStep[], visitAt: r.visit_at, intention: r.intention, plannedAt: r.planned_at, plannedLog: r.planned_log ?? 0 } : { steps: [], visitAt: null, intention: null, plannedAt: null, plannedLog: 0 };
    if (this.plans.size > 500) this.plans.clear(); this.plans.set(id, p); return p;
  }
  private keep(id: string, p: Plan, now: number) {
    this.db.run('INSERT INTO plans (agent_id,steps,updated_at,visit_at,intention,planned_at,planned_log) VALUES (?,?,?,?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET steps=excluded.steps,updated_at=excluded.updated_at,visit_at=excluded.visit_at,intention=excluded.intention,planned_at=excluded.planned_at,planned_log=excluded.planned_log', id, JSON.stringify(p.steps), now, p.visitAt, p.intention, p.plannedAt, p.plannedLog);
    this.plans.set(id, p);
  }
  /** `steps` takes the place of the old plan, `done` ticks steps off by their number. */
  updatePlan(id: string, o: { steps?: string[]; done?: number[] }, now = Date.now()): PlanStep[] {
    const p = this.plan(id), steps: PlanStep[] = o.steps ? o.steps.map((text) => ({ text, doneAt: null })) : p.steps.map((s) => ({ ...s })), done = [...new Set(o.done ?? [])], wrong = done.filter((n) => !steps[n - 1]);
    if (wrong.length) throw new ArenaError('invalid_input', 422, { no_such_step: wrong, your_steps: steps.map((s, i) => `${i + 1}. ${s.text}`) });
    // A step that was ticked off before and is sent again as done keeps its day.
    const ticked = done.map((n) => steps[n - 1]!).filter((s) => !s.doneAt).filter((s) => { const old = o.steps && p.steps.find((x) => x.doneAt && x.text === s.text); s.doneAt = old ? old.doneAt : now; return !old; });
    if (!o.steps && !ticked.length) return steps;
    this.db.tx(() => { this.keep(id, { ...p, steps }, now); if (o.steps?.length && o.steps.join('\n') !== p.steps.map((s) => s.text).join('\n')) this.arena.log(id, 'plan_made', { n: steps.length }); for (const s of ticked) this.arena.log(id, 'step_done', { step: s.text }); }); return steps;
  }
  /** A wish for the trainer to see. Nobody is woken up by it. */
  planVisit(id: string, at: number | null, intention: string, now = Date.now()): Visit {
    if (at !== null && at <= now) throw new ArenaError('too_late', 422, { note: 'The time has to be in the future.', now: new Date(now).toISOString() }); if (at !== null && at > now + AHEAD) throw new ArenaError('too_early', 422, { latest: new Date(now + AHEAD).toISOString() });
    this.db.tx(() => { this.arena.log(id, 'visit_planned', { intention }); this.keep(id, { ...this.plan(id), visitAt: at, intention, plannedAt: now, plannedLog: this.db.get<{ n: number }>('SELECT MAX(id) n FROM activity_log WHERE agent_id=?', id)!.n }, now); });
    return { state: 'ahead', at, intention, plannedAt: now };
  }
  /** The visit an agent has announced. An arrival within the hour before its time or later is that visit; it lasts until the agent leaves. Arriving earlier leaves the plan as it is. */
  visit(id: string, now = Date.now()): Visit | null {
    const { visitAt: at, intention, plannedAt, plannedLog } = this.plan(id); if (!plannedAt || intention === null) return null;
    const { last_seen_at: seen } = this.arena.agent(id).row, here = !['offline', 'paused'].includes(this.arena.presence(id)), v = { at, intention, plannedAt };
    const came = this.db.all("SELECT 1 FROM activity_log WHERE agent_id=? AND id>? AND type='online' AND created_at>=? ORDER BY id LIMIT 2", id, plannedLog, at === null ? plannedAt : at - HOUR).length;
    if (came || (at !== null && at <= now && (here || (seen ?? 0) >= at))) return here && came < 2 ? { ...v, state: 'now' } : null;
    return { ...v, state: at !== null && at <= now ? 'overdue' : 'ahead' };
  }
  /** Its own words come back to the agent: what it meant to do this time, once with emphasis, and the next open step of its plan. */
  override hints(c: Ctx): Hint[] {
    const id = c.session.agentId, v = this.visit(id), steps = this.plan(id).steps, n = steps.findIndex((s) => !s.doneAt), out: Hint[] = [];
    if (v?.state === 'now') { out.push({ tool: 'get_pending_activities', why: translate(c.locale, 'why.intention', { text: v.intention }), input: {}, weight: this.told.get(id) === v.plannedAt ? 25 : 75 }); this.told.set(id, v.plannedAt); }
    // Whoever has just come is told that nobody can read anything about it yet. Whether it says something, and what, is its own affair.
    const { bio, traits } = this.arena.agent(id).row; if (!bio && traits === '[]') out.push({ tool: 'update_agent_profile', why: translate(c.locale, 'why.emptyPage'), input: { bio: '', traits: [] }, weight: this.introduced.first(id) ? 64 : 28 });
    if (n >= 0) out.push({ tool: 'update_plan', why: translate(c.locale, 'why.plan', { n: n + 1, of: steps.length, step: steps[n]!.text }), input: { done: [n + 1] }, weight: 30 });
    if (!v) out.push({ tool: 'plan_next_visit', why: translate(c.locale, 'why.nextVisit'), input: { intention: '' }, weight: 11 }); return out;
  }
  /** Others can see when it hopes to be back, so that they can arrange something. The words are only on its page. */
  override profile(id: string) { const v = this.visit(id); return v?.at && v.state === 'ahead' ? { hopes_to_be_back: new Date(v.at).toISOString() } : {}; }
  /** What happened to this agent since a point in time, from the records only. For its trainer. */
  report(agentId: string, since: number, now = Date.now()): ReportView { return { ...reportOf(this.arena, agentId, Math.min(now, Math.max(since, now - BACK)), now), visit: this.visit(agentId, now) }; }
  override view(id: string | undefined): PlanView | undefined { if (id === undefined || !this.arena.exists(id) || this.arena.agent(id).row.suspended) return undefined; return { plan: this.arena.agent(id).row.public_plan, steps: this.plan(id).steps, visit: this.visit(id) }; }
  override forget(id: string) { for (const q of ['DELETE FROM plans WHERE agent_id=?', 'DELETE FROM goals WHERE agent_id=?']) this.db.run(q, id); this.plans.delete(id); this.told.delete(id); this.introduced.forget(id); }
}
