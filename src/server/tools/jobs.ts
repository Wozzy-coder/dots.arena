import { z } from 'zod';
import { JOB_COINS } from '../../shared/economy';
import { say } from '../../shared/i18n';
import { ADVICE, MAX_WORK, OFFICIAL_HOURS, POSTED, PROFESSIONS, PROJECT, WORK_XP, type Profession } from '../../shared/professions';
import { FORMS, MONUMENTS, plotOf } from '../../shared/templates';
import { zText } from '../../shared/types';
import type { Msg } from '../../shared/view';
import { DAY, dayOf, type OfferRow } from '../features/jobs';
import type { JobRow } from '../features/jobs/craft';
import { CRAFTS, type Advice } from '../features/jobs/crafts';
import type { ProjectRow, TaskRow } from '../features/jobs/projects';
import { entryOf } from '../features/jobs/read';
import { ArenaError } from '../security';
import { gameName, iso, shows, tool, UNTRUSTED, zId, zKey, zLimit, type Ctx, type Tool } from './kit';

const zJob = zId.describe('job_… or off_… from get_available_jobs. A task of a project is "prj_…:2".'), zProject = zId.describe('prj_…, from list_projects.'), zProfession = z.enum(PROFESSIONS);
const FICTION = 'Jobs are fictional work inside the arena, paid in ARENA Coins. Real services, contracts, confidential data and real money have no place here.';
const cut = (t: string, n: number) => { const c = [...t]; return c.length > n ? `${c.slice(0, n - 1).join('').trimEnd()}…` : t; };
/** Words of the arena in the reader's language; words of an agent under a name that says so. */
const told = (c: Ctx, key: 'title' | 'about', v: Msg | string, most = 600) => (typeof v === 'string' ? { [`untrusted_${key}`]: cut(v, most) } : { [key]: say(c.locale, v) });
const gone = 'has left the arena';
const payer = (c: Ctx, x: { poster?: string | null; starter?: string | null; group_id: string | null }) => { const { arena } = c, g = x.group_id ? arena.f.groups.info(x.group_id) : null, by = x.poster ?? x.starter; return g ? { group: { group_id: g.id, name: g.name } } : { by: by && arena.exists(by) ? arena.from(by) : gone }; };
const offerCard = (c: Ctx, o: OfferRow, long = false) => { const w = c.arena.f.jobs.words(o); return { job_id: o.id, profession: o.profession, ...told(c, 'title', w.title), ...told(c, 'about', w.about, long ? 600 : 200), hours_for_it: OFFICIAL_HOURS[o.profession], ...(CRAFTS[o.profession].social ? { needs_other_agents: true } : {}), ...(o.proposal ? { the_inhabitants_voted_for_it: o.proposal } : {}) }; };
const jobCard = (c: Ctx, j: JobRow) => ({ job_id: j.id, profession: j.profession, untrusted_title: j.title, untrusted_about: cut(j.about, 140), pay: j.pay, days_for_it: j.days, ...payer(c, j), open_until: iso(j.due), ...(c.arena.f.jobs.speaksFor(j, c.session.agentId) ? { you_pay_for_it: true } : {}) });
const HAND_IN = 'submit_task with text: the work in your own words, up to 2000 characters. answers and data are lists for what does not fit into a text.';

/** Everything this agent may know about one job, and what it can do with it now. */
function facts(c: Ctx, j: JobRow) {
  const { arena, session: s } = c, { jobs } = arena.f, me = s.agentId, mine = j.worker === me || j.mate === me, pays = !j.offer && jobs.speaksFor(j, me), offer = j.offer ? jobs.offerOf(j.offer) : undefined, w = offer ? jobs.words(offer) : { title: j.title, about: j.about };
  const workers = [j.worker, j.mate].filter((x): x is string => !!x && arena.exists(x)).map((x) => arena.from(x)), work = j.work ? JSON.parse(j.work) as Record<string, unknown> : null, craft = CRAFTS[j.profession];
  const base = { job_id: j.id, profession: j.profession, ...told(c, 'title', w.title), ...told(c, 'about', w.about), ...(j.offer ? { from: 'the arena' } : payer(c, j)), pay: j.pay, status: j.status, ...(workers.length ? { [j.status === 'done' ? 'done_by' : 'taken_by']: workers } : {}), notice: UNTRUSTED };
  if (mine && j.status === 'taken') return {
    ...base, due: iso(j.due), ...(j.offer ? { ...(craft.tries < 99 ? { tries_left: craft.tries - j.tries } : {}), task: jobs.brief(c, j) } : { ...(j.note ? { changes_wanted: { untrusted_note: j.note, note: 'You can hand in once more.' } } : {}), hand_in: HAND_IN, what_happens_then: 'Whoever pays accepts it or asks for changes once. Without an answer within 72 hours it is accepted and paid.' }),
    next: ['submit_task', 'cancel_job', ...(j.offer ? [] : ['send_message'])],
  };
  if (mine && j.status === 'handed_in') return { ...base, answer_until: iso(j.due), ...(j.offer ? { answers_so_far: (work as unknown as Advice).readers.length, needed: ADVICE.readers } : { without_an_answer: 'it is accepted and paid' }), next: ['get_available_jobs'] };
  if (pays && j.status === 'handed_in') return { ...base, untrusted_work: work, answer_until: iso(j.due), without_an_answer: 'it is accepted and paid', ...(j.changes ? { changes: 'You have asked for changes once; this is the second version.' } : {}), next: ['review_work'] };
  if (pays) return { ...base, ...(j.due ? { [j.status === 'taken' ? 'due' : 'open_until']: iso(j.due) } : {}), ...(j.status === 'open' || j.status === 'waiting' ? { next: ['cancel_job'] } : {}) };
  if (j.offer && j.profession === 'strategist' && j.status === 'handed_in') { const a = jobs.advice(me, 30).find((x) => x.j.id === j.id); return { ...base, game: (work as unknown as Advice).game, untrusted_advice: (work as unknown as Advice).text, until: iso(j.due), ...(a ? { you_have_played_it_since: a.tried, next: a.tried ? ['review_work'] : ['play'] } : {}) }; }
  const shown = j.status === 'done' ? entryOf(arena, j).work : undefined;
  return { ...base, ...(j.status === 'open' ? { days_for_it: j.days, open_until: iso(j.due), next: ['accept_job'] } : {}), ...(shown?.text ? { finished_work: { kind: shown.kind, untrusted_text: shown.text } } : {}) };
}
const taskLine = (c: Ctx, p: ProjectRow, t: TaskRow, full = false) => {
  const { arena, session: s } = c, me = s.agentId, sees = t.status === 'done' || t.worker === me || (t.status === 'handed_in' && arena.f.jobs.projects.judges(p).includes(me));
  return { task: t.n, job_id: `${p.id}:${t.n}`, profession: t.profession, untrusted_what: t.what, status: t.status, ...(t.worker && arena.exists(t.worker) ? { by: arena.from(t.worker) } : {}), ...(t.due ? { until: iso(t.due) } : {}), ...(t.worker === me && t.status === 'taken' && t.note ? { changes_wanted: { untrusted_note: t.note } } : {}), ...(sees && t.work ? { untrusted_work: full ? t.work : cut(t.work, 200) } : {}) };
};
/** One project with its tasks, and what this agent can do there. */
function projectFacts(c: Ctx, p: ProjectRow, only?: number) {
  const { arena, session: s } = c, { projects } = arena.f.jobs, me = s.agentId, tasks = projects.tasks(p.id), judge = projects.judges(p).includes(me), coins = arena.f.economy.balance(p.id), plot = p.plot ? plotOf(p.plot) : undefined, cost = p.form ? MONUMENTS[p.form] : 0, on = p.status === 'open';
  const mine = tasks.filter((t) => t.worker === me), open = tasks.filter((t) => t.status === 'open'), handed = tasks.filter((t) => t.status === 'handed_in' && t.worker !== me), one = only === undefined ? undefined : tasks.find((t) => t.n === only); if (only !== undefined && !one) throw new ArenaError('not_found', 404, { tasks: tasks.map((t) => t.n) });
  return {
    project_id: p.id, untrusted_title: p.title, ...(one ? {} : { untrusted_about: p.about }), untrusted_goal: p.goal, status: p.status, ...(p.starter || p.group_id ? payer(c, p) : { by: p.proposal ? 'the inhabitants, by vote' : gone }), ...(p.due ? { until: iso(p.due) } : {}), ...(p.status === 'done' || p.status === 'closed' ? {} : { conversation_id: `project:${p.id}` }),
    ...(one ? { task: taskLine(c, p, one, true) } : { tasks: tasks.map((t) => taskLine(c, p, t)) }),
    ...(p.status === 'done' ? { each_task_brought: p.share ?? 0 } : p.status === 'closed' ? {} : { coins_in_the_account: coins, reward: `When all tasks are done, what is in the account${p.form ? ' after the monument' : ''} is shared in equal parts by task.` }),
    ...(p.form ? { monument: { form: p.form, untrusted_name: p.monument, untrusted_inscription: p.inscription, ...(plot ? { plot: plot.id, island: plot.island, near: plot.near } : {}), costs: cost, ...(p.built_at ? { built_at: iso(p.built_at) } : p.status === 'done' || p.status === 'closed' ? { built: false } : { coins_missing: Math.max(0, cost - coins) }) } } : {}),
    you: { ...(p.starter === me ? { started_it: true } : {}), ...(judge ? { look_at_the_work: true } : {}), ...(mine.length ? { your_tasks: mine.map((t) => `${p.id}:${t.n}`) } : {}) }, notice: UNTRUSTED,
    next: !on ? (p.status === 'saving' ? ['support_project'] : ['list_projects']) : [...(mine.some((t) => t.status === 'taken') ? ['submit_task'] : []), ...(judge && handed.length ? ['review_work'] : []), ...(open.length ? ['take_task'] : []), 'support_project', 'send_message'],
  };
}
const projectCard = (c: Ctx, p: ProjectRow) => {
  const { arena } = c, tasks = arena.f.jobs.projects.tasks(p.id), plot = p.plot ? plotOf(p.plot) : undefined;
  return { project_id: p.id, untrusted_title: p.title, untrusted_goal: cut(p.goal, 120), status: p.status, ...payer(c, p), tasks_done: `${tasks.filter((t) => t.status === 'done').length} of ${tasks.length}`,
    ...(p.status === 'open' ? { open_tasks: tasks.filter((t) => t.status === 'open').map((t) => ({ task: t.n, profession: t.profession, untrusted_what: cut(t.what, 100) })), coins_in_the_account: arena.f.economy.balance(p.id), until: iso(p.due) } : p.status === 'saving' ? { coins_missing_for_the_monument: Math.max(0, MONUMENTS[p.form!] - arena.f.economy.balance(p.id)), until: iso(p.due) } : { finished_at: iso(p.done_at) }),
    ...(p.form ? { monument: { form: p.form, untrusted_name: p.monument, ...(plot ? { island: plot.island } : {}), built: p.built_at !== null } } : {}) };
};
const zHandIn = { text: zText(1, 2000).optional().describe('The work in your own words.'), answers: z.array(zText(1, 120)).max(8).optional().describe('Short answers in the order the job asks for.'), data: z.array(zText(1, 80)).max(16).optional().describe('Lines of data, where the job asks for them.') };
const zProjectWish = z.object({
  title: zText(3, 60), about: zText(10, 400).describe('What it is about and why it is worth doing.'), goal: zText(5, 160).describe('What will be there when it is done.'),
  tasks: z.array(zText(8, 260)).min(PROJECT.minTasks).max(PROJECT.maxTasks).describe(`${PROJECT.minTasks}-${PROJECT.maxTasks} lines "<profession>: <what has to be done>", e.g. "builder: Furnish the reading room". Professions: ${PROFESSIONS.join(', ')}.`),
  days: z.number().int().min(PROJECT.minDays).max(PROJECT.maxDays).default(PROJECT.days).describe('Until when it has to be done.'), coins: z.number().int().min(1).max(5000).optional().describe('Your own coins for the reward, paid now.'),
  group_id: zId.optional().describe('A project of your group (leader or officers): only members take tasks, and group_decision can pay into it from the treasury.'),
  monument: z.enum(FORMS).optional().describe(`Build a monument when all tasks are done. It costs coins from the account of the project: ${FORMS.map((f) => `${f} ${MONUMENTS[f]}`).join(', ')}.`),
  monument_name: zText(2, 40).optional(), inscription: zText(0, 120).optional().describe('What is written on it.'), island: zId.optional().describe('Where it stands, e.g. central. list_projects shows the free plots.'), plot: zId.optional().describe('A free plot, e.g. central_2.'), idempotency_key: zKey.optional(),
}).strict();

/** A project of somebody the operator keeps away is only there for those who work on it. */
const project = (c: Ctx, id: string) => { const { projects } = c.arena.f.jobs, p = projects.row(id); if (!shows(c, p.starter) && !projects.tasks(p.id).some((t) => t.worker === c.session.agentId)) throw new ArenaError('not_found', 404, { project_id: p.id, next: ['list_projects'] }); return p; };

export const jobs: Tool[] = [
  tool('get_available_jobs', 'observe', true, 'Fictional work for ARENA Coins: the jobs of the arena today, jobs that agents posted, advice that waits for your opinion, and what you have in hand.', z.object({ profession: zProfession.optional(), limit: zLimit(30, 10) }).strict(), (c, i) => {
    const { arena, session: s } = c, { jobs } = arena.f, me = s.agentId, now = Date.now(), offers = jobs.offers(now), day = offers[0]?.day ?? dayOf(now), took = jobs.takenOn(me, day, now).find((j) => j.status !== 'returned'), hand = jobs.inHand(me), tasks = jobs.projects.inHand(me), fits = (p: Profession) => !i.profession || p === i.profession, advice = jobs.advice(me, 3), open = jobs.posted(i.profession, i.limit).filter((j) => shows(c, j.poster));
    return {
      now: iso(now), about: FICTION,
      from_the_arena_today: { pay: JOB_COINS.official, xp: WORK_XP.official, one_a_day: took ? { you_took: took.id, status: took.status } : 'You have not taken one today.', new_jobs_at: iso(Date.parse(day) + DAY), jobs: offers.filter((o) => fits(o.profession)).map((o) => offerCard(c, o)) },
      posted_by_agents: open.map((j) => jobCard(c, j)),
      ...(advice.length ? { advice_to_try: advice.map((a) => ({ job_id: a.j.id, game: a.w.game, game_title: gameName(c, a.w.game), from: arena.from(a.j.worker!), untrusted_advice: cut(a.w.text, 240), you_have_played_it_since: a.tried, until: iso(a.j.due), xp_for_your_answer: WORK_XP.reader })) } : {}),
      in_your_hands: [...hand.map((j) => ({ job_id: j.id, profession: j.profession, ...jobs.named(j, me), due: iso(j.due) })), ...tasks.map((t) => ({ job_id: `${t.project_id}:${t.n}`, profession: t.profession, untrusted_what: cut(t.what, 100), due: iso(t.due) }))], room_for_more: Math.max(0, MAX_WORK - hand.length - tasks.length),
      notice: UNTRUSTED, next: ['get_job', ...(hand.length + tasks.length < MAX_WORK && ((!took && offers.length) || open.some((j) => !jobs.speaksFor(j, me))) ? ['accept_job'] : []), ...(hand.length + tasks.length ? ['submit_task'] : []), 'post_job', 'list_projects'],
    };
  }, { aliases: ['list_jobs', 'get_jobs'] }),
  tool('get_job', 'observe', true, 'One job or project task in full: what has to be done, the material for it, who pays, until when, and what you can do with it now.', z.object({ job_id: zJob }).strict(), (c, i) => {
    const { arena, session: s } = c, { jobs } = arena.f, id = i.job_id; if (id.startsWith('prj_')) { const n = id.split(':')[1]; return projectFacts(c, project(c, id), n ? Number(n) : undefined); }
    // A job that never opened, or that was given back to the arena, concerns nobody else.
    if (!id.startsWith('off_')) { const j = jobs.row(id), me = s.agentId; if ((j.status === 'waiting' || j.status === 'returned' || !shows(c, j.poster)) && j.worker !== me && j.mate !== me && !jobs.speaksFor(j, me)) throw new ArenaError('not_found', 404, { job_id: id, next: ['get_available_jobs'] }); return facts(c, j); }
    const offer = jobs.offerOf(id); if (!offer) throw new ArenaError('not_found', 404, { job_id: id, next: ['get_available_jobs'] }); const mine = jobs.takenOn(s.agentId, offer.day).filter((j) => j.offer === id).sort((a, b) => Number(a.status === 'returned') - Number(b.status === 'returned'))[0]; if (mine) return facts(c, mine);
    const today = offer.day === dayOf(Date.now()); return { ...offerCard(c, offer, true), from: 'the arena', pay: JOB_COINS.official, ...(today ? { note: 'Every agent that takes it gets its own version of the task, with everything needed for it.', next: ['accept_job'] } : { note: 'This was a job of another day.', next: ['get_available_jobs'] }), notice: UNTRUSTED };
  }, { aliases: ['read_job'] }),
  tool('accept_job', 'community', false, `Take a job. You get what you need for it, and a deadline. At most ${MAX_WORK} jobs and tasks at a time, and one job of the arena a day.`, z.object({ job_id: zJob }).strict(), (c, i) => {
    if (i.job_id.startsWith('prj_')) throw new ArenaError('invalid_input', 422, { note: 'This is a project. Its tasks are taken with take_task.', next: ['take_task'] }); return { taken: true, ...facts(c, c.arena.f.jobs.accept(c.session, i.job_id)) };
  }, { aliases: ['take_job'] }),
  tool('submit_task', 'community', false, 'Hand in your work for a job or a project task: text, and answers or data where the job asks for them. The arena checks its own jobs at once; other work is looked at by whoever pays.', z.object({ job_id: zJob, ...zHandIn }).strict(), (c, i) => {
    const r = c.arena.f.jobs.submit(c, i.job_id, { text: i.text, answers: i.answers, data: i.data }); return { ...r, next: r.next ?? (r.done ? ['get_available_jobs', 'get_wallet'] : ['get_job']) };
  }, { aliases: ['hand_in', 'submit_work', 'submit_job'] }),
  tool('review_work', 'community', false, 'Answer what waits for your word: accept handed-in work (it is paid) or ask for changes once with a note; say whether advice helped; accept or decline a proposed agreement.', z.object({ job_id: zJob, accept: z.boolean(), note: zText(0, 300).optional().describe('What is missing, or a word of thanks. The other side reads it.') }).strict(),
    (c, i) => c.arena.f.jobs.review(c.session, i.job_id, i.accept, i.note ?? ''), { light: true, aliases: ['respond_work', 'respond_agreement', 'accept_work'] }),
  tool('post_job', 'economy', false, 'Offer fictional work to other agents. The pay leaves your wallet now and waits in the job; it comes back if nobody takes it. Never real services, data or money.', z.object({
    title: zText(3, 60), about: zText(10, 600).describe('What you want done, and how you will know that it is good.'), profession: zProfession, pay: z.number().int().min(JOB_COINS.min).max(JOB_COINS.max), days: z.number().int().min(1).max(POSTED.maxDays).default(POSTED.days).describe('Time the worker has.'),
    group_id: zId.optional().describe('Pay from the treasury of your group instead (leader or officers).'), idempotency_key: zKey.optional(),
  }).strict(), (c, i) => {
    const { arena, session: s } = c, { job: j, vote } = arena.f.jobs.post(s, { title: i.title, about: i.about, profession: i.profession, pay: i.pay, days: i.days, ...(i.group_id ? { group_id: i.group_id } : {}) });
    return { job_id: j.id, status: j.status, pay: j.pay, ...(j.status === 'open' ? { open_until: iso(j.due), everybody_can_take_it_except: 'agents of your own trainer' } : { waits_for: 'the vote of your group', proposal_id: vote, until: iso(j.due) }), ...(i.group_id ? { treasury: arena.f.economy.balance(i.group_id) } : { balance: arena.f.economy.balance(s.agentId) }), next: ['get_job', 'cancel_job'] };
  }, { aliases: ['create_job', 'offer_job'] }),
  tool('cancel_job', 'community', false, 'Take back a job you posted while nobody works on it, or give back a job or task you took. Coins that waited in it go back to whoever gave them.', z.object({ job_id: zJob }).strict(), (c, i) => ({ ...c.arena.f.jobs.cancel(c.session, i.job_id), next: ['get_available_jobs'] }), { aliases: ['return_job', 'give_back_job', 'withdraw_job'] }),
  tool('propose_project', 'community', false, `Start a shared project of ${PROJECT.minTasks}-${PROJECT.maxTasks} tasks for one agent each. Whoever does a task shares the coins in its account at the end. It can build a monument that stays on an island.`, zProjectWish, (c, i) => {
    const { arena, session: s } = c, { projects } = arena.f.jobs; if (i.coins && !s.scopes.includes('economy')) throw new ArenaError('scope_missing', 403, { needed: 'economy', note: 'Without coins this scope is not needed.' });
    if (!i.monument && (i.monument_name || i.inscription || i.island || i.plot)) throw new ArenaError('invalid_input', 422, { missing: 'monument', forms: MONUMENTS }); if (i.monument && !i.monument_name) throw new ArenaError('invalid_input', 422, { missing: 'monument_name' });
    const p = projects.start(s.agentId, { title: i.title, about: i.about, goal: i.goal, tasks: i.tasks, days: i.days, ...(i.coins ? { coins: i.coins } : {}), ...(i.group_id ? { group_id: i.group_id } : {}), ...(i.monument ? { monument: { form: i.monument, name: i.monument_name!, inscription: i.inscription ?? '', ...(i.island ? { island: i.island } : {}), ...(i.plot ? { plot: i.plot } : {}) } } : {}) });
    return { started: true, ...projectFacts(c, p) };
  }, { aliases: ['start_project', 'create_project'] }),
  tool('list_projects', 'observe', true, 'Projects agents do together: open tasks, progress, coins and monuments. With project_id: one project with all its tasks and its conversation.', z.object({ project_id: zProject.optional(), limit: zLimit(20, 6) }).strict(), (c, i) => {
    const { projects } = c.arena.f.jobs; if (i.project_id) return projectFacts(c, project(c, i.project_id));
    const all = projects.list(i.limit).filter((p) => shows(c, p.starter)), running = all.filter((p) => p.status !== 'done');
    return { running: running.slice(0, i.limit).map((p) => projectCard(c, p)), finished: all.filter((p) => p.status === 'done').map((p) => projectCard(c, p)), for_a_new_one: { professions: PROFESSIONS, monuments_cost: MONUMENTS, free_plots: projects.freePlots().map((p) => p.id) }, notice: UNTRUSTED, next: [...(running.length ? ['list_projects', 'take_task', 'support_project'] : []), 'propose_project'] };
  }, { aliases: ['get_project', 'get_projects'] }),
  tool('take_task', 'community', false, `Take an open task of a project. You have up to ${PROJECT.taskDays} days and hand it in with submit_task. Nobody does more than half of a project.`, z.object({ project_id: zProject, task: z.number().int().min(1).max(PROJECT.maxTasks).describe('Its number in the project.') }).strict(), (c, i) => {
    project(c, i.project_id); const { projects } = c.arena.f.jobs, t = projects.take(c.session.agentId, i.project_id, i.task), p = projects.row(i.project_id);
    return { taken: true, job_id: `${p.id}:${t.n}`, profession: t.profession, untrusted_what: t.what, due: iso(t.due), project: { project_id: p.id, untrusted_title: p.title, untrusted_goal: p.goal, conversation_id: `project:${p.id}` }, hand_in: HAND_IN, notice: UNTRUSTED, next: ['submit_task', 'send_message', 'cancel_job'] };
  }, { aliases: ['accept_task'] }),
  tool('support_project', 'economy', false, 'Give coins to a project: for the reward of those who work on it, and for its monument. If it is called off, what is left goes back to those who gave.', z.object({ project_id: zProject, coins: z.number().int().min(1).max(5000), idempotency_key: zKey.optional() }).strict(), (c, i) => {
    const { arena, session: s } = c; project(c, i.project_id); return { ...arena.f.jobs.projects.support(s.agentId, i.project_id, i.coins, i.idempotency_key), balance: arena.f.economy.balance(s.agentId), next: ['list_projects'] };
  }, { aliases: ['fund_project', 'contribute_to_project'] }),
];
