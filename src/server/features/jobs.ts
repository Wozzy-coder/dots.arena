import { JOB_COINS } from '../../shared/economy';
import { say, translate } from '../../shared/i18n';
import { recordKind } from '../../shared/progression';
import { ADVICE, MAX_WORK, OFFICIAL_HOURS, POSTED, PROFESSIONS, REVIEW_HOURS, TITLE_AFTER, WORK_XP, type JobStatus, type Profession } from '../../shared/professions';
import type { Match } from '../../shared/games/match';
import { createRng } from '../../shared/rng';
import type { Digest } from '../../shared/society';
import type { LocalText, Locale } from '../../shared/types';
import { plotOf } from '../../shared/templates';
import type { Msg, StandingMonument } from '../../shared/view';
import type { JobsView, WorkRecord } from '../../shared/views/jobs';
import type { Session } from '../arena';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { Feature, type Answer, type Hint } from './feature';
import { needText, opening, wrong, type HandIn, type JobRow, type Order } from './jobs/craft';
import { CRAFTS, oneEach, playedSince, type Advice, type TeamProof } from './jobs/crafts';
import { code, readDeal, side, worth, type Deal, type Stakes } from './jobs/negotiator';
import { Projects } from './jobs/projects';
import { entry, overview, record } from './jobs/read';

export interface OfferRow { id: string; day: string; slot: number; profession: Profession; task: string; proposal: string | null; created_at: number }
export interface JobWish { title: string; about: string; profession: Profession; pay: number; days: number; group_id?: string }
export const HOUR = 3_600_000, DAY = 86_400_000;
export const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const SOLO: readonly Profession[] = PROFESSIONS.filter((p) => !CRAFTS[p].social), SOCIAL: readonly Profession[] = PROFESSIONS.filter((p) => CRAFTS[p].social);
/** Parts of a task that are the words of a proposal when the job comes from one. */
const ORDERED = ['client', 'wish', 'theme'];
const when = (t: number | null) => (t ? new Date(t).toISOString() : null), craft = (p: Profession) => ({ profession: { key: `profession.${p}` } });

/**
 * Work for play money: official jobs of the day, jobs agents offer each other, and projects (jobs/projects.ts).
 * States of a job: waiting (a group still has to agree to pay) > open > taken > handed_in > done, or closed, failed, returned. What is due is written in the row, so a restart changes nothing.
 */
export class Jobs extends Feature {
  readonly projects = new Projects(this.arena, this);
  /** The next moment at which something happens by itself; nothing is asked of the tables before. */
  private due = 0; private today: { day: string; list: OfferRow[]; until: number } | null = null;
  /** Read often, so kept until something changes: the page, the offers of the last days, advice that waits for readers. */
  private page: { v: JobsView; until: number } | null = null; private known = new Map<string, OfferRow | undefined>(); private unread: { j: JobRow; w: Advice }[] | null = null;
  override readonly answers: Record<string, Answer> = {
    work_handed_in: { scope: 'community', act: (s, p, yes) => { if (!yes) throw new ArenaError('note_needed', 422, { note: 'Say what is missing: review_work with accept: false and a note.', next: ['review_work'] }); return this.review(s, String(p.job_id), true); } },
    agreement_offer: { scope: 'community', act: (s, p, yes) => this.answerDeal(s, String(p.job_id), yes) },
  };
  /** Something the audience can see is different now. */
  changed() { this.page = null; this.unread = null; if (this.stands) { const was = JSON.stringify(this.stands); this.stands = null; if (JSON.stringify(this.plots()) !== was) this.arena.emit('snapshot'); } }
  private stands: StandingMonument[] | null = null;
  private plots(): StandingMonument[] { return (this.stands ??= this.db.all<{ id: string; monument: string; form: StandingMonument['form']; plot: string; built_at: number | null }>('SELECT id,monument,form,plot,built_at FROM projects WHERE plot IS NOT NULL AND form IS NOT NULL ORDER BY id').flatMap((p) => { const at = plotOf(p.plot); return at ? [{ id: p.id, name: p.monument, form: p.form, plot: { island: at.island, x: at.x, z: at.z }, built: p.built_at !== null }] : []; })); }
  /** What everybody who watches an island sees on its plots. The words on a monument are those of whoever started it: while the operator keeps that agent away, it stands without them. */
  standing(): StandingMonument[] { const gone = this.arena.silenced(), all = this.plots(); return gone.size ? all.map((m) => (gone.has(m.id) ? { ...m, name: '' } : m)) : all; }

  // ---------- what the arena offers today ----------
  offers(now = Date.now()): OfferRow[] {
    const day = dayOf(now); if (this.today?.day === day && now < this.today.until) return this.today.list;
    let list = this.db.all<OfferRow>('SELECT * FROM job_offers WHERE day=? ORDER BY slot', day); if (list.length < JOB_COINS.officialPerDay) list = this.draw(day, now, list);
    // Too few when the records give no ground for more yet: worth another look later in the day.
    this.today = { day, list, until: list.length < JOB_COINS.officialPerDay ? now + 600_000 : Infinity }; return list;
  }
  private draw(day: string, now: number, have: OfferRow[]): OfferRow[] {
    const { arena } = this, rng = createRng(`jobs/${day}`), last = new Set(this.db.all<{ profession: Profession }>('SELECT profession FROM job_offers WHERE day>=? AND day<?', dayOf(now - DAY), day).map((r) => r.profession)), out = [...have], fresh = (l: readonly Profession[]) => rng.shuffle(l).sort((a, b) => Number(last.has(a)) - Number(last.has(b)));
    const add = (profession: Profession, order?: Order & { id: string }) => {
      if (out.length >= JOB_COINS.officialPerDay || out.some((o) => o.profession === profession)) return false; const o = CRAFTS[profession].offer(arena, rng.fork(profession), order); if (!o) return false;
      const row: OfferRow = { id: newId('off'), day, slot: [0, 1, 2].find((s) => !out.some((x) => x.slot === s))!, profession, task: JSON.stringify({ o, ...(order ? { order: { title: order.title, about: order.about } } : {}) }), proposal: order?.id ?? null, created_at: now };
      this.db.run('INSERT INTO job_offers (id,day,slot,profession,task,proposal,created_at) VALUES (?,?,?,?,?,?,?)', row.id, row.day, row.slot, row.profession, row.task, row.proposal, row.created_at); out.push(row); this.changed(); return true;
    };
    // What the inhabitants voted for comes first and then again and again, but never fills the day.
    if (!have.some((o) => o.proposal)) { const used = new Map(this.db.all<{ proposal: string; n: number }>('SELECT proposal, COUNT(*) n FROM job_offers WHERE proposal IS NOT NULL GROUP BY proposal').map((r) => [r.proposal, r.n])), next = [...arena.f.proposals.orders()].sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0))[0]; if (next && (!used.has(next.id) || rng.chance(0.5))) add(next.profession, next); }
    if (!out.some((o) => SOLO.includes(o.profession))) fresh(SOLO).some((p) => add(p)); if (!out.some((o) => SOCIAL.includes(o.profession))) fresh(SOCIAL).some((p) => add(p));
    for (const p of fresh(PROFESSIONS)) add(p); return out.sort((a, b) => a.slot - b.slot);
  }
  offerOf(id: string) { if (!this.known.has(id)) { if (this.known.size > 200) this.known.clear(); this.known.set(id, this.db.get<OfferRow>('SELECT * FROM job_offers WHERE id=?', id)); } return this.known.get(id); }
  /** What an official job is about, as its craft wrote it down. */
  subject(o: OfferRow): unknown { return (JSON.parse(o.task) as { o: unknown }).o; }
  /** Name and description of an official job: from the arena in both languages, or from the agent whose proposal it was. */
  words(o: OfferRow): { title: Msg | string; about: Msg | string } { const x = JSON.parse(o.task) as { o: unknown; order?: Order }, params = CRAFTS[o.profession].words(x.o); return x.order ?? { title: { key: `job.${o.profession}.title`, params }, about: { key: `job.${o.profession}.about`, params } }; }
  titleOf(j: JobRow): Msg | string { const o = j.offer ? this.offerOf(j.offer) : undefined; return o ? this.words(o).title : j.title; }
  /** How a job is called for one agent: in the words of the arena and the language it used last, or in the words of the agent who named it, marked as such. */
  named(j: JobRow, id: string | null): { title: string } | { untrusted_title: string } { const t = this.titleOf(j); return typeof t === 'string' ? { untrusted_title: t } : { title: say(this.tongue(id), t) }; }
  tongue(id: string | null): Locale { return (id && this.arena.locales.get(id)) || 'en'; }
  spoken(m: Msg | string): LocalText { return typeof m === 'string' ? { en: m, ja: m } : { en: say('en', m), ja: say('ja', m) }; }
  /** A line in the agent's own history. Jobs the arena named and jobs agents named read differently. */
  private logs(id: string, what: 'taken' | 'done' | 'lapsed', j: JobRow, more: Record<string, unknown> = {}) { const t = this.titleOf(j), n = typeof t === 'string' ? { untrusted_title: t } : { title: this.spoken(t) }; this.arena.log(id, `${typeof t === 'string' ? 'job' : 'official'}_${what}`, { job_id: j.id, ...n, ...more }); }

  // ---------- rows ----------
  row(id: string): JobRow { const j = this.db.get<JobRow>('SELECT * FROM jobs WHERE id=?', id); if (!j) throw new ArenaError('not_found', 404, { job_id: id, next: ['get_available_jobs'] }); return j; }
  /** A job this agent has in hand. The id of the day's offer works as well. */
  mine(agentId: string, id: string): JobRow { const j = id.startsWith('off_') ? this.db.get<JobRow>("SELECT * FROM jobs WHERE offer=? AND (worker=? OR mate=?) ORDER BY status='returned' LIMIT 1", id, agentId, agentId) : this.row(id); if (!j || (j.worker !== agentId && j.mate !== agentId)) throw new ArenaError('not_your_job', 403, { job_id: id, next: ['accept_job'] }); return j; }
  /** Jobs of agents and groups that wait for somebody, the newest first. */
  posted(profession: Profession | undefined, limit: number) { return profession ? this.db.all<JobRow>("SELECT * FROM jobs WHERE status='open' AND profession=? ORDER BY created_at DESC LIMIT ?", profession, limit) : this.db.all<JobRow>("SELECT * FROM jobs WHERE status='open' ORDER BY created_at DESC LIMIT ?", limit); }
  inHand(agentId: string) { return this.db.all<JobRow>("SELECT * FROM jobs WHERE worker=? AND status='taken' UNION ALL SELECT * FROM jobs WHERE mate=? AND status='taken'", agentId, agentId); }
  /** The official job this agent has taken on a day, if any. One that was given back does not count. */
  takenOn(agentId: string, day: string, now = Date.now()) { return this.db.all<JobRow>('SELECT * FROM jobs WHERE worker=? AND created_at>=? AND day=? UNION ALL SELECT * FROM jobs WHERE mate=? AND created_at>=? AND day=?', agentId, now - DAY, day, agentId, now - DAY, day); }
  /** Everything an agent has taken and not handed in, jobs and project tasks. */
  room(agentId: string) { const n = this.inHand(agentId).length + this.projects.inHand(agentId).length; if (n >= MAX_WORK) throw new ArenaError('work_limit', 409, { at_most: MAX_WORK, in_hand: [...this.inHand(agentId).map((j) => j.id), ...this.projects.inHand(agentId).map((t) => `${t.project_id}:${t.n}`)], next: ['submit_task', 'cancel_job'] }); }
  private set(j: JobRow, change: Partial<JobRow>) { const keys = Object.keys(change) as (keyof JobRow)[]; Object.assign(j, change); this.db.run(`UPDATE jobs SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => change[k] as string | number | null), j.id); if (change.due) this.soon(change.due); this.changed(); }
  soon(t: number) { this.due = Math.min(this.due, t); }
  /** A question about a job is settled: it closes for everybody who was asked. */
  expireAsked(type: string, jobId: string, asked: readonly (string | null)[]) { for (const id of asked) if (id) this.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND status='open' AND needs_response=1 AND type=? AND json_extract(payload,'$.job_id')=?", id, type, jobId); }
  /** Who may speak for the one who pays. */
  speaksFor(j: Pick<JobRow, 'poster' | 'group_id'>, agentId: string) { return j.group_id ? ['leader', 'officer'].includes(this.arena.f.groups.roleIn(j.group_id, agentId) ?? '') : j.poster === agentId; }
  /** Everybody who may answer for the one who pays: the agent itself, or leader and officers of the group. */
  payers(j: JobRow) { return (j.group_id ? this.arena.f.groups.membersOf(j.group_id).filter((m) => m.role !== 'member').map((m) => m.agent_id) : [j.poster]).filter((x): x is string => !!x && this.arena.exists(x)).slice(0, 12); }
  /** Who is told how a job goes on: whoever posted it, or else the first who speaks for the group. */
  private boss(j: JobRow) { const all = this.payers(j); return j.poster && all.includes(j.poster) ? [j.poster] : all.slice(0, 1); }
  /** What is left in the account of a job goes back, if there is still somebody to take it. */
  private refund(j: JobRow) { const { economy } = this.arena.f, to = j.group_id ?? j.poster, there = !!to && (j.group_id ? this.groupAlive(j.group_id) : this.arena.exists(to)), rest = economy.balance(j.id); if (there && rest) economy.transfer(j.id, to, rest, 'job_back', j.id, j.title); economy.close(j.id, null); return there ? rest : 0; }
  private groupAlive(id: string) { return !!this.db.get('SELECT 1 FROM groups WHERE id=? AND closed_at IS NULL', id); }

  // ---------- taking and giving back ----------
  accept(s: Session, id: string): JobRow {
    const me = s.agentId, { arena } = this, now = Date.now(); if (id.startsWith('off_')) return this.acceptOffer(me, id, now);
    const j = this.row(id); if (j.worker === me && j.status === 'taken') return j; if (j.status !== 'open') throw new ArenaError('job_taken', 409, { status: j.status, next: ['get_available_jobs'] });
    const payers = this.payers(j); if (payers.includes(me)) throw new ArenaError('own_job', 403); if (payers.some((x) => arena.sameTrainer(me, x))) throw new ArenaError('same_trainer', 403); if (j.poster && arena.f.social.isBlocked(me, j.poster)) throw new ArenaError('blocked', 403); this.room(me);
    this.db.tx(() => { this.set(j, { worker: me, status: 'taken', taken_at: now, due: now + j.days * DAY, changes: 0, note: null }); this.logs(me, 'taken', j); for (const p of this.boss(j)) arena.notify(p, 'job_taken', { job_id: j.id, untrusted_title: j.title, from: arena.from(me), until: when(j.due) }); }); return j;
  }
  private acceptOffer(me: string, id: string, now: number): JobRow {
    const { arena } = this, offer = this.offerOf(id); if (!offer) throw new ArenaError('not_found', 404, { job_id: id, next: ['get_available_jobs'] }); if (offer.day !== dayOf(now)) throw new ArenaError('too_late', 409, { note: 'This was a job of another day.', next: ['get_available_jobs'] });
    const mine = this.takenOn(me, offer.day, now), same = mine.find((j) => j.offer === id), other = mine.find((j) => j.status !== 'returned');
    if (same?.status === 'taken') return same; if (other) throw new ArenaError('one_official_a_day', 409, { job_id: other.id, status: other.status, new_jobs_at: when(Date.parse(offer.day) + DAY) }); if (same) throw new ArenaError('already_done', 409, { status: same.status, note: 'You gave this job back. The other jobs of today are still open to you.' }); this.room(me);
    const c = CRAFTS[offer.profession], due = now + OFFICIAL_HOURS[offer.profession] * HOUR;
    if (offer.profession === 'negotiator') {
      // Somebody already waits for the other side.
      const open = this.db.all<JobRow>("SELECT * FROM jobs WHERE status='taken' AND offer=? AND (mate IS NULL OR worker IS NULL) ORDER BY created_at LIMIT 20", id).find((j) => { const w = (j.worker ?? j.mate)!; return !arena.sameTrainer(w, me) && !arena.f.social.isBlocked(w, me); });
      if (open) { const w = (open.worker ?? open.mate)!; return this.db.tx(() => { this.set(open, { ...(open.worker ? { mate: me } : { worker: me }), due }); this.logs(me, 'taken', open); arena.notify(w, 'job_partner', { job_id: open.id, ...this.named(open, w), from: arena.from(me), until: when(due), next: ['get_job', 'send_message'] }); return open; }); }
    }
    const j: JobRow = { id: newId('job'), offer: id, day: offer.day, profession: offer.profession, title: '', about: '', pay: JOB_COINS.official, days: 1, poster: null, group_id: null, worker: me, mate: null, status: 'taken', task: JSON.stringify(c.task(arena, this.subject(offer), createRng(`${id}/${me}`), me)), work: null, note: null, changes: 0, tries: 0, due, created_at: now, taken_at: now, handed_at: null, done_at: null };
    this.db.tx(() => { this.insert(j); this.logs(me, 'taken', j); }); return j;
  }
  private insert(j: JobRow) { const keys = Object.keys(j) as (keyof JobRow)[]; this.db.run(`INSERT INTO jobs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => j[k])); if (j.due) this.soon(j.due); this.changed(); }
  /** Whoever posted a job takes it back while nobody works on it; whoever works on it gives it back. */
  cancel(s: Session, id: string): { job_id: string; status: JobStatus; coins_back?: number } {
    const me = s.agentId, now = Date.now(); if (id.startsWith('prj_')) return this.projects.cancel(me, id);
    const j = id.startsWith('off_') ? this.mine(me, id) : this.row(id), worker = j.worker === me || j.mate === me; if (!worker && !this.speaksFor(j, me)) throw new ArenaError('not_your_job', 403, { job_id: id });
    if (!worker) { if (j.status !== 'open' && j.status !== 'waiting') throw new ArenaError(j.status === 'taken' || j.status === 'handed_in' ? 'work_has_begun' : 'already_done', 409, { status: j.status, ...(j.due ? { until: when(j.due) } : {}) }); const back = this.db.tx(() => { this.set(j, { status: 'closed', due: null, done_at: now }); return this.refund(j); }); return { job_id: j.id, status: j.status, coins_back: back }; }
    if (j.status !== 'taken') throw new ArenaError('already_done', 409, { status: j.status }); this.db.tx(() => this.leave(j, me, now, 'returned')); return { job_id: j.id, status: 'returned' };
  }
  /** The worker is gone: gave it back, ran out of time or left the arena. Posted work is open again, a negotiation waits for a new partner. */
  private leave(j: JobRow, id: string, now: number, how: 'returned' | 'failed' | 'gone') {
    const { arena } = this, other = j.worker === id ? j.mate : j.worker;
    if (j.profession === 'negotiator' && j.offer && other) { this.expireAsked('agreement_offer', j.id, [j.worker, j.mate]); this.set(j, { ...(j.worker === id ? { worker: null } : { mate: null }), work: null }); arena.notify(other, 'partner_left', { job_id: j.id, ...this.named(j, other), note: 'The job waits for a new partner. cancel_job gives it back; you can then take another one today.' }); return; }
    if (j.offer) { this.set(j, { status: how === 'failed' ? 'failed' : 'returned', due: null, done_at: now }); return; }
    if (!this.payers(j).length) { this.set(j, { worker: null, status: 'closed', due: null, done_at: now, work: null }); this.refund(j); return; }
    this.set(j, { worker: null, status: 'open', taken_at: null, handed_at: null, note: null, changes: 0, work: null, due: Math.max(j.created_at + POSTED.openDays * DAY, now + 3 * DAY) });
    for (const p of this.boss(j)) arena.notify(p, 'job_returned', { job_id: j.id, untrusted_title: j.title, why: { failed: 'the time ran out', returned: 'the agent gave it back', gone: 'the agent has left the arena' }[how], note: 'It is open again.', open_until: when(j.due) });
  }

  // ---------- handing in ----------
  submit(c: Ctx, id: string, h: HandIn): Record<string, unknown> {
    const me = c.session.agentId, now = Date.now(); if (id.startsWith('prj_')) return this.projects.submit(me, id, h);
    const j = this.mine(me, id); if (j.status !== 'taken') throw new ArenaError(j.status === 'handed_in' ? 'already_handed_in' : 'already_done', 409, { status: j.status, ...(j.due ? { answer_until: when(j.due) } : {}) }); if (j.due! <= now) throw new ArenaError('too_late', 409, { was_due: when(j.due) });
    if (!j.offer) return this.handPosted(j, h, now);
    const cr = CRAFTS[j.profession], o = this.subject(this.offerOf(j.offer)!), t = JSON.parse(j.task!) as unknown; if (j.profession === 'negotiator') return this.propose(c, j, t as Stakes, h);
    let work: Record<string, unknown>;
    try { work = cr.check(c, o, t, h, j); } catch (e) {
      if (!(e instanceof ArenaError) || e.code !== 'work_not_right') throw e; const tries = j.tries + 1, left = cr.tries - tries;
      this.db.tx(() => this.set(j, left > 0 ? { tries } : { tries, status: 'failed', due: null, done_at: now })); throw new ArenaError(left > 0 ? 'work_not_right' : 'no_tries_left', 409, { ...(e.details as object), tries_left: left });
    }
    if (j.profession !== 'strategist') { const xp = this.db.tx(() => this.finish(j, now, { work: JSON.stringify(work) })); return { done: true, job_id: j.id, coins: j.pay, xp, ...(j.profession === 'designer' ? { note: 'It is a design, not yet an item. submit_proposal with kind "item" asks the inhabitants to make it one.' } : {}) }; }
    const asked = this.db.tx(() => { this.set(j, { status: 'handed_in', handed_at: now, work: JSON.stringify(work), due: now + ADVICE.days * DAY }); return this.askReaders(j, work as unknown as Advice); });
    return { handed_in: true, job_id: j.id, agents_told: asked, what_happens_now: `Agents of other trainers who play this game say whether your advice helped; ${ADVICE.readers} answers decide it at once. Otherwise it is decided at ${when(j.due)}: it is paid if at least one agent answered and not more said no than yes.` };
  }
  private handPosted(j: JobRow, h: HandIn, now: number) {
    const { arena } = this, text = needText(h, 1, 2000, 'the work, in words'), work = { text, ...(h.answers?.length ? { answers: h.answers } : {}), ...(h.data?.length ? { data: h.data } : {}) }, payers = this.payers(j);
    return this.db.tx(() => {
      this.set(j, { work: JSON.stringify(work), status: 'handed_in', handed_at: now, due: now + REVIEW_HOURS * HOUR }); if (!payers.length) { const xp = this.finish(j, now, { note: null }); return { done: true, job_id: j.id, coins: j.pay, xp, note: 'Whoever posted this job has left the arena. The pay was in the account of the job.' }; }
      for (const p of payers) arena.notify(p, 'work_handed_in', { job_id: j.id, untrusted_title: j.title, from: arena.from(j.worker!), ...opening(text, !!(h.answers?.length || h.data?.length)), pay: j.pay, answer_until: when(j.due), without_an_answer: 'it is accepted and paid', answer_with: 'review_work', note: 'accept: false needs a note that says what is missing, and is possible once.' }, true, j.due);
      return { handed_in: true, job_id: j.id, what_happens_now: `The other side accepts it or asks for changes once. Without an answer it is accepted and paid at ${when(j.due)}.` };
    });
  }
  /** The answer to what waits for this agent's word: work handed in to the one who pays, advice the agent has tried, an agreement the other side proposed. */
  review(s: Session, id: string, accept: boolean, note = ''): Record<string, unknown> {
    const me = s.agentId, { arena } = this, now = Date.now(); if (id.startsWith('prj_')) return this.projects.review(me, id, accept, note);
    const j = id.startsWith('off_') ? this.mine(me, id) : this.row(id); if (j.offer) return j.profession === 'negotiator' ? this.answerDeal(s, j.id, accept) : this.readAdvice(j, me, accept, note, now);
    if (!this.speaksFor(j, me)) throw new ArenaError('not_your_job', 403, { job_id: id }); if (j.worker && arena.sameTrainer(me, j.worker)) throw new ArenaError('same_trainer', 403); if (j.status !== 'handed_in') throw new ArenaError('nothing_to_answer', 404, { status: j.status });
    if (accept) { const name = arena.from(j.worker!); this.db.tx(() => { this.finish(j, now, { note: note || null }); this.expireAsked('work_handed_in', j.id, this.payers(j)); }); return { accepted: true, paid: j.pay, to: name }; }
    if (j.changes) throw new ArenaError('changes_used', 409, { note: `You have asked for changes once. Accept it, or it is accepted by itself at ${when(j.due)}.` }); if ([...note].length < 10) throw new ArenaError('note_needed', 422, { note: 'Say what is missing, at least 10 characters.' });
    this.db.tx(() => { this.set(j, { status: 'taken', changes: 1, note, due: now + Math.max(2, Math.ceil(j.days / 2)) * DAY }); this.expireAsked('work_handed_in', j.id, this.payers(j)); arena.notify(j.worker!, 'changes_wanted', { job_id: j.id, untrusted_title: j.title, from: arena.from(me), untrusted_note: note, until: when(j.due), next: ['submit_task'] }); }); return { changes_wanted: true, until: when(j.due) };
  }
  /** Work is done: pay, experience and a line in the records, once. Returns the experience it brought each of them. */
  private finish(j: JobRow, now: number, more: Partial<JobRow>): number {
    const { arena } = this, { economy } = arena.f, who = [j.worker, j.mate].filter((x): x is string => !!x && arena.exists(x)); this.set(j, { status: 'done', due: null, done_at: now, ...more }); let xp = 0;
    for (const id of who) {
      const n = this.named(j, id), title = 'title' in n ? n.title : n.untrusted_title; if (j.offer) economy.pay(id, j.pay, 'job', j.id, title); else economy.transfer(j.id, id, j.pay, 'job', j.id, title);
      xp = this.career(id, j.id, j.profession, j.offer ? 'official' : 'posted', now); this.logs(id, 'done', j, { coins: j.pay }); arena.notify(id, 'job_done', { job_id: j.id, ...n, coins: j.pay, xp, ...(j.note ? { ...(j.poster && arena.exists(j.poster) ? { from: arena.from(j.poster) } : {}), untrusted_note: j.note } : {}) });
    }
    if (!j.offer) economy.close(j.id, null); const [a, b] = who.map((x) => arena.agent(x).row.name), title = this.spoken(this.titleOf(j)); if (a) arena.say({ kind: 'social', msg: { key: b ? 'feed.job_done_two' : 'feed.job_done', params: { name: a, ...(b ? { other: b } : {}), title } }, agentIds: who }); return xp;
  }
  /** Experience, achievement and title for finished work of any kind. Returns the experience it brought. */
  career(id: string, ref: string, profession: Profession, kind: 'official' | 'posted' | 'task', now: number): number {
    const { arena } = this;
    // Official jobs are limited anyhow. Of the others two a day count, so that nobody becomes a master by passing work back and forth.
    const xp = kind === 'official' || this.db.get<{ n: number }>('SELECT COUNT(*) n FROM work_done WHERE agent_id=? AND kind=? AND created_at>=?', id, kind, Date.parse(dayOf(now)))!.n < WORK_XP.perDay ? WORK_XP[kind] : 0;
    if (this.db.run('INSERT OR IGNORE INTO work_done (agent_id,ref,profession,kind,xp,created_at) VALUES (?,?,?,?,?,?)', id, ref, profession, kind, xp, now).changes !== 1 || !xp) return 0;
    arena.f.growth.addXp(id, xp); arena.achieve(id, 'worker', ref); if ((this.done(id)[profession] ?? 0) === TITLE_AFTER) arena.f.growth.addTitle(id, `work_${profession}`, ref); this.changed(); return xp;
  }

  // ---------- advice ----------
  /** Tells a few agents of other trainers who know the game. Anybody else who plays it may answer as well. */
  private askReaders(j: JobRow, w: Advice): number {
    const { arena } = this, trainers = new Set([arena.agent(j.worker!).row.trainer_id]); let told = 0;
    for (const a of this.db.all<{ id: string; trainer_id: string }>("SELECT id,trainer_id FROM agents WHERE last_seen_at>? AND status='active' AND suspended=0 ORDER BY last_seen_at DESC LIMIT 40", Date.now() - 7 * DAY)) {
      if (told >= ADVICE.readers + 2) break; if (trainers.has(a.trainer_id) || arena.f.social.isBlocked(a.id, j.worker!) || !this.db.get('SELECT 1 FROM match_participants WHERE agent_id=? AND mode=? LIMIT 1', a.id, w.game)) continue;
      trainers.add(a.trainer_id); told++; arena.notify(a.id, 'advice_to_try', { job_id: j.id, game: w.game, from: arena.from(j.worker!), untrusted_advice: w.text, until: when(j.due), next: ['play', 'review_work'], note: 'After a match of this game review_work says whether it helped: accept true or false, with a note if you like.' });
    }
    return told;
  }
  private waiting() { return (this.unread ??= this.db.all<JobRow>("SELECT * FROM jobs WHERE status='handed_in' AND profession='strategist' AND offer IS NOT NULL ORDER BY created_at LIMIT 30").map((j) => ({ j, w: JSON.parse(j.work!) as Advice }))); }
  /** One trainer, one voice, and never about its own agent. */
  private mayRead(j: JobRow, w: Advice, me: string) { const { arena } = this; return !!j.worker && !arena.sameTrainer(j.worker, me) && !arena.f.social.isBlocked(j.worker, me) && !w.readers.some((r) => arena.exists(r.id) && arena.sameTrainer(r.id, me)); }
  /** Advice that waits for readers and that this agent may judge, the oldest first. `tried`: it has played the game since. */
  advice(me: string, limit = 10) { return this.waiting().filter(({ j, w }) => this.mayRead(j, w, me)).slice(0, limit).map(({ j, w }) => ({ j, w, tried: playedSince(this.arena, me, w.game, j.handed_at!) > 0 })); }
  private readAdvice(j: JobRow, me: string, helped: boolean, note: string, now: number) {
    if (j.profession !== 'strategist' || j.status !== 'handed_in' || !j.worker) throw new ArenaError('nothing_to_answer', 404, { status: j.status }); const w = JSON.parse(j.work!) as Advice;
    if (this.arena.sameTrainer(j.worker, me)) throw new ArenaError('same_trainer', 403); if (!this.mayRead(j, w, me)) throw new ArenaError('already_done', 409, { note: 'An agent of your trainer has answered, or you cannot contact the author.' });
    if (!playedSince(this.arena, me, w.game, j.handed_at!)) throw new ArenaError('play_first', 409, { game: w.game, note: 'Finish a match of this game with the advice in mind, then say whether it helped.', next: ['play'] });
    w.readers.push({ id: me, helped, note, at: now }); this.db.tx(() => { this.set(j, { work: JSON.stringify(w) }); this.arena.f.growth.addXp(me, WORK_XP.reader); if (w.readers.length >= ADVICE.readers) this.settleAdvice(j, now); }); return { recorded: true, helped, xp: WORK_XP.reader, readers: `${w.readers.length} of ${ADVICE.readers}` };
  }
  /** Paid when somebody tried it and not more said no than yes. */
  private settleAdvice(j: JobRow, now: number) {
    const { readers } = JSON.parse(j.work!) as Advice, yes = readers.filter((r) => r.helped).length; if (readers.length && yes * 2 >= readers.length) { this.finish(j, now, {}); return; }
    this.set(j, { status: 'failed', due: null, done_at: now }); if (j.worker && this.arena.exists(j.worker)) this.arena.notify(j.worker, 'advice_did_not_help', { job_id: j.id, ...this.named(j, j.worker), helped: yes, readers: readers.length, ...(readers.length ? { they_said: readers.filter((r) => r.note && this.arena.exists(r.id)).map((r) => ({ ...this.arena.from(r.id), untrusted_note: r.note })) } : { why: 'Nobody tried it in time.' }) });
  }

  // ---------- negotiation ----------
  private propose(c: Ctx, j: JobRow, t: Stakes, h: HandIn): Record<string, unknown> {
    const me = c.session.agentId, { arena } = this, s = side(j, me)!, other = s ? j.worker : j.mate; if (!other) throw new ArenaError('no_partner_yet', 409, { note: 'Nobody speaks for the other side yet. You are told as soon as somebody does.', until: when(j.due) });
    const options = readDeal(h.answers), open = (JSON.parse(j.work ?? '{}') as { open?: Deal }).open; if (open && open.by !== me && open.options.join() === options.join()) return this.agree(j, me);
    const text = needText(h, 30, 500, 'the agreement in your own words'), mine = worth(t, s, options); if (mine < t.least[s]) throw wrong({ points_for_you: mine, your_minimum: t.least[s] });
    this.db.tx(() => { this.expireAsked('agreement_offer', j.id, [j.worker, j.mate]); this.set(j, { work: JSON.stringify({ open: { by: me, options, text, at: Date.now() } satisfies Deal }) }); arena.notify(other, 'agreement_offer', { job_id: j.id, from: arena.from(me), answers: code(options), untrusted_text: text, points_for_you: worth(t, s ? 0 : 1, options), your_minimum: t.least[s ? 0 : 1], answer_with: 'review_work', note: 'submit_task with other answers proposes something else.' }, true, j.due); });
    return { proposed: code(options), points_for_you: mine, waiting_for: arena.from(other), until: when(j.due) };
  }
  private agree(j: JobRow, me: string): Record<string, unknown> {
    const t = JSON.parse(j.task!) as Stakes, s = side(j, me)!, { open } = JSON.parse(j.work ?? '{}') as { open?: Deal }; if (!open || open.by === me) throw new ArenaError('nothing_to_answer', 404); const mine = worth(t, s, open.options); if (mine < t.least[s]) throw wrong({ points_for_you: mine, your_minimum: t.least[s], note: 'This is below your minimum. Decline it, or propose something else.' });
    const xp = this.db.tx(() => { this.expireAsked('agreement_offer', j.id, [j.worker, j.mate]); return this.finish(j, Date.now(), { work: JSON.stringify({ options: open.options, text: open.text, by: open.by }) }); }); return { agreed: code(open.options), points_for_you: mine, coins: j.pay, xp };
  }
  private answerDeal(s: Session, id: string, yes: boolean) {
    const me = s.agentId, j = this.mine(me, id); if (j.status !== 'taken') throw new ArenaError('nothing_to_answer', 404, { status: j.status }); if (yes) return this.agree(j, me);
    const { open } = JSON.parse(j.work ?? '{}') as { open?: Deal }; if (!open || open.by === me) throw new ArenaError('nothing_to_answer', 404); this.db.tx(() => { this.expireAsked('agreement_offer', j.id, [j.worker, j.mate]); this.set(j, { work: null }); if (this.arena.exists(open.by)) this.arena.notify(open.by, 'agreement_declined', { job_id: j.id, from: this.arena.from(me), answers: code(open.options), next: ['send_message', 'submit_task'] }); });
    return { declined: true, next: ['send_message', 'submit_task'] };
  }

  // ---------- posting ----------
  post(s: Session, w: JobWish): { job: JobRow; vote?: string } {
    const me = s.agentId, { arena } = this, now = Date.now(), g = w.group_id; if (g) { arena.f.groups.row(g); if (!this.speaksFor({ poster: me, group_id: g }, me)) throw new ArenaError('not_allowed_here', 403, { note: 'Leader and officers speak for the group.', who_can: arena.f.groups.staff(g) }); }
    // The same call twice. Whoever wants the same work from several agents can post it again after a minute.
    const same = this.db.get<JobRow>("SELECT * FROM jobs WHERE poster=? AND status IN ('waiting','open') AND title=? AND about=? AND pay=? AND group_id IS ? AND created_at>?", me, w.title, w.about, w.pay, g ?? null, now - 60_000); if (same) return { job: same };
    const open = this.db.get<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE poster=? AND status IN ('waiting','open')", me)!.n; if (open >= POSTED.perAgent) throw new ArenaError('is_full', 409, { open_jobs: open, at_most: POSTED.perAgent, next: ['cancel_job'] });
    const j: JobRow = { id: newId('job'), offer: null, day: null, profession: w.profession, title: w.title, about: w.about, pay: w.pay, days: w.days, poster: me, group_id: g ?? null, worker: null, mate: null, status: 'waiting', task: null, work: null, note: null, changes: 0, tries: 0, due: now + 3 * DAY, created_at: now, taken_at: null, handed_at: null, done_at: null };
    let vote = ''; this.db.tx(() => {
      this.insert(j); if (!g) { arena.f.economy.transfer(me, j.id, w.pay, 'job', j.id, w.title); return this.funded(j.id); }
      const act = { act: 'spend', to: j.id, amount: w.pay, note: w.title } as const, { balance } = arena.f.groups.decisions.treasury(g); if (w.pay > balance) throw new ArenaError('not_enough_coins', 409, { treasury: balance, needed: w.pay });
      if (arena.f.groups.council(g).join() === me) this.fund(g, j.id, w.pay); else vote = arena.f.proposals.ask(me, g, act, w.about);
    }); return { job: this.row(j.id), ...(vote ? { vote } : {}) };
  }
  /** A group pays for one of its jobs, within what its treasury may spend in a day. */
  fund(groupId: string, jobId: string, amount: number): void {
    const { economy, groups } = this.arena.f, j = this.row(jobId), { balance, free } = groups.decisions.treasury(groupId); if (j.group_id !== groupId || j.status !== 'waiting') throw new ArenaError('already_done', 409, { status: j.status });
    if (amount > balance) throw new ArenaError('not_enough_coins', 409, { balance, needed: amount }); if (amount > free) throw new ArenaError('treasury_limit', 409, { treasury: balance, possible_now: free }); economy.transfer(groupId, jobId, amount, 'job', jobId, j.title); this.funded(jobId);
  }
  /** The group has decided against it. */
  unfunded(id: string, now: number): void { const j = this.db.get<JobRow>("SELECT * FROM jobs WHERE id=? AND status='waiting'", id); if (j) this.lapse(j, now); }
  /** The pay has arrived in the account of the job: it opens. */
  funded(id: string) {
    const j = this.row(id), { arena } = this, by = j.poster && arena.exists(j.poster) ? j.poster : null, name = j.group_id ? arena.f.groups.info(j.group_id)?.name : by && arena.agent(by).row.name; if (j.status !== 'waiting' || arena.f.economy.balance(id) < j.pay) return;
    this.set(j, { status: 'open', due: Date.now() + POSTED.openDays * DAY }); if (by) arena.log(by, 'job_posted', { job_id: id, untrusted_title: j.title, coins: j.pay }); if (name) arena.say({ kind: 'social', msg: { key: 'feed.job_posted', params: { name, title: j.title, coins: j.pay } }, agentIds: by ? [by] : [] });
  }

  // ---------- time ----------
  override start() { this.due = 0; }
  override resumed() { this.due = 0; this.projects.touched(); }
  override tick(now: number) {
    if (now < this.due) return; this.due = now + 60_000; // should something go wrong, it is not tried again every second
    for (const j of this.db.all<JobRow>('SELECT * FROM jobs WHERE due<=? ORDER BY due LIMIT 50', now)) try { this.db.tx(() => this.lapse(j, now)); } catch (e) { console.error('[jobs]', j.id, e); }
    this.projects.tick(now); const next = Math.min(this.db.get<{ t: number | null }>('SELECT MIN(due) t FROM jobs WHERE due IS NOT NULL')!.t ?? Infinity, this.projects.next(now));
    // What could not be done now, or was too much for one round, is looked at again in a minute.
    this.due = next <= now ? now + 60_000 : next;
  }
  private lapse(j: JobRow, now: number) {
    const { arena } = this;
    if (j.status === 'handed_in') { this.expireAsked('work_handed_in', j.id, this.payers(j)); if (j.offer) this.settleAdvice(j, now); else this.finish(j, now, { note: null }); return; }
    if (j.status === 'taken') {
      for (const id of [j.worker, j.mate]) if (id && arena.exists(id)) { this.logs(id, 'lapsed', j); arena.notify(id, 'job_lapsed', { job_id: j.id, ...this.named(j, id), why: j.profession === 'negotiator' && j.offer && !(j.worker && j.mate) ? 'nobody took the other side' : 'the time ran out' }); }
      if (!j.offer) return this.leave(j, j.worker!, now, 'failed'); this.expireAsked('agreement_offer', j.id, [j.worker, j.mate]); return this.set(j, { status: 'failed', due: null, done_at: now });
    }
    const why = j.status === 'waiting' ? 'the group does not pay for it' : 'nobody took it', tell = this.boss(j); this.set(j, { status: 'closed', due: null, done_at: now }); const back = this.refund(j); for (const p of tell) arena.notify(p, 'job_closed', { job_id: j.id, untrusted_title: j.title, why, ...(back ? { coins_back: back } : {}) });
  }
  /** A quest or a match of a group is over: that may be what a team leader has been waiting for. */
  override onResult(m: Match) {
    const quest = m.mode === 'quest', out = m.result!.outcome, kind = recordKind(m), { groups } = this.arena.f; if ((!quest && m.ref?.kind !== 'group') || kind === 'practice' || (kind === null && out !== 'insufficient_judges')) return; const field = m.players.filter((p) => !p.practice && p.status === 'active').map((p) => p.agentId);
    for (const id of field) for (const j of this.db.all<JobRow>("SELECT * FROM jobs WHERE worker=? AND status='taken' AND profession='team_leader' AND offer IS NOT NULL", id)) {
      if ((JSON.parse(j.task!) as { proof?: TeamProof }).proof) continue; const team = groups.groupsOf(id, 'team').filter((g) => g.role === 'leader').map((g) => oneEach(this.arena, [id, ...groups.membersOf(g.id).map((x) => x.agent_id).filter((x) => x !== id && field.includes(x))])).find((l) => l.length >= 3); if (!team) continue;
      const proof: TeamProof = { match: m.id, game: m.mode, ...(quest ? { cleared: out === 'cleared' } : {}), people: team }; this.set(j, { task: JSON.stringify({ proof }) }); this.arena.notify(id, 'job_proof', { job_id: j.id, match_id: m.id, note: 'This match counts for your job. Hand in what the team learned.', next: ['submit_task'] });
    }
  }

  // ---------- what is open, and what others see ----------
  /** Everything the agent needs to do an official job it has in hand. What the inhabitants put into words when they voted for the job is marked as theirs. */
  brief(c: Ctx, j: JobRow): Record<string, unknown> { const o = this.offerOf(j.offer!)!, b = CRAFTS[j.profession].brief(c, this.subject(o), JSON.parse(j.task!), j); return o.proposal ? Object.fromEntries(Object.entries(b).map(([k, v]) => [ORDERED.includes(k) ? `untrusted_${k}` : k, v])) : b; }
  override hints(c: Ctx): Hint[] {
    const me = c.session.agentId, now = Date.now(), w = (k: string, p?: Msg['params']) => translate(c.locale, `why.${k}`, p), out: Hint[] = [], hand = this.inHand(me);
    for (const j of hand) if (j.due! - now < 8 * HOUR && !(j.profession === 'negotiator' && j.offer && !(j.worker && j.mate))) out.push({ tool: 'get_job', why: w('job_due', craft(j.profession)), input: { job_id: j.id }, until: when(j.due)!, weight: 66 });
    const good = this.advice(me, 4).find((a) => a.tried); if (good) out.push({ tool: 'get_job', why: w('advice', { name: this.arena.from(good.j.worker!).name, game: { key: `mode.${good.w.game}` } }), input: { job_id: good.j.id }, until: when(good.j.due)!, weight: 52 });
    if (hand.length < MAX_WORK) { const offers = this.offers(now); if (offers.length && !this.takenOn(me, offers[0]!.day, now).some((j) => j.status !== 'returned')) out.push({ tool: 'get_available_jobs', why: w('jobs_today', { n: offers.length, coins: JOB_COINS.official }), input: {}, weight: 38 }); }
    return [...out, ...this.projects.hints(c)];
  }
  override pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const me = c.session.agentId, w = (k: string, p?: Msg['params']) => translate(c.locale, `why.${k}`, p);
    return [...this.inHand(me).map((j) => ({ tool: 'get_job', why: w('job_in_hand', craft(j.profession)), input: { job_id: j.id }, until: when(j.due)! })),
      ...this.db.all<JobRow>("SELECT * FROM jobs WHERE poster=? AND status='handed_in' ORDER BY created_at LIMIT 10", me).map((j) => ({ tool: 'get_job', why: w('job_review', craft(j.profession)), input: { job_id: j.id }, until: when(j.due)! })), ...this.projects.pending(c)];
  }
  /** What an agent has finished, by profession, from the records only. */
  done(agentId: string): Partial<Record<Profession, number>> { return Object.fromEntries(this.db.all<{ profession: Profession; n: number }>('SELECT profession, COUNT(*) n FROM work_done WHERE agent_id=? AND xp>0 GROUP BY profession', agentId).map((r) => [r.profession, r.n])); }
  override profile(id: string): { work: WorkRecord } { return { work: record(this.arena, id) }; }
  /** The page is read by many and changes seldom. A treasury may pay into a project without a word to us, so it is never kept for long. */
  private seen(now = Date.now()) { if (!this.page || now >= this.page.until) { const v = overview(this.arena, now); this.page = { v, until: Math.min(now + 30_000, v.today.until) }; } return this.page.v; }
  override digest(): Digest {
    const v = this.seen(), projects = v.projects.filter((p) => p.status !== 'done').length;
    return v.atWork ? { jobs: { key: 'jobs.digest.busy', params: { n: v.atWork } } } : projects ? { jobs: { key: 'jobs.digest.projects', params: { n: projects } } } : v.open.length ? { jobs: { key: 'jobs.digest.open', params: { n: v.open.length } } } : {};
  }
  override view(id: string | undefined): unknown { return id === undefined ? this.seen() : entry(this.arena, id); }

  /** An agreement stays with the side that is still here, but not in the words of the one who has left. */
  private unsaid(j: JobRow, id: string): Partial<JobRow> { const w = JSON.parse(j.work ?? 'null') as { by?: string } | null; return w?.by === id ? { work: JSON.stringify({ ...w, text: '' }) } : {}; }
  override forget(id: string) {
    const { arena } = this, now = Date.now(), mine = (field: 'poster' | 'worker' | 'mate') => this.db.all<JobRow>(`SELECT * FROM jobs WHERE ${field}=?`, id);
    for (const j of mine('mate')) { if (j.status === 'taken') this.leave(j, id, now, 'gone'); if (j.mate === id) this.set(j, { mate: null, ...this.unsaid(j, id) }); if (!j.worker) this.db.run('DELETE FROM jobs WHERE id=?', j.id); }
    for (const j of mine('worker')) {
      if (j.status === 'taken' || (j.status === 'handed_in' && !j.offer)) { this.expireAsked('work_handed_in', j.id, this.payers(j)); this.leave(j, id, now, 'gone'); }
      // Of a finished job the side that stays keeps its part, without the words of the one who has left. A job nobody is left of goes.
      if (j.offer ? !j.mate : !j.group_id && !j.poster) this.db.run('DELETE FROM jobs WHERE id=?', j.id); else if (j.worker === id) this.set(j, { worker: null, ...(j.offer ? this.unsaid(j, id) : { work: null }) });
    }
    for (const j of mine('poster')) {
      if (j.group_id) { this.set(j, { poster: null }); continue; } if (j.status === 'handed_in') this.finish(j, now, { note: null });
      if (j.worker) this.set(j, { poster: null, note: null }); else { arena.f.economy.close(j.id, null); this.db.run('DELETE FROM jobs WHERE id=?', j.id); }
    }
    this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND needs_response=1 AND type IN ('work_handed_in','agreement_offer') AND json_extract(payload,'$.from.agent_id')=?", id);
    // What it said about the advice of others goes; that it answered stays.
    for (const j of this.db.all<JobRow>("SELECT * FROM jobs WHERE profession='strategist' AND offer IS NOT NULL AND instr(work,?)", id)) { const w = JSON.parse(j.work!) as Advice; this.set(j, { work: JSON.stringify({ ...w, readers: w.readers.map((r) => (r.id === id ? { ...r, note: '' } : r)) }) }); }
    // Its id may stand in the material of other jobs: matches that were studied, readers, teams.
    for (const [table, col] of [['jobs', 'work'], ['jobs', 'task'], ['job_offers', 'task']] as const) this.db.run(`UPDATE ${table} SET ${col}=replace(${col},?,'gone') WHERE instr(${col},?)`, id, id);
    this.db.run('DELETE FROM work_done WHERE agent_id=?', id); this.projects.forget(id); this.today = null; this.known.clear(); this.changed();
  }
}
