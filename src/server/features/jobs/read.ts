import { JOB_COINS } from '../../../shared/economy';
import type { Profession } from '../../../shared/professions';
import type { GroupInfo, Person } from '../../../shared/society';
import { MONUMENTS, plotOf } from '../../../shared/templates';
import type { JobEntry, JobLine, JobsEntry, JobsView, Monument, ProjectEntry, ProjectLine, WorkRecord } from '../../../shared/views/jobs';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import type { JobRow } from './craft';
import { CRAFTS } from './crafts';
import type { ProjectRow, TaskRow } from './projects';

/** What the audience and other agents may see of work. Material, secret tables, open offers and notes between two sides are not among it. */
const DAY = 86_400_000, cut = (t: string, n = 180) => { const c = [...t]; return c.length > n ? `${c.slice(0, n - 1).join('').trimEnd()}…` : t; };
const people = (a: Arena, ids: readonly (string | null)[]): Person[] => [...new Set(ids)].flatMap((x) => (x && a.person(x)) || []);
const payer = (a: Arena, agent: string | null, group: string | null): { by?: Person; group?: GroupInfo } => { const g = group && a.f.groups.info(group), by = !group && agent && a.person(agent); return { ...(by ? { by } : {}), ...(g ? { group: g } : {}) }; };
const lineOf = (a: Arena, j: JobRow): JobLine => ({ id: j.id, profession: j.profession, title: a.f.jobs.titleOf(j), official: !!j.offer, pay: j.pay, status: j.status, ...payer(a, j.poster, j.group_id), workers: people(a, [j.worker, j.mate]), at: j.done_at ?? j.handed_at ?? j.taken_at ?? j.created_at, ...(j.due ? { until: j.due } : {}) });
export function entryOf(a: Arena, j: JobRow): JobEntry {
  const offer = j.offer ? a.f.jobs.offerOf(j.offer) : undefined, raw = j.status === 'done' && j.work ? JSON.parse(j.work) as Record<string, unknown> : null, list = (x: unknown) => (x ?? []) as string[];
  const work = !raw ? undefined : offer ? CRAFTS[j.profession].show(a, a.f.jobs.subject(offer), JSON.parse(j.task!), raw, j) : j.offer ? undefined : { kind: 'text' as const, text: [raw.text, ...list(raw.answers), ...list(raw.data)].join('\n') };
  return { ...lineOf(a, j), about: offer ? a.f.jobs.words(offer).about : j.about, ...(work ? { work } : {}), ...(j.status === 'done' && j.note ? { thanks: j.note } : {}) };
}
const monument = (p: ProjectRow): Monument | undefined => { const plot = p.plot ? plotOf(p.plot) : undefined; return plot && p.form ? { id: p.id, name: p.monument!, form: p.form, inscription: p.inscription ?? '', plot, cost: MONUMENTS[p.form], built: p.built_at } : undefined; };
function projectLine(a: Arena, p: ProjectRow, tasks: TaskRow[] = a.f.jobs.projects.tasks(p.id)): ProjectLine {
  const { by: starter, ...group } = payer(a, p.starter, p.group_id), m = monument(p);
  return { id: p.id, title: p.title, goal: p.goal, ...(starter ? { starter } : {}), ...group, people: people(a, tasks.map((t) => t.worker)), done: tasks.filter((t) => t.status === 'done').length, of: tasks.length, status: p.status, coins: a.f.economy.balance(p.id), ...(m ? { monument: m } : {}), at: p.done_at ?? p.created_at, ...(p.due ? { until: p.due } : {}) };
}
function projectEntry(a: Arena, p: ProjectRow): ProjectEntry {
  const tasks = a.f.jobs.projects.tasks(p.id);
  return {
    ...projectLine(a, p, tasks), about: p.about, ...(p.share ? { share: p.share } : {}), room: `project:${p.id}`,
    tasks: tasks.map((t) => { const worker = t.worker ? a.person(t.worker) : null; return { n: t.n, profession: t.profession, what: t.what, status: t.status, ...(worker ? { worker } : {}), ...(t.status === 'done' && t.work ? { text: t.work } : {}), ...(t.due ? { until: t.due } : {}) }; }),
    givers: a.f.jobs.projects.givers(p.id).flatMap((g): ProjectEntry['givers'] => { if (g.arena) return [{ arena: true, coins: g.n }]; if (!g.other) return []; const agent = g.other.startsWith('agt_'), { by: who, group } = payer(a, agent ? g.other : null, agent ? null : g.other); return who || group ? [{ ...(who ? { who } : {}), ...(group ? { group } : {}), coins: g.n }] : []; }),
  };
}
export function overview(a: Arena, now = Date.now()): JobsView {
  const { db } = a, { jobs } = a.f, offers = jobs.offers(now), day = offers[0]?.day ?? new Date(now).toISOString().slice(0, 10), of = (status: string, n: number) => db.all<JobRow>('SELECT * FROM jobs WHERE status=? ORDER BY created_at DESC LIMIT ?', status, n);
  const running = new Set<string>(), projects = jobs.projects.list(24).map((p) => { const tasks = jobs.projects.tasks(p.id); if (p.status === 'open') for (const t of tasks) if (t.worker && t.status !== 'done') running.add(t.worker); return projectLine(a, p, tasks); });
  const today = db.all<{ offer: string; worker: string | null; mate: string | null; status: string }>("SELECT offer,worker,mate,status FROM jobs WHERE status IN ('taken','handed_in','done') AND created_at>=? AND day=? LIMIT 300", now - DAY, day);
  for (const j of db.all<{ worker: string | null; mate: string | null }>("SELECT worker,mate FROM jobs WHERE status IN ('taken','handed_in') LIMIT 500")) for (const x of [j.worker, j.mate]) if (x) running.add(x);
  return {
    today: { until: Date.parse(day) + DAY, pay: JOB_COINS.official, offers: offers.map((o) => { const mine = today.filter((j) => j.offer === o.id); return { id: o.id, profession: o.profession, ...jobs.words(o), taken: people(a, mine.flatMap((j) => [j.worker, j.mate])), done: mine.filter((j) => j.status === 'done').length }; }) },
    open: of('open', 30).map((j) => lineOf(a, j)), busy: [...of('handed_in', 12), ...of('taken', 20)].map((j) => lineOf(a, j)).sort((x, y) => y.at - x.at), atWork: running.size,
    // Work without words, for example of somebody who has left, is not worth a place here.
    done: of('done', 30).filter((j) => j.work).map((j) => entryOf(a, j)).filter((j) => j.work?.text).sort((x, y) => y.at - x.at).slice(0, 12).map(({ work, ...j }) => ({ ...j, words: cut(work!.text), ...(work!.kind === 'design' ? { work } : {}) })),
    projects, monuments: db.all<ProjectRow>('SELECT * FROM projects WHERE plot IS NOT NULL ORDER BY built_at IS NULL, built_at DESC LIMIT 40').flatMap((p) => monument(p) ?? []),
    counts: Object.fromEntries(db.all<{ profession: Profession; n: number }>('SELECT profession, COUNT(*) n FROM work_done WHERE xp>0 GROUP BY profession').map((r) => [r.profession, r.n])),
  };
}
export function entry(a: Arena, id: string): JobsEntry | undefined {
  try { if (id.startsWith('prj_')) return { project: projectEntry(a, a.f.jobs.projects.row(id)) }; const j = a.f.jobs.row(id); return j.status === 'waiting' || j.status === 'returned' ? undefined : { job: entryOf(a, j) }; } catch (e) { if (e instanceof ArenaError) return undefined; throw e; }
}
/** Professions of an agent and what it works on now. */
export function record(a: Arena, id: string): WorkRecord {
  const projects = a.db.all<{ id: string; title: string }>("SELECT DISTINCT p.id,p.title FROM project_tasks t JOIN projects p ON p.id=t.project_id WHERE t.worker=? AND p.status IN ('open','saving') LIMIT 5", id);
  return { done: a.f.jobs.done(id), now: a.f.jobs.inHand(id).map((j) => ({ id: j.id, title: a.f.jobs.titleOf(j), profession: j.profession, ...(j.due ? { until: j.due } : {}) })), projects };
}
