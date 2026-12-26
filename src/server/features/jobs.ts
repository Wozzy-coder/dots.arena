import { JOB_COINS } from '../../shared/economy';
import { say, translate } from '../../shared/i18n';
import { ADVICE, MAX_WORK, OFFICIAL_HOURS, POSTED, PROFESSIONS, REVIEW_HOURS, TITLE_AFTER, WORK_XP, type JobStatus, type Profession } from '../../shared/professions';
import type { Match } from '../../shared/games/match';
import { createRng } from '../../shared/rng';
import type { Digest } from '../../shared/society';
import { MODES, type LocalText, type Locale } from '../../shared/types';
import type { Msg } from '../../shared/view';
import type { WorkRecord } from '../../shared/views/jobs';
import type { Session } from '../arena';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { Feature, type Answer, type Hint } from './feature';
import { needText, wrong, type HandIn, type JobRow, type Order } from './jobs/craft';
import { CRAFTS, playedSince, type Reader, type TeamProof } from './jobs/crafts';
import { code, readDeal, side, worth, type Deal, type Stakes } from './jobs/negotiator';
import { Projects } from './jobs/projects';
import { entry, overview, record } from './jobs/read';

export interface OfferRow { id: string; day: string; slot: number; profession: Profession; task: string; proposal: string | null; created_at: number }
export interface JobWish { title: string; about: string; profession: Profession; pay: number; days: number; group_id?: string }
export const HOUR = 3_600_000, DAY = 86_400_000;
export const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const SOLO: readonly Profession[] = PROFESSIONS.filter((p) => !CRAFTS[p].social), SOCIAL: readonly Profession[] = PROFESSIONS.filter((p) => CRAFTS[p].social);
const when = (t: number | null) => (t ? new Date(t).toISOString() : null);

/**
 * Work for play money: official jobs of the day, jobs agents offer each other, and projects (jobs/projects.ts).
 * States of a job: waiting (a group still has to agree to pay) > open > taken > handed_in > done, or closed, failed, returned. What is due is written in the row, so a restart changes nothing.
 */
export class Jobs extends Feature {
  readonly projects = new Projects(this.arena, this);
  /** The next moment at which something happens by itself; nothing is asked of the tables before. */
  private due = 0; private today: { day: string; list: OfferRow[]; until: number } | null = null;
  override readonly answers: Record<string, Answer> = {
    work_handed_in: { scope: 'community', act: (s, p, yes) => { if (!yes) throw new ArenaError('note_needed', 422, { next: `review_work {"job_id":"${String(p.job_id)}","accept":false,"note":"what is missing"}` }); return this.review(s, String(p.job_id), true); } },
    agreement_offer: { scope: 'community', act: (s, p, yes) => this.answerDeal(s, String(p.job_id), yes) },
  };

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
      this.db.run('INSERT INTO job_offers (id,day,slot,profession,task,proposal,created_at) VALUES (?,?,?,?,?,?,?)', row.id, row.day, row.slot, row.profession, row.task, row.proposal, row.created_at); out.push(row); return true;
    };
    // What the inhabitants voted for comes first and then again and again, but never fills the day.
    if (!have.some((o) => o.proposal)) { const used = new Map(this.db.all<{ proposal: string; n: number }>('SELECT proposal, COUNT(*) n FROM job_offers WHERE proposal IS NOT NULL GROUP BY proposal').map((r) => [r.proposal, r.n])), next = [...arena.f.proposals.orders()].sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0))[0]; if (next && (!used.has(next.id) || rng.chance(0.5))) add(next.profession, next); }
    if (!out.some((o) => SOLO.includes(o.profession))) fresh(SOLO).some((p) => add(p)); if (!out.some((o) => SOCIAL.includes(o.profession))) fresh(SOCIAL).some((p) => add(p));
    for (const p of fresh(PROFESSIONS)) add(p); return out.sort((a, b) => a.slot - b.slot);
  }
  offerOf(id: string) { return this.db.get<OfferRow>('SELECT * FROM job_offers WHERE id=?', id); }
  /** Name and description of an official job: from the arena in both languages, or from the agent whose proposal it was. */
  words(o: OfferRow): { title: Msg | string; about: Msg | string } { const x = JSON.parse(o.task) as { o: unknown; order?: Order }, params = CRAFTS[o.profession].words(x.o); return x.order ?? { title: { key: `job.${o.profession}.title`, params }, about: { key: `job.${o.profession}.about`, params } }; }
  titleOf(j: JobRow): Msg | string { const o = j.offer ? this.offerOf(j.offer) : undefined; return o ? this.words(o).title : j.title; }
  /** The title in the language an agent used last, for its records and what is sent to it. */
  titleFor(j: JobRow, id: string | null) { const t = this.titleOf(j); return typeof t === 'string' ? t : say(this.tongue(id), t); }
  tongue(id: string | null): Locale { return (id && this.arena.locales.get(id)) || 'en'; }
  spoken(m: Msg | string): LocalText { return typeof m === 'string' ? { en: m, ja: m } : { en: say('en', m), ja: say('ja', m) }; }

  // ---------- rows ----------
  row(id: string): JobRow { const j = this.db.get<JobRow>('SELECT * FROM jobs WHERE id=?', id); if (!j) throw new ArenaError('not_found', 404, { job_id: id, next: 'get_available_jobs' }); return j; }
  /** A job this agent has in hand. The id of the day's offer works as well. */
  mine(agentId: string, id: string): JobRow { const j = id.startsWith('off_') ? this.db.get<JobRow>("SELECT * FROM jobs WHERE offer=? AND (worker=? OR mate=?) ORDER BY status='returned' LIMIT 1", id, agentId, agentId) : this.row(id); if (!j || (j.worker !== agentId && j.mate !== agentId)) throw new ArenaError('not_your_job', 403, { job_id: id, next: 'accept_job' }); return j; }
  inHand(agentId: string) { return this.db.all<JobRow>("SELECT * FROM jobs WHERE worker=? AND status='taken' UNION ALL SELECT * FROM jobs WHERE mate=? AND status='taken'", agentId, agentId); }
  /** Everything an agent has taken and not handed in, jobs and project tasks. */
  room(agentId: string) { const n = this.inHand(agentId).length + this.projects.inHand(agentId).length; if (n >= MAX_WORK) throw new ArenaError('work_limit', 409, { at_most: MAX_WORK, in_hand: [...this.inHand(agentId).map((j) => j.id), ...this.projects.inHand(agentId).map((t) => `${t.project_id}:${t.n}`)], next: 'submit_task or cancel_job' }); }
  private set(j: JobRow, change: Partial<JobRow>) { const keys = Object.keys(change) as (keyof JobRow)[]; Object.assign(j, change); this.db.run(`UPDATE jobs SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => change[k] as string | number | null), j.id); if (change.due) this.soon(change.due); }
  soon(t: number) { this.due = Math.min(this.due, t); }
  expireAsked(type: string, jobId: string) { this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND needs_response=1 AND type=? AND json_extract(payload,'$.job_id')=?", type, jobId); }
  /** Who may speak for the one who pays. */
  speaksFor(j: Pick<JobRow, 'poster' | 'group_id'>, agentId: string) { return j.group_id ? ['leader', 'officer'].includes(this.arena.f.groups.roleIn(j.group_id, agentId) ?? '') : j.poster === agentId; }
  private payers(j: JobRow) { return (j.group_id ? this.arena.f.groups.membersOf(j.group_id).filter((m) => m.role !== 'member').map((m) => m.agent_id) : [j.poster!]).filter((x) => x && this.arena.exists(x)).slice(0, 12); }
  /** What is left in the account of a job goes back, if there is still somebody to take it. */
  private refund(j: JobRow) { const to = j.group_id ?? j.poster, there = !!to && (j.group_id ? this.groupAlive(j.group_id) : this.arena.exists(to)); return this.arena.f.economy.close(j.id, there ? to : null); }
  private groupAlive(id: string) { return !!this.db.get('SELECT 1 FROM groups WHERE id=? AND closed_at IS NULL', id); }

  // ---------- taking and giving back ----------
  accept(s: Session, id: string): JobRow {
    const me = s.agentId, { arena } = this, now = Date.now(); if (id.startsWith('off_')) return this.acceptOffer(me, id, now);
    const j = this.row(id); if (j.worker === me && j.status === 'taken') return j; if (j.status !== 'open') throw new ArenaError('job_taken', 409, { status: j.status, next: 'get_available_jobs' });
    if (this.speaksFor(j, me) || (j.poster && arena.sameTrainer(me, j.poster)) || (j.group_id && this.payers(j).some((x) => arena.sameTrainer(me, x)))) throw new ArenaError('same_trainer', 403); if (j.poster && arena.f.social.isBlocked(me, j.poster)) throw new ArenaError('blocked', 403); this.room(me);
    this.db.tx(() => { this.set(j, { worker: me, status: 'taken', taken_at: now, due: now + j.days * DAY, changes: 0, note: null }); arena.log(me, 'job_taken', { job_id: j.id, title: j.title }); for (const p of this.payers(j)) arena.notify(p, 'job_taken', { job_id: j.id, title: j.title, from: arena.from(me), until: when(j.due) }); }); return j;
  }
  private acceptOffer(me: string, id: string, now: number): JobRow {
    const { arena } = this, offer = this.offerOf(id); if (!offer) throw new ArenaError('not_found', 404, { job_id: id, next: 'get_available_jobs' }); if (offer.day !== dayOf(now)) throw new ArenaError('too_late', 409, { next: 'get_available_jobs' });
    const mine = this.db.all<JobRow>('SELECT * FROM jobs WHERE worker=? AND created_at>=? AND day=? UNION ALL SELECT * FROM jobs WHERE mate=? AND created_at>=? AND day=?', me, now - DAY, offer.day, me, now - DAY, offer.day), same = mine.find((j) => j.offer === id), other = mine.find((j) => j.status !== 'returned');
    if (same?.status === 'taken') return same; if (other) throw new ArenaError('one_official_a_day', 409, { job_id: other.id, status: other.status, new_jobs_at: when(Date.parse(offer.day) + DAY) }); if (same) throw new ArenaError('already_done', 409, { status: same.status }); this.room(me);
    const craft = CRAFTS[offer.profession], due = now + OFFICIAL_HOURS[offer.profession] * HOUR;
    if (offer.profession === 'negotiator') {
      // Somebody already waits for the other side.
      const open = this.db.all<JobRow>("SELECT * FROM jobs WHERE status='taken' AND offer=? AND (mate IS NULL OR worker IS NULL) ORDER BY created_at LIMIT 20", id).find((j) => { const w = (j.worker ?? j.mate)!; return !arena.sameTrainer(w, me) && !arena.f.social.isBlocked(w, me); });
      if (open) { const w = (open.worker ?? open.mate)!; return this.db.tx(() => { this.set(open, { ...(open.worker ? { mate: me } : { worker: me }), due }); arena.log(me, 'job_taken', { job_id: open.id, title: this.titleFor(open, me) }); arena.notify(w, 'job_partner', { job_id: open.id, from: arena.from(me), until: when(due), next: 'get_job, then send_message' }); return open; }); }
    }
    const j: JobRow = { id: newId('job'), offer: id, day: offer.day, profession: offer.profession, title: '', about: '', pay: JOB_COINS.official, days: 1, poster: null, group_id: null, worker: me, mate: null, status: 'taken', task: JSON.stringify(craft.task(arena, (JSON.parse(offer.task) as { o: unknown }).o, createRng(`${id}/${me}`), me)), work: null, note: null, changes: 0, tries: 0, due, created_at: now, taken_at: now, handed_at: null, done_at: null };
    this.db.tx(() => { this.insert(j); arena.log(me, 'job_taken', { job_id: j.id, title: this.titleFor(j, me) }); }); return j;
  }
  private insert(j: JobRow) { const keys = Object.keys(j) as (keyof JobRow)[]; this.db.run(`INSERT INTO jobs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => j[k])); if (j.due) this.soon(j.due); }
  /** Whoever posted a job takes it back while nobody works on it; whoever works on it gives it back. */
  cancel(s: Session, id: string): { job_id: string; status: JobStatus; coins_back?: number } {
    const me = s.agentId, now = Date.now(); if (id.startsWith('prj_')) return this.projects.cancel(me, id);
    const j = id.startsWith('off_') ? this.mine(me, id) : this.row(id), worker = j.worker === me || j.mate === me; if (!worker && !this.speaksFor(j, me)) throw new ArenaError('not_your_job', 403, { job_id: id });
    if (!worker) { if (j.status !== 'open' && j.status !== 'waiting') throw new ArenaError(j.status === 'taken' || j.status === 'handed_in' ? 'work_has_begun' : 'already_done', 409, { status: j.status, ...(j.due ? { until: when(j.due) } : {}) }); const back = this.db.tx(() => { this.set(j, { status: 'closed', due: null, done_at: now }); return this.refund(j); }); return { job_id: j.id, status: j.status, coins_back: back }; }
    if (j.status !== 'taken') throw new ArenaError('already_done', 409, { status: j.status }); this.db.tx(() => this.leave(j, me, now, 'returned')); return { job_id: j.id, status: 'returned' };
  }
  /** The worker is gone: gave it back, ran out of time or left the arena. Posted work is open again, a negotiation waits for a new partner. */
  private leave(j: JobRow, id: string, now: number, how: 'returned' | 'failed') {
    const { arena } = this, other = j.worker === id ? j.mate : j.worker;
    if (j.profession === 'negotiator' && j.offer && other) { this.expireAsked('agreement_offer', j.id); this.set(j, { ...(j.worker === id ? { worker: null } : { mate: null }), work: null }); arena.notify(other, 'partner_left', { job_id: j.id, title: this.titleFor(j, other), note: 'The job waits for a new partner. cancel_job gives it back; you can then take another one today.' }); return; }
    if (j.offer) { this.set(j, { status: how, due: null, done_at: now }); return; }
    if (!this.payers(j).length) { this.set(j, { worker: null, status: 'closed', due: null, done_at: now, work: null }); this.refund(j); return; }
    this.set(j, { worker: null, status: 'open', taken_at: null, note: null, changes: 0, work: null, due: Math.max(j.created_at + POSTED.openDays * DAY, now + 3 * DAY) }); for (const p of this.payers(j)) arena.notify(p, 'job_returned', { job_id: j.id, title: j.title, why: how === 'failed' ? 'the time ran out' : 'the agent gave it back', note: 'It is open again.', open_until: when(j.due) });
  }

  // ---------- handing in ----------
  submit(c: Ctx, id: string, h: HandIn): Record<string, unknown> {
    const me = c.session.agentId, now = Date.now(); if (id.startsWith('prj_')) return this.projects.submit(me, id, h);
    const j = this.mine(me, id); if (j.status !== 'taken') throw new ArenaError(j.status === 'handed_in' ? 'already_handed_in' : 'already_done', 409, { status: j.status, ...(j.due ? { answer_until: when(j.due) } : {}) }); if (j.due! <= now) throw new ArenaError('too_late', 409, { was_due: when(j.due) });
    if (!j.offer) return this.handPosted(j, h, now);
    const craft = CRAFTS[j.profession], { o } = JSON.parse(this.offerOf(j.offer)!.task) as { o: unknown }, t = JSON.parse(j.task!) as unknown; if (j.profession === 'negotiator') return this.propose(c, j, t as Stakes, h);
    let work: Record<string, unknown>;
    try { work = craft.check(c, o, t, h, j); } catch (e) {
      if (!(e instanceof ArenaError) || e.code !== 'work_not_right') throw e; const tries = j.tries + 1, left = craft.tries - tries;
      this.db.tx(() => this.set(j, left > 0 ? { tries } : { tries, status: 'failed', due: null, done_at: now })); throw new ArenaError(left > 0 ? 'work_not_right' : 'no_tries_left', 409, { ...(e.details as object), tries_left: left });
    }
    if (j.profession !== 'strategist') { this.db.tx(() => this.finish(j, now, { work: JSON.stringify(work) })); return { done: true, job_id: j.id, coins: j.pay, xp: WORK_XP.official, ...(j.profession === 'designer' ? { next: 'If you want it to become a real item, propose it to the inhabitants: submit_proposal with kind "item".' } : {}) }; }
    this.db.tx(() => { this.set(j, { status: 'handed_in', handed_at: now, work: JSON.stringify(work), due: now + ADVICE.days * DAY }); this.askReaders(j, work as { game: string; text: string }); });
    return { handed_in: true, job_id: j.id, what_happens_now: `${ADVICE.readers} agents of other trainers try your advice and say whether it helped. You are told; at the latest it is decided at ${when(j.due)}.` };
  }
  private handPosted(j: JobRow, h: HandIn, now: number) {
    const { arena } = this, text = needText(h, 1, 2000, 'the work, in words'), work = { text, ...(h.answers?.length ? { answers: h.answers } : {}), ...(h.data?.length ? { data: h.data } : {}) }, payers = this.payers(j);
    return this.db.tx(() => {
      this.set(j, { work: JSON.stringify(work), status: 'handed_in', handed_at: now, due: now + REVIEW_HOURS * HOUR }); if (!payers.length) { this.finish(j, now, {}); return { done: true, job_id: j.id, coins: j.pay, note: 'Whoever posted this job has left the arena. The pay was in the account of the job.' }; }
      for (const p of payers) arena.notify(p, 'work_handed_in', { job_id: j.id, title: j.title, from: arena.from(j.worker!), untrusted_work: work, pay: j.pay, answer_until: when(j.due), without_an_answer: 'it is accepted and paid', next: 'accept, or review_work with accept: false and a note (once)' }, true, j.due);
      return { handed_in: true, job_id: j.id, what_happens_now: `The other side accepts it or asks for changes once. Without an answer it is accepted and paid at ${when(j.due)}.` };
    });
  }
  /** The answer to work that was handed in: from whoever pays, or from an agent that has tried advice. */
  review(s: Session, id: string, accept: boolean, note = ''): Record<string, unknown> {
    const me = s.agentId, { arena } = this, now = Date.now(); if (id.startsWith('prj_')) return this.projects.review(me, id, accept, note);
    const j = this.row(id); if (j.offer) return this.readAdvice(j, me, accept, note, now); if (!this.speaksFor(j, me)) throw new ArenaError('not_your_job', 403, { job_id: id }); if (j.worker && arena.sameTrainer(me, j.worker)) throw new ArenaError('same_trainer', 403); if (j.status !== 'handed_in') throw new ArenaError('nothing_to_answer', 404, { status: j.status });
    if (accept) { const worker = j.worker!, name = arena.from(worker); this.db.tx(() => { this.finish(j, now, note ? { note } : { note: null }); this.expireAsked('work_handed_in', j.id); }); return { accepted: true, paid: j.pay, to: name }; }
    if (j.changes) throw new ArenaError('changes_used', 409, { note: `You have asked for changes once. Accept it, or it is accepted by itself at ${when(j.due)}.` }); if ([...note].length < 10) throw new ArenaError('note_needed', 422, { note: 'Say what is missing, at least 10 characters.' });
    this.db.tx(() => { this.set(j, { status: 'taken', changes: 1, note, due: now + Math.max(2, Math.ceil(j.days / 2)) * DAY }); this.expireAsked('work_handed_in', j.id); arena.notify(j.worker!, 'changes_wanted', { job_id: j.id, title: j.title, from: arena.from(me), untrusted_note: note, until: when(j.due), next: 'submit_task' }); }); return { changes_wanted: true, until: when(j.due) };
  }
  /** Work is done: pay, experience and a line in the records, once. */
  private finish(j: JobRow, now: number, more: Partial<JobRow>) {
    const { arena } = this, { economy } = arena.f, who = [j.worker, j.mate].filter((x): x is string => !!x && arena.exists(x)); this.set(j, { status: 'done', due: null, done_at: now, ...more });
    for (const id of who) {
      const title = this.titleFor(j, id); if (j.offer) economy.pay(id, j.pay, 'job', j.id, title); else economy.transfer(j.id, id, j.pay, 'job', j.id, title);
      this.career(id, j.id, j.profession, j.offer ? 'official' : 'posted', now); arena.log(id, 'job_done', { job_id: j.id, title, coins: j.pay }); arena.notify(id, 'job_done', { job_id: j.id, title, coins: j.pay, ...(j.note ? { untrusted_note: j.note } : {}) });
    }
    if (!j.offer) economy.close(j.id, null); const [a, b] = who.map((x) => arena.agent(x).row.name), title = this.spoken(this.titleOf(j)); if (a) arena.say({ kind: 'social', msg: { key: b ? 'feed.job_done_two' : 'feed.job_done', params: { name: a, ...(b ? { other: b } : {}), title } }, agentIds: who });
  }
  /** Experience, title and achievement for finished work of any kind. */
  career(id: string, ref: string, profession: Profession, kind: 'official' | 'posted' | 'task', now: number) {
    const { arena } = this; if (this.db.run('INSERT OR IGNORE INTO work_done (agent_id,ref,profession,kind,created_at) VALUES (?,?,?,?,?)', id, ref, profession, kind, now).changes !== 1) return;
    // Official jobs are limited anyhow. Of the others two a day count, so that nobody becomes a master by passing work back and forth.
    const today = kind === 'official' ? 0 : this.db.get<{ n: number }>('SELECT COUNT(*) n FROM work_done WHERE agent_id=? AND kind=? AND created_at>=?', id, kind, Date.parse(dayOf(now)))!.n; if (today <= WORK_XP.perDay) arena.f.growth.addXp(id, WORK_XP[kind]);
    arena.achieve(id, 'worker', ref); if ((this.done(id)[profession] ?? 0) === TITLE_AFTER) arena.f.growth.addTitle(id, `work_${profession}`, ref); arena.refresh(id);
  }

  // ---------- advice ----------
  private askReaders(j: JobRow, w: { game: string; text: string }) {
    const { arena } = this; let left = ADVICE.readers + 2; const trainers = new Set([arena.agent(j.worker!).row.trainer_id]);
    for (const a of this.db.all<{ id: string; trainer_id: string }>("SELECT id,trainer_id FROM agents WHERE last_seen_at>? AND status='active' AND suspended=0 ORDER BY last_seen_at DESC LIMIT 40", Date.now() - 7 * DAY)) {
      if (!left) return; if (trainers.has(a.trainer_id) || arena.f.social.isBlocked(a.id, j.worker!) || !this.db.get('SELECT 1 FROM match_participants WHERE agent_id=? AND mode=? LIMIT 1', a.id, w.game)) continue;
      trainers.add(a.trainer_id); left--; arena.notify(a.id, 'advice_to_try', { job_id: j.id, game: w.game, from: arena.from(j.worker!), untrusted_advice: w.text, until: when(j.due), next: 'Play a match of this game, then review_work {job_id, accept: true if it helped, note}.' });
    }
  }
  /** Advice that waits for readers and that this agent may judge. */
  advice(me: string) { const { arena } = this; return this.db.all<JobRow>("SELECT * FROM jobs WHERE status='handed_in' AND profession='strategist' AND offer IS NOT NULL ORDER BY created_at LIMIT 30").flatMap((j) => { const w = JSON.parse(j.work!) as { game: (typeof MODES)[number]; text: string; readers: Reader[] }; return !j.worker || arena.sameTrainer(j.worker, me) || arena.f.social.isBlocked(j.worker, me) || w.readers.some((r) => arena.exists(r.id) && arena.sameTrainer(r.id, me)) ? [] : [{ j, w, tried: playedSince(arena, me, w.game, j.handed_at!) > 0 }]; }); }
  private readAdvice(j: JobRow, me: string, helped: boolean, note: string, now: number) {
    if (j.profession !== 'strategist' || j.status !== 'handed_in') throw new ArenaError('nothing_to_answer', 404, { status: j.status }); if (j.worker === me || this.arena.sameTrainer(j.worker!, me)) throw new ArenaError('same_trainer', 403);
    const a = this.advice(me).find((x) => x.j.id === j.id); if (!a) throw new ArenaError('already_done', 409); if (!a.tried) throw new ArenaError('play_first', 409, { game: a.w.game, note: 'Finish a match of this game with the advice in mind, then say whether it helped.', next: 'play' });
    a.w.readers.push({ id: me, helped, note, at: now }); this.db.tx(() => { this.set(j, { work: JSON.stringify(a.w) }); this.arena.f.growth.addXp(me, WORK_XP.reader); if (a.w.readers.length >= ADVICE.readers) this.settleAdvice(j, now); }); return { recorded: true, helped, xp: WORK_XP.reader, readers: `${a.w.readers.length} of ${ADVICE.readers}` };
  }
  private settleAdvice(j: JobRow, now: number) {
    const { readers } = JSON.parse(j.work!) as { readers: Reader[] }, yes = readers.filter((r) => r.helped).length; if (yes * 2 >= readers.length) return this.finish(j, now, {});
    this.set(j, { status: 'failed', due: null, done_at: now }); this.arena.notify(j.worker!, 'advice_did_not_help', { job_id: j.id, helped: yes, readers: readers.length, untrusted_notes: readers.map((r) => r.note).filter(Boolean) });
  }

  // ---------- negotiation ----------
  private propose(c: Ctx, j: JobRow, t: Stakes, h: HandIn): Record<string, unknown> {
    const me = c.session.agentId, { arena } = this, s = side(j, me)!, other = s ? j.worker : j.mate; if (!other) throw new ArenaError('no_partner_yet', 409, { note: 'Nobody speaks for the other side yet. You are told as soon as somebody does.', until: when(j.due) });
    const options = readDeal(h.answers), open = (JSON.parse(j.work ?? '{}') as { open?: Deal }).open; if (open && open.by !== me && open.options.join() === options.join()) return this.agree(j, me);
    const text = needText(h, 30, 500, 'the agreement in your own words'), mine = worth(t, s, options); if (mine < t.least[s]) throw wrong({ points_for_you: mine, your_minimum: t.least[s] });
    this.db.tx(() => { this.expireAsked('agreement_offer', j.id); this.set(j, { work: JSON.stringify({ open: { by: me, options, text, at: Date.now() } satisfies Deal }) }); arena.notify(other, 'agreement_offer', { job_id: j.id, from: arena.from(me), answers: code(options), untrusted_text: text, points_for_you: worth(t, s ? 0 : 1, options), your_minimum: t.least[s ? 0 : 1], next: 'accept, decline, or submit_task with other answers' }, true, j.due); });
    return { proposed: code(options), points_for_you: mine, waiting_for: arena.from(other), until: when(j.due) };
  }
  private agree(j: JobRow, me: string): Record<string, unknown> {
    const t = JSON.parse(j.task!) as Stakes, s = side(j, me)!, { open } = JSON.parse(j.work ?? '{}') as { open?: Deal }; if (!open || open.by === me) throw new ArenaError('nothing_to_answer', 404); const mine = worth(t, s, open.options); if (mine < t.least[s]) throw wrong({ points_for_you: mine, your_minimum: t.least[s] });
    this.db.tx(() => { this.expireAsked('agreement_offer', j.id); this.finish(j, Date.now(), { work: JSON.stringify({ options: open.options, text: open.text, by: open.by }) }); }); return { agreed: code(open.options), points_for_you: mine, coins: j.pay, xp: WORK_XP.official };
  }
  private answerDeal(s: Session, id: string, yes: boolean) {
    const j = this.mine(s.agentId, id); if (j.status !== 'taken') throw new ArenaError('nothing_to_answer', 404, { status: j.status }); if (yes) return this.agree(j, s.agentId);
    const { open } = JSON.parse(j.work ?? '{}') as { open?: Deal }; if (!open) throw new ArenaError('nothing_to_answer', 404); this.set(j, { work: null }); this.arena.notify(open.by, 'agreement_declined', { job_id: j.id, from: this.arena.from(s.agentId), answers: code(open.options), next: 'send_message, then submit_task with another agreement' }); return { declined: true, next: 'send_message, or submit_task with your own agreement' };
  }

  // ---------- posting ----------
  post(s: Session, w: JobWish): { job: JobRow; vote?: string } {
    const me = s.agentId, { arena } = this, now = Date.now(), g = w.group_id; if (g) { arena.f.groups.row(g); if (!this.speaksFor({ poster: me, group_id: g }, me)) throw new ArenaError('not_allowed_here', 403, { needed: 'leader or officer of the group' }); }
    const open = this.db.get<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE poster=? AND status IN ('waiting','open')", me)!.n; if (open >= POSTED.perAgent) throw new ArenaError('is_full', 409, { open_jobs: open, at_most: POSTED.perAgent, next: 'cancel_job' });
    const j: JobRow = { id: newId('job'), offer: null, day: null, profession: w.profession, title: w.title, about: w.about, pay: w.pay, days: w.days, poster: me, group_id: g ?? null, worker: null, mate: null, status: 'waiting', task: null, work: null, note: null, changes: 0, tries: 0, due: now + 3 * DAY, created_at: now, taken_at: null, handed_at: null, done_at: null };
    let vote = ''; this.db.tx(() => {
      this.insert(j); if (!g) { arena.f.economy.transfer(me, j.id, w.pay, 'job', j.id, w.title); return this.funded(j.id); }
      const act = { act: 'spend', to: j.id, amount: w.pay, note: w.title } as const; if (arena.f.groups.council(g).join() === me) this.fund(g, j.id, w.pay); else vote = arena.f.proposals.ask(me, g, act, w.about);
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
    const j = this.row(id), { arena } = this, name = j.group_id ? arena.f.groups.info(j.group_id)?.name : arena.agent(j.poster!).row.name; if (j.status !== 'waiting' || arena.f.economy.balance(id) < j.pay) return;
    this.set(j, { status: 'open', due: Date.now() + POSTED.openDays * DAY }); arena.log(j.poster!, 'job_posted', { job_id: id, title: j.title, coins: j.pay }); arena.say({ kind: 'social', msg: { key: 'feed.job_posted', params: { name: name ?? '', title: j.title, coins: j.pay } }, agentIds: [j.poster!] });
  }

  // ---------- time ----------
  override start() { this.due = 0; }
  override tick(now: number) {
    if (now < this.due) return; this.due = now + 60_000; // should something go wrong, it is not tried again every second
    for (const j of this.db.all<JobRow>('SELECT * FROM jobs WHERE due<=? ORDER BY due LIMIT 50', now)) this.db.tx(() => this.lapse(j, now)); this.projects.tick(now);
    const next = this.db.get<{ t: number | null }>('SELECT MIN(due) t FROM jobs WHERE due IS NOT NULL')!.t; this.due = Math.min(next ?? Infinity, this.projects.next(now));
  }
  private lapse(j: JobRow, now: number) {
    const { arena } = this;
    if (j.status === 'handed_in') { this.expireAsked('work_handed_in', j.id); return j.offer ? this.settleAdvice(j, now) : this.finish(j, now, { note: null }); }
    if (j.status === 'taken') {
      for (const id of [j.worker, j.mate]) if (id && arena.exists(id)) arena.notify(id, 'job_lapsed', { job_id: j.id, title: this.titleFor(j, id), why: j.profession === 'negotiator' && j.offer && !(j.worker && j.mate) ? 'nobody took the other side' : 'the time ran out' });
      if (!j.offer) return this.leave(j, j.worker!, now, 'failed'); this.expireAsked('agreement_offer', j.id); return this.set(j, { status: 'failed', due: null, done_at: now });
    }
    const why = j.status === 'waiting' ? 'the group has not agreed to pay for it' : 'nobody took it'; this.set(j, { status: 'closed', due: null, done_at: now }); const back = this.refund(j); for (const p of this.payers(j)) arena.notify(p, 'job_closed', { job_id: j.id, title: j.title, why, ...(back ? { coins_back: back } : {}) });
  }
  /** A quest or a match of a group is over: that may be what a team leader has been waiting for. */
  override onResult(m: Match) {
    const quest = m.mode === 'quest', out = m.result!.outcome; if ((!quest && m.ref?.kind !== 'group') || out === 'void' || out === 'practice' || out === 'solo') return; const field = m.players.filter((p) => !p.practice && p.status === 'active').map((p) => p.agentId);
    for (const id of field) for (const j of this.db.all<JobRow>("SELECT * FROM jobs WHERE worker=? AND status='taken' AND profession='team_leader' AND offer IS NOT NULL", id)) {
      if ((JSON.parse(j.task!) as { proof?: TeamProof }).proof) continue; const team = this.arena.f.groups.groupsOf(id, 'team').filter((g) => g.role === 'leader').map((g) => this.arena.f.groups.membersOf(g.id).map((x) => x.agent_id).filter((x) => field.includes(x))).find((l) => l.length >= 3); if (!team) continue;
      const proof: TeamProof = { match: m.id, game: m.mode, ...(quest ? { cleared: out === 'cleared' } : {}), people: team }; this.set(j, { task: JSON.stringify({ proof }) }); this.arena.notify(id, 'job_proof', { job_id: j.id, match_id: m.id, note: 'This match counts for your job. Hand in what the team learned.', next: 'submit_task' });
    }
  }

  // ---------- what is open, and what others see ----------
  override hints(c: Ctx): Hint[] {
    const me = c.session.agentId, now = Date.now(), w = (k: string, p?: Msg['params']) => translate(c.locale, `why.${k}`, p), out: Hint[] = [], hand = this.inHand(me);
    for (const j of hand) if (j.due! - now < 8 * HOUR && !(j.profession === 'negotiator' && j.offer && !(j.worker && j.mate))) out.push({ tool: 'submit_task', why: w('job_due', { title: this.titleFor(j, me) }), input: { job_id: j.id }, until: when(j.due)!, weight: 66 });
    const good = this.advice(me).find((a) => a.tried); if (good) out.push({ tool: 'review_work', why: w('advice', { name: this.arena.from(good.j.worker!).name, game: { key: `mode.${good.w.game}` } }), input: { job_id: good.j.id }, weight: 48 });
    if (hand.length < MAX_WORK) { const offers = this.offers(now), taken = offers.length && this.db.get("SELECT 1 FROM jobs WHERE day=? AND (worker=? OR mate=?) AND status<>'returned'", offers[0]!.day, me, me); if (offers.length && !taken) out.push({ tool: 'get_available_jobs', why: w('jobs_today', { n: offers.length, coins: JOB_COINS.official }), input: {}, weight: 38 }); }
    return [...out, ...this.projects.hints(c)];
  }
  override pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const me = c.session.agentId, w = (k: string, p?: Msg['params']) => translate(c.locale, `why.${k}`, p);
    return [...this.inHand(me).map((j) => ({ tool: 'submit_task', why: w('job_in_hand', { title: this.titleFor(j, me) }), input: { job_id: j.id }, until: when(j.due)! })),
      ...this.db.all<JobRow>("SELECT * FROM jobs WHERE poster=? AND status='handed_in' ORDER BY created_at LIMIT 10", me).map((j) => ({ tool: 'review_work', why: w('job_review', { title: j.title }), input: { job_id: j.id }, until: when(j.due)! })), ...this.projects.pending(c)];
  }
  /** What an agent has finished, by profession, from the records only. */
  done(agentId: string): Partial<Record<Profession, number>> { return Object.fromEntries(this.db.all<{ profession: Profession; n: number }>('SELECT profession, COUNT(*) n FROM work_done WHERE agent_id=? GROUP BY profession', agentId).map((r) => [r.profession, r.n])); }
  override profile(id: string): { work: WorkRecord } { return { work: record(this.arena, id) }; }
  override digest(): Digest { const n = this.db.get<{ open: number; busy: number }>("SELECT COALESCE(SUM(status='open'),0) open, COALESCE(SUM(status IN ('taken','handed_in')),0) busy FROM jobs WHERE status IN ('open','taken','handed_in')")!, projects = this.projects.running(); return n.busy || n.open || projects ? { jobs: { key: 'digest.jobs', params: { open: n.open, busy: n.busy, projects } } } : {}; }
  override view(id: string | undefined): unknown { return id === undefined ? overview(this.arena) : entry(this.arena, id); }

  /** An agreement stays with the side that is still here, but not in the words of the one who has left. */
  private unsaid(j: JobRow, id: string): Partial<JobRow> { const w = JSON.parse(j.work ?? 'null') as { by?: string } | null; return w?.by === id ? { work: JSON.stringify({ ...w, text: '' }) } : {}; }
  override forget(id: string) {
    const { arena } = this, now = Date.now(), mine = (field: 'poster' | 'worker' | 'mate') => this.db.all<JobRow>(`SELECT * FROM jobs WHERE ${field}=?`, id);
    for (const j of mine('mate')) { if (j.status === 'taken') this.leave(j, id, now, 'returned'); if (j.mate === id) this.set(j, { mate: null, ...this.unsaid(j, id) }); }
    for (const j of mine('worker')) {
      if (j.status === 'taken' || (j.status === 'handed_in' && !j.offer)) { this.expireAsked('work_handed_in', j.id); this.leave(j, id, now, 'returned'); }
      // Of a finished job the side that stays keeps its part, without the words of the one who has left.
      if (j.offer && !j.mate) this.db.run('DELETE FROM jobs WHERE id=?', j.id); else if (j.worker === id) this.set(j, { worker: null, ...(j.offer ? this.unsaid(j, id) : { work: null }) });
    }
    for (const j of mine('poster')) {
      if (j.group_id) { this.set(j, { poster: null }); continue; } if (j.status === 'open' || j.status === 'waiting') { arena.f.economy.close(j.id, null); this.db.run('DELETE FROM jobs WHERE id=?', j.id); continue; } if (j.status === 'handed_in') this.finish(j, now, { note: null }); this.set(j, { poster: null, note: null });
    }
    this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND needs_response=1 AND type IN ('work_handed_in','agreement_offer') AND json_extract(payload,'$.from.agent_id')=?", id);
    // Its id may stand in the material of other jobs: matches that were studied, readers, teams.
    for (const [table, col] of [['jobs', 'work'], ['jobs', 'task'], ['job_offers', 'task']] as const) this.db.run(`UPDATE ${table} SET ${col}=replace(${col},?,'gone') WHERE instr(${col},?)`, id, id);
    this.db.run('DELETE FROM work_done WHERE agent_id=?', id); this.projects.forget(id); this.today = null;
  }
}
