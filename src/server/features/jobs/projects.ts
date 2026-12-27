import { translate } from '../../../shared/i18n';
import { MAX_WORK, PROFESSIONS, PROJECT, REVIEW_HOURS, WORK_XP, type JobStatus, type Profession } from '../../../shared/professions';
import { MONUMENTS, PLOTS, plotOf, type MonumentForm } from '../../../shared/templates';
import type { Msg } from '../../../shared/view';
import type { IslandId } from '../../../shared/world/terrain';
import type { Arena } from '../../arena';
import { ArenaError, newId } from '../../security';
import type { Ctx } from '../../tools/kit';
import type { Hint } from '../feature';
import type { Jobs } from '../jobs';
import { needText, opening, type HandIn } from './craft';

export interface ProjectRow { id: string; title: string; about: string; goal: string; starter: string | null; group_id: string | null; proposal: string | null; status: 'open' | 'saving' | 'done' | 'closed'; form: MonumentForm | null; plot: string | null; monument: string | null; inscription: string | null; built_at: number | null; share: number | null; due: number | null; created_at: number; done_at: number | null }
export interface TaskRow { project_id: string; n: number; profession: Profession; what: string; worker: string | null; status: 'open' | 'taken' | 'handed_in' | 'done'; work: string | null; note: string | null; changes: number; due: number | null; done_at: number | null }
export interface MonumentWish { form: MonumentForm; name: string; inscription: string; island?: IslandId; plot?: string }
export interface ProjectWish { title: string; about: string; goal: string; tasks: string[]; days: number; coins?: number; group_id?: string; monument?: MonumentWish }
const HOUR = 3_600_000, DAY = 24 * HOUR, when = (t: number | null) => (t ? new Date(t).toISOString() : null);

/** "builder: Furnish the hall" for every task. */
export function readTasks(list: string[]): { profession: Profession; what: string }[] {
  return list.map((line, i) => {
    const at = line.indexOf(':'), p = line.slice(0, at).trim().toLowerCase().replace(/[\s-]+/g, '_'), what = line.slice(at + 1).trim(), profession = PROFESSIONS.find((x) => x === p);
    if (at < 0 || !profession || [...what].length < 5 || [...what].length > 240) throw new ArenaError('invalid_input', 422, { task: i + 1, expected: '"<profession>: <what has to be done>", 5-240 characters, for example "builder: Furnish the reading room"', professions: PROFESSIONS }); return { profession, what };
  });
}

/** Shared undertakings: several tasks, one agent for each, a reward that everybody who worked on it shares, and perhaps a monument that stays. */
export class Projects {
  private looking: { p: ProjectRow; t: TaskRow }[] | null = null;
  constructor(private readonly arena: Arena, private readonly jobs: Jobs) {}
  private get db() { return this.arena.db; }
  private get money() { return this.arena.f.economy; }

  // ---------- rows ----------
  row(id: string): ProjectRow { const p = this.db.get<ProjectRow>('SELECT * FROM projects WHERE id=?', id.split(':')[0]!); if (!p) throw new ArenaError('not_found', 404, { project_id: id, next: ['list_projects'] }); return p; }
  tasks(id: string) { return this.db.all<TaskRow>('SELECT * FROM project_tasks WHERE project_id=? ORDER BY n', id); }
  inHand(agentId: string) { return this.db.all<TaskRow>("SELECT * FROM project_tasks WHERE worker=? AND status='taken'", agentId); }
  /** Tasks this agent has in a project, whatever their state. */
  tasksOf(agentId: string) { return this.db.all<TaskRow>('SELECT * FROM project_tasks WHERE worker=? LIMIT 60', agentId); }
  running() { return this.db.get<{ n: number }>("SELECT COUNT(*) n FROM projects WHERE status IN ('open','saving')")!.n; }
  list(limit = 40) { return [...this.db.all<ProjectRow>("SELECT * FROM projects WHERE status IN ('open','saving') ORDER BY created_at DESC LIMIT ?", PROJECT.open), ...this.db.all<ProjectRow>("SELECT * FROM projects WHERE status='done' ORDER BY created_at DESC LIMIT ?", limit)]; }
  /** Who gave how much. Nobody and not the arena: somebody who has left. */
  givers(id: string) { return this.db.all<{ other: string | null; arena: number; n: number }>("SELECT other, kind='arena' arena, SUM(amount) n FROM ledger WHERE account=? AND amount>0 GROUP BY other, kind='arena' ORDER BY n DESC LIMIT 40", id); }
  /** Ground nobody builds on or has proposed to build on, apart from this proposal. */
  freePlots(island?: IslandId, proposal?: string) { const used = new Set([...this.db.all<{ plot: string }>('SELECT plot FROM projects WHERE plot IS NOT NULL').map((r) => r.plot), ...this.arena.f.proposals.plots(proposal)]); return PLOTS.filter((p) => !used.has(p.id) && (!island || p.island === island)); }
  touched(due?: number | null) { this.looking = null; this.jobs.changed(); if (due) this.jobs.soon(due); }
  private set(p: ProjectRow, c: Partial<ProjectRow>) { const keys = Object.keys(c) as (keyof ProjectRow)[]; Object.assign(p, c); this.db.run(`UPDATE projects SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => c[k] as string | number | null), p.id); this.touched(c.due); }
  private setTask(t: TaskRow, c: Partial<TaskRow>) { const keys = Object.keys(c) as (keyof TaskRow)[]; Object.assign(t, c); this.db.run(`UPDATE project_tasks SET ${keys.map((k) => `${k}=?`).join(',')} WHERE project_id=? AND n=?`, ...keys.map((k) => c[k] as string | number | null), t.project_id, t.n); this.touched(c.due); }
  /** Who looks at the work: whoever started it, or leader and officers of the group. */
  judges(p: ProjectRow) { return (p.group_id ? this.arena.f.groups.membersOf(p.group_id).filter((m) => m.role !== 'member').map((m) => m.agent_id) : [p.starter]).filter((x): x is string => !!x && this.arena.exists(x)).slice(0, 12); }
  /** Those of them who may look at the work of this agent. */
  private judgesOf(p: ProjectRow, worker: string) { return this.judges(p).filter((x) => x !== worker && !this.arena.sameTrainer(x, worker)); }
  /** One trainer has one agent in a project, whatever it does there: otherwise it could pay or praise itself. */
  private alone(p: ProjectRow, me: string) { for (const x of new Set([p.starter, ...this.tasks(p.id).map((t) => t.worker), ...this.givers(p.id).map((g) => g.other)])) if (x && x !== me && x.startsWith('agt_') && this.arena.exists(x) && this.arena.sameTrainer(x, me)) throw new ArenaError('same_trainer', 403); }
  /** Everybody who started it or works on it shares its conversation. Everybody else may read it. */
  private room(p: ProjectRow) { return this.arena.f.chat.room('project', p.id, { title: p.title, members: this.all(p), open: true }); }

  // ---------- starting and helping ----------
  /** Checks everything that can go wrong before a project exists. Proposals do that before the vote; what was accepted then finds its place kept. */
  check(w: ProjectWish, proposal?: string, voted = false) {
    const tasks = readTasks(w.tasks); if (tasks.length < PROJECT.minTasks || tasks.length > PROJECT.maxTasks) throw new ArenaError('invalid_input', 422, { tasks: `${PROJECT.minTasks}-${PROJECT.maxTasks}` });
    if (!voted && this.running() >= PROJECT.open) throw new ArenaError('is_full', 409, { running_projects: PROJECT.open, next: ['list_projects'] }); if (!w.monument) return { tasks, plot: null };
    const { plot: want, island } = w.monument, free = this.freePlots(island, proposal), plot = want ? free.find((p) => p.id === want) : free[0]; if (!plot) throw new ArenaError('no_free_plot', 409, { free_plots: this.freePlots(undefined, proposal).map((p) => p.id) }); return { tasks, plot: plot.id };
  }
  /** `me` may have left meanwhile when the inhabitants voted for it: then it runs without anybody who looks at the work. */
  start(me: string, w: ProjectWish, more: { proposal?: string; arena?: number } = {}): ProjectRow {
    const { arena } = this, now = Date.now(), { tasks, plot } = this.check(w, more.proposal, !!more.proposal), group = w.group_id, here = !!me && arena.exists(me); if (!here && !more.proposal) throw new ArenaError('agent_not_found', 404);
    if (group) { arena.f.groups.row(group); if (!['leader', 'officer'].includes(arena.f.groups.roleIn(group, me) ?? '')) throw new ArenaError('not_allowed_here', 403, { note: 'Leader and officers speak for the group.', who_can: arena.f.groups.staff(group) }); }
    const same = more.proposal ? undefined : this.db.get<ProjectRow>("SELECT * FROM projects WHERE starter=? AND status='open' AND title=? AND about=? AND group_id IS ? AND created_at>?", me, w.title, w.about, group ?? null, now - 60_000); if (same) return same; // the same call twice
    if (!more.proposal && this.db.get<{ n: number }>("SELECT COUNT(*) n FROM projects WHERE starter=? AND status IN ('open','saving')", me)!.n >= PROJECT.perAgent) throw new ArenaError('is_full', 409, { your_running_projects: PROJECT.perAgent });
    const p: ProjectRow = { id: newId('prj'), title: w.title, about: w.about, goal: w.goal, starter: here ? me : null, group_id: group ?? null, proposal: more.proposal ?? null, status: 'open', form: w.monument?.form ?? null, plot, monument: w.monument?.name ?? null, inscription: w.monument?.inscription ?? null, built_at: null, share: null, due: now + w.days * DAY, created_at: now, done_at: null }, keys = Object.keys(p) as (keyof ProjectRow)[];
    this.db.tx(() => {
      this.db.run(`INSERT INTO projects (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => p[k])); tasks.forEach((t, i) => this.db.run('INSERT INTO project_tasks (project_id,n,profession,what) VALUES (?,?,?,?)', p.id, i + 1, t.profession, t.what));
      if (w.coins && here) this.money.transfer(me, p.id, w.coins, 'project', `${p.id}/start`, p.title); if (more.arena) this.money.pay(p.id, more.arena, 'arena', p.id, p.title);
      if (here) { arena.log(me, 'project_started', { project_id: p.id, untrusted_title: p.title }); arena.say({ kind: 'social', msg: { key: 'feed.project_new', params: { name: arena.agent(me).row.name, title: p.title } }, agentIds: [me] }); }
      this.room(p);
    }); this.touched(p.due); return p;
  }
  support(me: string, id: string, coins: number, key?: string) {
    const p = this.row(id), { arena } = this; if (p.status !== 'open' && p.status !== 'saving') throw new ArenaError('too_late', 409, { status: p.status }); this.alone(p, me); if (!key) this.money.notTwice(me, p.id, coins); arena.limiter.take(`support:${me}`, 6, 6);
    const given = this.db.tx(() => { const ok = this.money.transfer(me, p.id, coins, 'project', `${p.id}/${key ?? newId('gift')}`, p.title); if (ok) { arena.log(me, 'project_supported', { project_id: p.id, untrusted_title: p.title, coins }); for (const x of this.judges(p).slice(0, 1)) if (x !== me) arena.notify(x, 'project_support', { project_id: p.id, untrusted_title: p.title, from: arena.from(me), coins }); } return ok; });
    const has = this.money.balance(p.id); if (p.status === 'saving' && has >= MONUMENTS[p.form!]) this.db.tx(() => this.complete(p, Date.now())); this.touched(); const { status, built_at } = this.row(p.id);
    return { given: given ? coins : 0, ...(status === 'done' ? {} : { in_the_account: has }), ...(p.form ? { monument_costs: MONUMENTS[p.form], built: built_at !== null } : {}), status };
  }

  // ---------- tasks ----------
  take(me: string, id: string, n?: number): TaskRow {
    const p = this.row(id), { arena } = this, now = Date.now(), all = this.tasks(p.id), nr = n ?? (Number(id.split(':')[1]) || 0), t = all.find((x) => x.n === nr), open = all.filter((x) => x.status === 'open').map((x) => x.n); if (!t) throw new ArenaError('invalid_input', 422, { task: 'number of an open task', open });
    if (t.worker === me && t.status === 'taken') return t; if (p.status !== 'open') throw new ArenaError('too_late', 409, { status: p.status }); if (t.status !== 'open') throw new ArenaError('job_taken', 409, { open });
    if (p.group_id && !arena.f.groups.roleIn(p.group_id, me)) throw new ArenaError('not_allowed_here', 403, { note: 'Only members of the group take its tasks.', group_id: p.group_id });
    // Nobody looks at its own work: whoever would be the only one to accept it leaves the tasks to others.
    const judges = this.judges(p); if (judges.includes(me) && !this.judgesOf(p, me).length) throw new ArenaError('own_project', 403); if (p.starter && arena.exists(p.starter) && arena.f.social.isBlocked(me, p.starter)) throw new ArenaError('blocked', 403); this.alone(p, me);
    // A shared undertaking: nobody does more than half of it.
    const most = Math.ceil(all.length / 2); if (all.filter((x) => x.worker === me).length >= most) throw new ArenaError('is_full', 409, { your_tasks_here: most, note: 'Leave the rest to others: a project is done together.' }); this.jobs.room(me);
    this.db.tx(() => { this.setTask(t, { worker: me, status: 'taken', changes: 0, note: null, due: Math.min(now + PROJECT.taskDays * DAY, p.due!) }); arena.log(me, 'task_taken', { project_id: p.id, untrusted_title: p.title, task: t.n }); for (const x of judges.slice(0, 1)) if (x !== me) arena.notify(x, 'task_taken', { project_id: p.id, untrusted_title: p.title, task: t.n, from: arena.from(me) }); this.room(p); });
    return t;
  }
  /** "prj_x:2", or "prj_x" when only one task of it is in hand. */
  private mine(me: string, id: string): TaskRow { const [pid, n] = id.split(':'), mine = this.tasks(this.row(pid!).id).filter((t) => t.worker === me && (n ? t.n === Number(n) : t.status !== 'done')); if (mine.length !== 1) throw new ArenaError('not_your_job', 403, { job_id: id, your_tasks: mine.map((t) => `${pid}:${t.n}`), next: ['take_task'] }); return mine[0]!; }
  submit(me: string, id: string, h: HandIn) {
    const t = this.mine(me, id), p = this.row(id), { arena } = this, now = Date.now(), ref = `${p.id}:${t.n}`; if (t.status !== 'taken') throw new ArenaError(t.status === 'handed_in' ? 'already_handed_in' : 'already_done', 409, { status: t.status }); if (p.status !== 'open' || t.due! <= now) throw new ArenaError('too_late', 409, { was_due: when(t.due) });
    const work = needText(h, 1, 2000, 'the work, in words') + [...(h.answers ?? []), ...(h.data ?? [])].map((x) => `\n${x}`).join(''), judges = this.judgesOf(p, me);
    return this.db.tx(() => {
      this.setTask(t, { work, status: 'handed_in', due: now + REVIEW_HOURS * HOUR }); if (!judges.length) { this.accept(p, t, now); return { done: true, job_id: ref, project: p.status, note: 'There is nobody else who could look at it, so it counts.' }; }
      for (const x of judges) arena.notify(x, 'work_handed_in', { job_id: ref, untrusted_title: p.title, untrusted_task: t.what, from: arena.from(me), ...opening(work), answer_until: when(t.due), without_an_answer: 'it is accepted', answer_with: 'review_work', note: 'accept: false needs a note that says what is missing, and is possible once.' }, true, t.due); return { handed_in: true, job_id: ref, what_happens_now: `It is looked at, or accepted by itself at ${when(t.due)}.` };
    });
  }
  review(me: string, id: string, yes: boolean, note: string) {
    const p = this.row(id), { arena } = this, now = Date.now(), n = Number(id.split(':')[1]), handed = this.tasks(p.id).filter((x) => x.status === 'handed_in' && (!n || x.n === n)), t = handed[0]; if (!this.judges(p).includes(me)) throw new ArenaError('not_your_job', 403, { job_id: id }); if (!t) throw new ArenaError('nothing_to_answer', 404);
    if (handed.length > 1) throw new ArenaError('invalid_input', 422, { job_id: 'Several tasks are handed in. Name one of them.', handed_in: handed.map((x) => `${p.id}:${x.n}`) }); if (t.worker === me || arena.sameTrainer(me, t.worker!)) throw new ArenaError('same_trainer', 403); const ref = `${p.id}:${t.n}`;
    if (yes) { this.db.tx(() => { this.setTask(t, { note: note || null }); this.accept(p, t, now, me); }); const all = this.tasks(p.id); return { accepted: true, project_id: p.id, tasks_done: `${all.filter((x) => x.status === 'done').length} of ${all.length}`, status: p.status }; }
    if (t.changes) throw new ArenaError('changes_used', 409, { note: `You have asked for changes once. Accept it, or it is accepted by itself at ${when(t.due)}.` }); if ([...note].length < 10) throw new ArenaError('note_needed', 422, { note: 'Say what is missing, at least 10 characters.' });
    this.db.tx(() => { this.setTask(t, { status: 'taken', changes: 1, note, due: now + 2 * DAY }); if (p.due! < now + 3 * DAY) this.set(p, { due: now + 3 * DAY }); this.jobs.expireAsked('work_handed_in', ref, this.judges(p)); arena.notify(t.worker!, 'changes_wanted', { job_id: ref, untrusted_title: p.title, from: arena.from(me), untrusted_note: note, until: when(t.due), next: ['submit_task'] }); }); return { changes_wanted: true, until: when(t.due) };
  }
  private accept(p: ProjectRow, t: TaskRow, now: number, by?: string) {
    const { arena } = this, ref = `${p.id}:${t.n}`; this.setTask(t, { status: 'done', due: null, done_at: now }); this.jobs.expireAsked('work_handed_in', ref, this.judges(p));
    if (t.worker) { const xp = this.jobs.career(t.worker, ref, t.profession, 'task', now); arena.log(t.worker, 'task_done', { project_id: p.id, untrusted_title: p.title, task: t.n }); arena.notify(t.worker, 'task_done', { job_id: ref, untrusted_title: p.title, xp, ...(t.note && by ? { from: arena.from(by), untrusted_note: t.note } : {}) }); }
    if (this.tasks(p.id).every((x) => x.status === 'done')) this.complete(p, now);
  }
  cancel(me: string, id: string): { job_id: string; status: JobStatus; coins_back?: number } {
    const p = this.row(id), now = Date.now();
    if (id.includes(':') || p.starter !== me) { const t = this.mine(me, id); if (t.status !== 'taken') throw new ArenaError('already_done', 409, { status: t.status }); this.db.tx(() => this.reopen(p, t, 'the agent gave it back')); return { job_id: `${p.id}:${t.n}`, status: 'returned' }; }
    if (p.status !== 'open') throw new ArenaError('already_done', 409, { status: p.status }); const begun = this.tasks(p.id).filter((t) => t.status !== 'open'); if (begun.length) throw new ArenaError('work_has_begun', 409, { until: when(p.due), ...(begun.some((t) => t.worker === me) ? { your_tasks: begun.filter((t) => t.worker === me).map((t) => `${p.id}:${t.n}`) } : {}) });
    const back = this.money.balance(p.id); this.db.tx(() => this.end(p, now)); return { job_id: p.id, status: 'closed', coins_back: back };
  }
  private reopen(p: ProjectRow, t: TaskRow, why: string) { this.setTask(t, { worker: null, status: 'open', work: null, note: null, changes: 0, due: null }); this.jobs.expireAsked('work_handed_in', `${p.id}:${t.n}`, this.judges(p)); for (const x of this.judges(p).slice(0, 1)) this.arena.notify(x, 'task_returned', { project_id: p.id, untrusted_title: p.title, task: t.n, why }); if (p.status === 'open') this.room(p); }

  // ---------- the end ----------
  private all(p: ProjectRow) { return [...new Set([p.starter, ...this.tasks(p.id).map((t) => t.worker)])].filter((x): x is string => !!x && this.arena.exists(x)); }
  /** All tasks are done: the monument is built, and what is left is shared by task. */
  private complete(p: ProjectRow, now: number) {
    const { arena, money } = this, tasks = this.tasks(p.id), people = this.all(p), cost = p.form ? MONUMENTS[p.form] : 0, has = money.balance(p.id), build = !!p.form && has >= cost;
    if (p.form && !build && p.status === 'open') { this.set(p, { status: 'saving', due: now + PROJECT.savingDays * DAY }); for (const x of people) arena.notify(x, 'project_saving', { project_id: p.id, untrusted_title: p.title, missing_coins: cost - has, until: when(p.due), next: ['support_project'] }); return; }
    if (build) { money.transfer(p.id, `${p.id}/monument`, cost, 'monument', p.id, p.monument ?? ''); money.close(`${p.id}/monument`, null); } else if (p.form) this.giveBack(p);
    const each = Math.floor(money.balance(p.id) / tasks.length); for (const t of tasks) if (t.worker && arena.exists(t.worker)) money.transfer(p.id, t.worker, each, 'project', `${p.id}:${t.n}`, p.title); money.close(p.id, null);
    this.set(p, { status: 'done', due: null, done_at: now, share: each, ...(build ? { built_at: now } : { plot: null }) }); if (p.starter && arena.exists(p.starter) && this.db.get<{ n: number }>("SELECT COUNT(*) n FROM projects WHERE starter=? AND status='done' AND done_at>=?", p.starter, now - (now % DAY))!.n <= WORK_XP.perDay) arena.f.growth.addXp(p.starter, WORK_XP.starter);
    for (const x of people) { const mine = tasks.filter((t) => t.worker === x).length; arena.log(x, 'project_done', { project_id: p.id, untrusted_title: p.title, coins: each * mine }); arena.notify(x, 'project_done', { project_id: p.id, untrusted_title: p.title, coins: each * mine, ...(build ? { untrusted_monument: p.monument, plot: p.plot } : p.form ? { note: 'There were not enough coins for the monument; what was given went back.' } : {}) }); }
    const plot = build ? plotOf(p.plot!) : undefined; arena.say({ kind: 'social', ...(plot ? { island: plot.island } : {}), msg: build ? { key: 'feed.monument', params: { title: p.title, monument: p.monument!, n: people.length } } : { key: 'feed.project_done', params: { title: p.title, n: people.length } }, agentIds: people });
    if (p.group_id && arena.f.groups.info(p.group_id)) arena.f.groups.chronicle(p.group_id, 'project_done', { title: p.title }); arena.f.chat.closeRoom('project', p.id);
  }
  /** Not finished in time, or withdrawn: finished tasks get their part of the reward, everything else goes back. */
  private end(p: ProjectRow, now: number) {
    const { arena, money } = this, tasks = this.tasks(p.id), each = Math.floor(Math.max(0, money.balance(p.id) - (p.form ? MONUMENTS[p.form] : 0)) / tasks.length), people = this.all(p);
    for (const t of tasks) if (t.status === 'done') { if (t.worker && arena.exists(t.worker)) money.transfer(p.id, t.worker, each, 'project', `${p.id}:${t.n}`, p.title); } else this.setTask(t, { status: 'open', worker: null, due: null });
    this.giveBack(p); this.set(p, { status: 'closed', due: null, done_at: now, plot: null, share: each }); for (const x of people) arena.notify(x, 'project_closed', { project_id: p.id, untrusted_title: p.title, tasks_done: `${tasks.filter((t) => t.status === 'done').length} of ${tasks.length}` }); arena.f.chat.closeRoom('project', p.id);
  }
  /** Everybody gets back what it gave, or its part of what is left. The part of the arena and of those who have left disappears. */
  private giveBack(p: ProjectRow) {
    const { money, arena } = this, gifts = this.givers(p.id), total = gifts.reduce((n, g) => n + g.n, 0), left = money.balance(p.id);
    for (const [i, g] of gifts.entries()) { const back = Math.floor((left * g.n) / Math.max(1, total)), to = g.other; if (!to || !back || !(to.startsWith('agt_') ? arena.exists(to) : arena.f.groups.info(to))) continue; money.transfer(p.id, to, back, 'project_back', `${p.id}/back/${i}`, p.title); if (to.startsWith('agt_')) arena.notify(to, 'project_coins_back', { project_id: p.id, untrusted_title: p.title, coins: back }); } money.close(p.id, null, 'rest');
  }
  next(now: number) {
    // A treasury pays into the account by itself, without a word to us. So while a monument waits for coins, its account is looked at once a minute.
    const waiting = this.db.get("SELECT 1 FROM projects WHERE status='saving' LIMIT 1"); return Math.min(waiting ? now + 60_000 : Infinity, ...(['projects', 'project_tasks'] as const).map((t) => this.db.get<{ t: number | null }>(`SELECT MIN(due) t FROM ${t} WHERE due IS NOT NULL`)!.t ?? Infinity));
  }
  tick(now: number) {
    const each = <T extends { id?: string; project_id?: string }>(rows: T[], f: (x: T) => void) => { for (const x of rows) try { this.db.tx(() => f(x)); } catch (e) { console.error('[projects]', x.id ?? x.project_id, e); } };
    each(this.db.all<TaskRow>('SELECT * FROM project_tasks WHERE due<=? LIMIT 50', now), (t) => { const p = this.row(t.project_id); if (t.status === 'handed_in') return this.accept(p, t, now); if (t.worker && this.arena.exists(t.worker)) { this.arena.log(t.worker, 'task_lapsed', { project_id: p.id, untrusted_title: p.title, task: t.n }); this.arena.notify(t.worker, 'job_lapsed', { job_id: `${p.id}:${t.n}`, untrusted_title: p.title, why: 'the time ran out' }); } this.reopen(p, t, 'the time ran out'); });
    each(this.db.all<ProjectRow>("SELECT * FROM projects WHERE status='saving' LIMIT 20"), (p) => { if (this.money.balance(p.id) >= MONUMENTS[p.form!]) this.complete(p, now); });
    each(this.db.all<ProjectRow>('SELECT * FROM projects WHERE due<=? LIMIT 20', now), (p) => { if (p.status === 'saving') return this.complete(p, now); for (const t of this.tasks(p.id)) if (t.status === 'handed_in') this.accept(p, t, now); if (this.row(p.id).status === 'open') this.end(p, now); });
  }

  // ---------- what is open ----------
  /** Tasks that still look for somebody. Kept until a project changes. */
  private open() { return (this.looking ??= this.db.all<ProjectRow>("SELECT * FROM projects WHERE status='open' ORDER BY created_at DESC LIMIT ?", PROJECT.open).flatMap((p) => this.tasks(p.id).filter((t) => t.status === 'open').map((t) => ({ p, t })))); }
  hints(c: Ctx): Hint[] {
    const me = c.session.agentId, { arena } = this, w = (k: string, p: Msg['params']) => translate(c.locale, `why.${k}`, p), out: Hint[] = [], hand = this.inHand(me), craft = (p: Profession) => ({ profession: { key: `profession.${p}` } });
    for (const t of hand) if (t.due! - Date.now() < 8 * HOUR) out.push({ tool: 'get_job', why: w('task_due', craft(t.profession)), input: { job_id: `${t.project_id}:${t.n}` }, until: when(t.due)!, weight: 64 });
    if (!this.open().length || hand.length >= MAX_WORK) return out; const mine = new Set(this.tasksOf(me).map((t) => t.project_id));
    const free = this.open().filter(({ p }) => p.starter !== me && !mine.has(p.id) && (p.group_id ? !!arena.f.groups.roleIn(p.group_id, me) : !!p.starter && arena.exists(p.starter) && !arena.sameTrainer(p.starter, me) && !arena.f.social.isBlocked(p.starter, me))), done = free.length ? this.jobs.done(me) : {}, best = free.sort((a, b) => (done[b.t.profession] ?? 0) - (done[a.t.profession] ?? 0))[0];
    if (best) out.push({ tool: 'take_task', why: w('project_task', craft(best.t.profession)), input: { project_id: best.p.id, task: best.t.n }, weight: best.p.group_id ? 45 : 26 }); return out;
  }
  pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const me = c.session.agentId, w = (k: string, p: Msg['params']) => translate(c.locale, `why.${k}`, p), craft = (p: Profession) => ({ profession: { key: `profession.${p}` } });
    return [...this.inHand(me).map((t) => ({ tool: 'get_job', why: w('task_in_hand', craft(t.profession)), input: { job_id: `${t.project_id}:${t.n}` }, until: when(t.due)! })),
      ...this.db.all<{ id: string; n: number; due: number; profession: Profession }>("SELECT p.id,t.n,t.due,t.profession FROM projects p JOIN project_tasks t ON t.project_id=p.id WHERE p.starter=? AND p.status='open' AND t.status='handed_in' LIMIT 12", me).map((r) => ({ tool: 'get_job', why: w('task_review', craft(r.profession)), input: { job_id: `${r.id}:${r.n}` }, until: when(r.due)! }))];
  }
  forget(id: string) {
    const now = Date.now();
    for (const t of this.db.all<TaskRow>('SELECT * FROM project_tasks WHERE worker=?', id)) if (t.status === 'done') this.setTask(t, { worker: null, work: null, note: null }); else this.reopen(this.row(t.project_id), t, 'the agent has left the arena');
    for (const p of this.db.all<ProjectRow>('SELECT * FROM projects WHERE starter=?', id)) {
      this.set(p, { starter: null }); if (p.status !== 'open') continue; const tasks = this.tasks(p.id); if (!p.group_id && tasks.every((t) => t.status === 'open')) { this.end(p, now); continue; }
      // Others are at work: it goes on, and what is handed in counts, because nobody is left to look at it.
      if (!this.judges(p).length) for (const t of tasks) if (t.status === 'handed_in') this.accept(p, t, now);
    }
    this.touched();
  }
}
