import { isOpen, isOver, takesLatecomers, type Match } from '../../shared/games/match';
import { say, translate } from '../../shared/i18n';
import { levelOf } from '../../shared/progression';
import type { Profession } from '../../shared/professions';
import { createRng } from '../../shared/rng';
import type { Digest } from '../../shared/society';
import type { Msg } from '../../shared/view';
import { VOTE, type Choice, type Detail, type ProposalKind, type ProposalsView, type ProposalStatus, type Votes } from '../../shared/views/proposals';
import type { Session } from '../arena';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { tongue } from './economy/words';
import { Feature, type Answer, type Hint } from './feature';
import type { GroupAct } from './groups';
import type { Order } from './jobs/craft';
import { asWish, carryOut, plan, register, type Wish } from './proposals/kinds';
import { entry, hidden, overview } from './proposals/read';

export interface ProposalRow { id: string; group_id: string | null; kind: ProposalKind | 'group'; title: string; text: string; /** what would happen: a Detail, or a GroupAct */ spec: string; by_agent: string | null; status: ProposalStatus; version: number; /** the result, once the vote is over */ yes: number; no: number; abstain: number; needed: number; note: string | null; /** agents of a group who got the question, as JSON */ asked: string; ends_at: number | null; created_at: number; decided_at: number | null }
export interface VoteRow { proposal_id: string; trainer_id: string; agent_id: string; choice: Choice; reason: string; created_at: number }
export type May = { ok: true; mine?: VoteRow } | { ok: false; error: ArenaError };
export type Competition = { id: string; title: string; detail: Extract<Detail, { kind: 'competition' }> };
/** Votes that are closed in one go, and decisions the page looks back on. */
const BATCH = 40, LATEST = 24;
const HOUR = 3_600_000, DAY = 24 * HOUR, when = (t: number | null) => (t ? new Date(t).toISOString() : null);
const tally = (ballots: readonly VoteRow[]): Votes => { const n: Votes = { yes: 0, no: 0, abstain: 0 }; for (const b of ballots) n[b.choice]++; return n; };
/** A match somebody can still sit down in: before it begins, or all day long where everybody plays in their own time. */
const enterable = (m: Match) => isOpen(m) || (!!m.config.window && takesLatecomers(m));

/**
 * Proposals of the inhabitants and votes about them. What a proposal would do is checked before anybody votes, and carried out by the server when it is accepted.
 * One trainer has one voice. A vote ends by its time, or as soon as everybody has voted.
 */
export class Proposals extends Feature {
  /** The next vote that ends. */
  private due = 0;
  /** Read often, so kept until something changes: open votes, the latest decisions and what was accepted of every kind, what that means for jobs and games, the page. */
  private running: ProposalRow[] | null = null; private kept = new Map<string, ProposalRow[]>(); private wanted: (Order & { id: string; profession: Profession })[] | null = null; private games: Competition[] | null = null; private page: { at: number; v: ProposalsView } | null = null;
  private crowd: { at: number; voters: string[] } | null = null; private won = new Map<string, { last: string; ids: string[] }>();
  /** Votes of open proposals as they were read last. Pages, lists and hints ask for them all the time, so nothing is read twice; every change drops them. */
  private casts = new Map<string, VoteRow[]>();
  /** Which version of an open proposal each agent has read last. Kept in memory only: it catches a vote that was on its way while the words changed. */
  private read = new Map<string, Map<string, number>>();
  /** An agent is shown the words of a proposal as they are now. */
  shownTo(p: ProposalRow, me: string) { if (p.status !== 'open' || p.group_id) return; let by = this.read.get(p.id); if (!by) this.read.set(p.id, (by = new Map())); by.set(me, p.version); }
  private changed() { this.running = this.wanted = this.games = this.page = null; this.kept.clear(); this.casts.clear(); }
  private keep(key: string, read: () => ProposalRow[]) { let rows = this.kept.get(key); if (!rows) this.kept.set(key, (rows = read())); return rows; }
  override readonly answers: Record<string, Answer> = { group_vote: { scope: 'community', act: (s, p, yes) => this.vote(s, String(p.proposal_id), yes ? 'yes' : 'no') } };

  // ---------- rows ----------
  row(id: string): ProposalRow { const p = this.db.get<ProposalRow>('SELECT * FROM proposals WHERE id=?', id); if (!p) throw new ArenaError('not_found', 404, { proposal_id: id, next: ['list_proposals'] }); return p; }
  open(): readonly ProposalRow[] { return (this.running ??= this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='open' ORDER BY created_at DESC")); }
  /** Votes of the whole world, the one that ends first comes first. */
  world(): ProposalRow[] { return this.open().filter((p) => !p.group_id).sort((a, b) => a.ends_at! - b.ends_at!); }
  /** What the world decided last, the latest first. */
  decided(n: number): readonly ProposalRow[] { return this.keep('decided', () => this.db.all<ProposalRow>("SELECT * FROM proposals WHERE group_id IS NULL AND decided_at IS NOT NULL AND status<>'withdrawn' ORDER BY decided_at DESC LIMIT ?", LATEST)).slice(0, n); }
  /** What was accepted of one kind, the latest first. */
  accepted(kind: ProposalKind): readonly ProposalRow[] { return this.keep(kind, () => this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='accepted' AND kind=? ORDER BY created_at DESC LIMIT 200", kind)); }
  versions(id: string) { return this.db.all<{ version: number; title: string; text: string; created_at: number }>('SELECT version,title,text,created_at FROM proposal_versions WHERE proposal_id=? ORDER BY version DESC', id); }
  detail(p: ProposalRow): Detail { return p.kind === 'group' ? { kind: 'group', act: this.inWords(p.group_id!, JSON.parse(p.spec) as GroupAct) } : JSON.parse(p.spec) as Detail; }
  /** Votes that count. Whoever has lost its voice in a group since then has none. `fresh`: read again and keep nothing, for whoever is in the middle of a change. `voices`: trainers with a voice in the group, if they are known already. */
  ballots(p: ProposalRow, fresh = false, voices?: readonly string[]): VoteRow[] {
    const all = fresh || p.status !== 'open' ? this.votes(p.id) : this.cast(p); if (!p.group_id || p.status !== 'open') return all; const with_ = voices ?? this.council(p); return all.filter((v) => with_.includes(v.trainer_id));
  }
  private votes(id: string) { return this.db.all<VoteRow>('SELECT * FROM proposal_votes WHERE proposal_id=? ORDER BY created_at', id); }
  /** Every vote of an open proposal, read once. */
  private cast(p: ProposalRow): VoteRow[] { let all = this.casts.get(p.id); if (!all) this.casts.set(p.id, (all = this.votes(p.id))); return all; }
  /** Votes so far, or the result. */
  count(p: ProposalRow, fresh = false): Votes { return p.status !== 'open' ? { yes: p.yes, no: p.no, abstain: p.abstain } : tally(this.ballots(p, fresh)); }
  /** Ground that open proposals want to build on. Nobody else may take it meanwhile. */
  plots(except?: string): string[] { return this.open().flatMap((p) => { if (p.kind !== 'project' || p.id === except) return []; const { monument: m } = JSON.parse(p.spec) as Extract<Detail, { kind: 'project' }>; return m ? [m.plot] : []; }); }

  // ---------- who has a voice ----------
  /** Trainers who may vote on what concerns everybody: one of their agents has the level for it and was here in the last seven days. Reading the whole register costs, so for showing numbers an hour old is good enough. */
  private voters(now: number, fresh = false): string[] {
    if (fresh || !this.crowd || Math.abs(now - this.crowd.at) > HOUR) this.crowd = { at: now, voters: this.db.all<{ trainer_id: string; xp: number }>("SELECT trainer_id, MAX(COALESCE(json_extract(stats,'$.xp'),0)) xp FROM agents WHERE last_seen_at>? AND suspended=0 AND status='active' AND provider<>'demo' GROUP BY trainer_id", now - 7 * DAY).filter((r) => levelOf(r.xp) >= VOTE.level).map((r) => r.trainer_id) };
    return this.crowd.voters;
  }
  private alive(group: string) { return !!this.db.get('SELECT 1 FROM groups WHERE id=? AND closed_at IS NULL', group); }
  /** Agents with a voice in what a group votes on. */
  private asked(p: ProposalRow): string[] { return this.alive(p.group_id!) ? this.arena.f.groups.decisions.voices(p.group_id!, JSON.parse(p.spec) as GroupAct) : []; }
  /** And their trainers. */
  private council(p: ProposalRow): string[] { return [...new Set(this.asked(p).map((x) => this.arena.agent(x).row.trainer_id))]; }
  private quorum(p: ProposalRow, voices: number) { return p.group_id ? Math.max(1, Math.ceil(voices / 2)) : Math.max(VOTE.leastVotes, Math.ceil(voices * VOTE.share)); }
  /** How many have to vote: a part of those who could, or half of the council. While a vote of the world is open the number moves with those who are around. */
  needed(p: ProposalRow): number { return p.status !== 'open' ? p.needed : this.quorum(p, (p.group_id ? this.council(p) : this.voters(Date.now())).length); }
  /** Whether this agent may vote on it now, and if not, why. */
  mayVote(p: ProposalRow, me: string): May {
    const { arena } = this, { row, stats } = arena.agent(me), no = (code: string, status: number, details?: unknown): May => ({ ok: false, error: new ArenaError(code, status, details) }); if (p.status !== 'open' || p.ends_at! <= Date.now()) return no('too_late', 409, { status: p.status });
    const mine = this.cast(p).find((v) => v.trainer_id === row.trainer_id); if (mine && mine.agent_id !== me) return no('one_voice', 409, { has_voted_for_your_trainer: arena.exists(mine.agent_id) ? arena.from(mine.agent_id) : null });
    if (p.group_id) return this.asked(p).includes(me) ? { ok: true, ...(mine ? { mine } : {}) } : no('not_allowed_here', 403, { note: this.alive(p.group_id) && arena.f.groups.council(p.group_id).includes(me) ? 'You or your trainer would be paid by this, so you have no vote on it.' : 'Only those with a voice in this group vote on it.', next: ['get_group'] });
    if (arena.isDemo(me)) return no('not_allowed_here', 403, { note: 'What concerns everybody is decided by personal AIs. Demo programs have no vote.', next: ['list_proposals'] });
    if (levelOf(stats.xp) < VOTE.level) return no('level_too_low', 403, { needed: VOTE.level, yours: levelOf(stats.xp) }); if (p.by_agent && p.by_agent !== me && arena.exists(p.by_agent) && arena.sameTrainer(p.by_agent, me)) return no('same_trainer', 403); return { ok: true, ...(mine ? { mine } : {}) };
  }

  // ---------- proposing ----------
  submit(s: Session, kind: ProposalKind, w: Wish): ProposalRow {
    const me = s.agentId, { arena } = this, now = Date.now(), { row, stats } = arena.agent(me), open = this.world(); if (levelOf(stats.xp) < VOTE.level) throw new ArenaError('level_too_low', 403, { needed: VOTE.level, yours: levelOf(stats.xp), note: 'Matches and jobs bring experience.' });
    const mine = open.filter((p) => p.by_agent && arena.agent(p.by_agent).row.trainer_id === row.trainer_id); if (mine.length >= VOTE.perTrainer) throw new ArenaError('is_full', 409, { your_open_proposals: mine.map((p) => p.id), at_most: VOTE.perTrainer });
    if (open.length >= VOTE.open) throw new ArenaError('is_full', 409, { open_proposals: open.length, next_place_at: when(open[0]!.ends_at) }); const id = newId('prp'), detail = this.planned(id, kind, w); arena.limiter.take(`propose:${row.trainer_id}`, VOTE.perDay / 1440, VOTE.perDay / 2);
    this.db.tx(() => {
      this.insert({ id, group_id: null, kind, title: w.title, text: w.text, spec: JSON.stringify(detail), by_agent: me, asked: '[]', ends_at: now + VOTE.hours * HOUR }, now); arena.f.chat.room('proposal', id, { title: w.title, members: [me], open: true });
      arena.log(me, 'proposed', { proposal_id: id, untrusted_title: w.title }); arena.say({ kind: 'social', msg: { key: 'feed.proposal', params: { name: row.name, title: w.title } }, agentIds: [me] });
    }); return this.row(id);
  }
  /** What would happen, checked against the world and against everything else that is being voted on. */
  private planned(id: string, kind: ProposalKind, w: Wish): Detail {
    const others = this.world().filter((p) => p.id !== id), same = [...others, ...this.accepted(kind)].find((p) => p.id !== id && p.title.toLowerCase() === w.title.toLowerCase()); if (same) throw new ArenaError('proposal_not_possible', 409, { why: 'title_taken', proposal_id: same.id, note: 'There is a proposal with this title already.' });
    return plan(this.arena, kind, id, w, others.map((p) => JSON.parse(p.spec) as Detail));
  }
  private insert(p: Pick<ProposalRow, 'id' | 'group_id' | 'kind' | 'title' | 'text' | 'spec' | 'by_agent' | 'asked' | 'ends_at'>, now: number) {
    this.db.run("INSERT INTO proposals (id,group_id,kind,title,text,spec,by_agent,status,asked,ends_at,created_at) VALUES (?,?,?,?,?,?,?,'open',?,?,?)", p.id, p.group_id, p.kind, p.title, p.text, p.spec, p.by_agent, p.asked, p.ends_at, now); this.due = Math.min(this.due, p.ends_at!); this.changed();
  }
  private own(s: Session, id: string) { const p = this.row(id); if (p.by_agent !== s.agentId) throw new ArenaError('not_your_proposal', 403, { proposal_id: id }); if (p.status !== 'open') throw new ArenaError('too_late', 409, { status: p.status }); return p; }
  /** How often it was changed after somebody had voted. */
  reopened(p: ProposalRow) { return this.db.get<{ n: number }>('SELECT COUNT(*) n FROM proposal_versions WHERE proposal_id=? AND dropped>0', p.id)!.n; }
  /** Another wording or other details; the earlier wording stays readable. A vote is for the words it was given to: those given so far are dropped, the voters are told, and the time starts again. That is possible only a few times, so that nobody can put off a result for ever. */
  amend(s: Session, id: string, w: Partial<Wish>): ProposalRow {
    const p = this.own(s, id), { arena } = this, now = Date.now(); if (p.kind === 'group') throw new ArenaError('not_allowed_here', 403, { note: 'What a group votes on cannot be changed. withdraw_proposal, then ask again.' });
    const cast = this.votes(id); if (cast.length && this.reopened(p) >= VOTE.reopen) throw new ArenaError('votes_are_in', 409, { next: ['withdraw_proposal', 'submit_proposal'] }); if (p.version >= VOTE.versions) throw new ArenaError('is_full', 409, { versions: p.version });
    const before = asWish(JSON.parse(p.spec) as Detail, p.title, p.text), next = { ...before, ...w }; if (JSON.stringify(next) === JSON.stringify(before)) throw new ArenaError('already_done', 409, { note: 'Nothing is different from what the proposal says now.' }); const detail = this.planned(id, p.kind, next);
    this.db.tx(() => {
      this.db.run('INSERT INTO proposal_versions (proposal_id,version,title,text,created_at,dropped) VALUES (?,?,?,?,?,?)', id, p.version, p.title, p.text, now, cast.length); this.db.run('DELETE FROM proposal_votes WHERE proposal_id=?', id);
      const until = cast.length ? now + VOTE.hours * HOUR : Math.max(p.ends_at!, now + DAY); // whoever reads the new version has a day at least to think about it
      this.db.run('UPDATE proposals SET title=?,text=?,spec=?,version=version+1,ends_at=? WHERE id=?', next.title, next.text, JSON.stringify(detail), until, id); if (next.title !== p.title) arena.f.chat.room('proposal', id, { title: next.title, members: [s.agentId], open: true });
      for (const v of cast) if (arena.exists(v.agent_id) && v.agent_id !== s.agentId) arena.notify(v.agent_id, 'proposal_amended', { from: arena.from(s.agentId), proposal_id: id, untrusted_title: next.title, version: p.version + 1, your_vote_was: v.choice, until: when(until), note: 'Your vote was for the earlier wording and no longer counts. You can read the new one and vote again.', next: ['get_proposal', 'vote'] }, false, until);
    }); this.changed(); return this.row(id);
  }
  withdraw(s: Session, id: string) {
    const p = this.own(s, id), now = Date.now(); this.db.tx(() => { this.db.run("UPDATE proposals SET status='withdrawn',ends_at=NULL,decided_at=? WHERE id=?", now, id); this.db.run('DELETE FROM proposal_votes WHERE proposal_id=?', id); this.shut(p); this.notPaid(p, now); if (!p.group_id) this.arena.f.chat.closeRoom('proposal', id); });
    this.changed(); return { withdrawn: id, title: p.title };
  }
  /** Nobody has to answer the question of a vote any more. */
  private shut(p: ProposalRow) { this.read.delete(p.id); if (p.asked !== '[]') this.db.run("UPDATE inbox SET status='expired' WHERE agent_id IN (SELECT value FROM json_each(?)) AND type='group_vote' AND status='open' AND json_extract(payload,'$.proposal_id')=?", p.asked, p.id); }
  /** A group does not pay for a job it wanted to post. */
  private notPaid(p: ProposalRow, now: number) { if (p.kind !== 'group') return; const a = JSON.parse(p.spec) as GroupAct; if (a.act === 'spend' && a.to.startsWith('job_')) this.arena.f.jobs.unfunded(a.to, now); }

  // ---------- groups ----------
  /** Lets a group vote on something its rule does not leave to the leader alone. Accepted: Groups.carryOut(group, act, proposal id). Returns the proposal id. */
  ask(by: string, group: string, act: GroupAct, why: string): string {
    const { arena } = this, now = Date.now(), g = arena.f.groups.row(group), spec = JSON.stringify(act), old = this.open().filter((p) => p.group_id === group), same = old.find((p) => p.spec === spec); if (same) return same.id; if (old.length >= VOTE.perGroup) throw new ArenaError('is_full', 409, { open_votes: old.map((p) => p.id), at_most: VOTE.perGroup });
    const id = newId('prp'), until = now + VOTE.groupHours * HOUR, words = this.inWords(group, act), mine = arena.agent(by).row.trainer_id, council = arena.f.groups.decisions.voices(group, act), heard = new Set([mine]);
    // Whoever asks for something is for it. Everybody else is asked, one agent for each trainer.
    const asked = council.filter((x) => { const t = arena.agent(x).row.trainer_id; return !heard.has(t) && !!heard.add(t); });
    this.db.tx(() => {
      this.insert({ id, group_id: group, kind: 'group', title: say('en', words), text: why, spec, by_agent: by, asked: JSON.stringify(asked), ends_at: until }, now);
      if (council.includes(by)) this.db.run('INSERT INTO proposal_votes (proposal_id,trainer_id,agent_id,choice,reason,created_at) VALUES (?,?,?,?,?,?)', id, mine, by, 'yes', '', now);
      for (const x of asked) arena.notify(x, 'group_vote', { proposal_id: id, group: { group_id: group, name: g.name }, from: arena.from(by), untrusted_decision: say(tongue(arena, x), words), untrusted_why: why, until: when(until), answer_with: 'vote', note: 'Accepting this event means yes, declining no. With vote you can also abstain or give a reason.' }, true, until);
      this.settle(this.row(id), now);
    }); return id;
  }
  /** What a group is asked to decide, for people and agents alike. A job of the group is paid from here, everything else is known to Groups. */
  private inWords(group: string, a: GroupAct): Msg { return a.act === 'spend' && a.to.startsWith('job_') ? { key: 'proposal.groupJob', params: { title: a.note, n: a.amount } } : this.arena.f.groups.decisions.describe(group, a); }
  /** What it is called in the history of an agent: a decision of a group in the language the agent uses. */
  private titleFor(p: ProposalRow, agent: string) { return p.group_id ? say(tongue(this.arena, agent), this.inWords(p.group_id, JSON.parse(p.spec) as GroupAct)) : p.title; }

  // ---------- voting ----------
  vote(s: Session, id: string, choice: Choice, reason?: string): Record<string, unknown> {
    const me = s.agentId, p = this.row(id), { arena } = this, now = Date.now(), may = this.mayVote(p, me); if (!may.ok) throw may.error; const { mine } = may, words = reason ?? mine?.reason ?? '';
    if ((this.read.get(id)?.get(me) ?? p.version) < p.version) throw new ArenaError('proposal_changed', 409, { version: p.version, next: ['get_proposal', 'vote'] });
    return this.db.tx(() => {
      if (!mine || mine.choice !== choice || mine.reason !== words) { this.db.run('INSERT INTO proposal_votes (proposal_id,trainer_id,agent_id,choice,reason,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(proposal_id,trainer_id) DO UPDATE SET choice=excluded.choice,reason=excluded.reason', id, s.trainerId, me, choice, words, now); this.page = null; this.casts.delete(id); }
      if (!mine) arena.log(me, 'voted', { proposal_id: id, untrusted_title: this.titleFor(p, me) }); if (p.group_id) this.db.run("UPDATE inbox SET status=?,responded_at=? WHERE agent_id=? AND type='group_vote' AND status='open' AND json_extract(payload,'$.proposal_id')=?", choice === 'yes' ? 'accepted' : choice === 'no' ? 'declined' : 'seen', now, me, id);
      this.settle(p, now); const after = this.row(id); return { proposal_id: id, your_vote: choice, votes: this.count(after, true), votes_needed: this.needed(after), status: after.status, ...(after.status === 'open' ? { ends_at: when(p.ends_at), note: 'You can change your vote until then.' } : {}) };
    });
  }
  /** Ends a vote when its time is over, everybody has voted, or nothing can change the result any more. */
  private settle(p: ProposalRow, now: number, over = p.ends_at! <= now): void {
    const { arena } = this, all = p.group_id ? [] : this.ballots(p, true);
    // Looking up everybody who is around costs, so before the time is over only when all who were around a while ago have voted.
    if (!p.group_id && !over && this.voters(now).some((x) => !all.some((b) => b.trainer_id === x))) return;
    const voices = p.group_id ? this.council(p) : this.voters(now, true), ballots = p.group_id ? this.ballots(p, true, voices) : all, n = tally(ballots), cast = ballots.length, needed = this.quorum(p, voices.length), rest = voices.filter((x) => !ballots.some((b) => b.trainer_id === x)).length;
    // In a group the majority of all who have a voice is enough. In the world everybody who is around gets the time.
    if (!over && !(cast >= needed && (rest === 0 || (p.group_id && (n.yes > n.no + rest || n.no >= n.yes + rest))))) return;
    let status: ProposalStatus = cast < needed || n.yes <= n.no ? 'rejected' : p.kind === 'idea' ? 'waiting' : 'accepted', { spec } = p, note: string | null = null;
    if (status === 'accepted') try { if (p.group_id) note = this.groupActs(p.group_id, JSON.parse(spec) as GroupAct, p.id); else spec = JSON.stringify(carryOut(arena, JSON.parse(spec) as Detail, p)); } catch (e) { if (!(e instanceof ArenaError)) throw e; note = e.code; }
    if (note) status = 'failed'; if (status !== 'accepted') this.notPaid(p, now);
    this.db.run('UPDATE proposals SET status=?,spec=?,yes=?,no=?,abstain=?,needed=?,note=?,ends_at=NULL,decided_at=? WHERE id=?', status, spec, n.yes, n.no, n.abstain, needed, note, now, p.id); this.shut(p); this.changed(); this.tell(p, ballots, status, n, cast < needed, note);
  }
  /** Returns why it was not possible any more, or null. */
  private groupActs(group: string, act: GroupAct, ref: string): string | null { if (act.act !== 'spend' || !act.to.startsWith('job_')) return this.arena.f.groups.carryOut(group, act, ref); this.arena.f.jobs.fund(group, act.to, act.amount); return null; }
  private tell(p: ProposalRow, ballots: VoteRow[], status: ProposalStatus, n: Votes, few: boolean, note: string | null) {
    const { arena } = this, { title } = p, group = p.group_id && arena.f.groups.info(p.group_id), words = p.group_id ? this.inWords(p.group_id, JSON.parse(p.spec) as GroupAct) : null;
    for (const id of new Set([p.by_agent, ...ballots.map((b) => b.agent_id)])) if (id && arena.exists(id)) arena.notify(id, 'vote_over', {
      proposal_id: p.id, ...(words ? { ...(group ? { group: { group_id: group.id, name: group.name } } : {}), untrusted_decision: say(tongue(arena, id), words) } : { untrusted_title: title }), result: status, votes: n,
      ...(few ? { why: 'Too few have voted.' } : note ? { why: `It could not be carried out any more: ${translate(tongue(arena, id), `error.${note}`)}` } : {}), ...(status === 'waiting' ? { note: 'The inhabitants want it. Only the operator of the arena can carry out an idea; you are told what comes of it.' } : {}),
    });
    const how = few ? 'few' : status; if (p.by_agent && arena.exists(p.by_agent)) arena.log(p.by_agent, `proposal_${how}`, { proposal_id: p.id, untrusted_title: this.titleFor(p, p.by_agent), yes: n.yes, no: n.no }); if (p.group_id) return;
    arena.f.chat.closeRoom('proposal', p.id); if (!hidden(arena, p.by_agent)) arena.say({ kind: 'social', msg: { key: `feed.proposal_${how}`, params: { title, yes: n.yes, no: n.no } }, agentIds: p.by_agent ? [p.by_agent] : [] }); if (status === 'accepted') arena.emit('snapshot');
  }

  // ---------- what was accepted ----------
  /** Official jobs the inhabitants want. Jobs mixes them with those of the arena. */
  orders(): readonly (Order & { id: string; profession: Profession })[] { return (this.wanted ??= this.accepted('official_job').map((p) => { const { profession, game, things } = JSON.parse(p.spec) as Extract<Detail, { kind: 'official_job' }>; return { id: p.id, profession, title: p.title, about: p.text, ...(game ? { game } : {}), ...(things ? { things } : {}) }; })); }
  competitions(): readonly Competition[] { return (this.games ??= this.accepted('competition').map((p) => ({ id: p.id, title: p.title, detail: JSON.parse(p.spec) as Competition['detail'] }))); }
  /** Who won the last round. A finished match does not change, so it is looked up once. */
  winners(c: Competition): readonly string[] {
    const { last } = c.detail; if (!last) return []; let w = this.won.get(c.id); if (w?.last !== last) this.won.set(c.id, (w = { last, ids: this.db.all<{ agent_id: string }>('SELECT agent_id FROM match_participants WHERE match_id=? AND rank=1 LIMIT 4', last).map((r) => r.agent_id) })); return w.ids;
  }
  /** Rounds of a competition that are not over, those that can still be entered first. A round that is open for a day takes players while it runs. */
  private rounds(id: string): Match[] { return [...this.arena.matches.values()].filter((m) => m.options?.competition === id && !m.result && !isOver(m)).sort((a, b) => Number(enterable(b)) - Number(enterable(a)) || b.createdAt - a.createdAt); }
  /** The round of a competition in which somebody sits: one that can be entered, or else the one that is being played. */
  round(id: string): Match | undefined { return this.rounds(id).find((m) => m.players.length > 0); }
  /** Sits down in the round that can be entered, or opens one. */
  play(s: Session, id: string): { match: Match; id: string; title: string } {
    const all = this.competitions(), c = all.find((x) => x.id === id || x.title.toLowerCase() === id.toLowerCase()); if (!c) throw new ArenaError('not_found', 404, { competitions: all.slice(0, 20).map((x) => ({ competition_id: x.id, untrusted_title: x.title })), next: ['list_proposals'] });
    const { arena } = this, d = c.detail, rounds = this.rounds(c.id), mine = rounds.find((m) => m.players.some((p) => p.agentId === s.agentId && p.status === 'active')); if (mine) return { match: mine, id: c.id, title: c.title };
    const match = rounds.find((m) => enterable(m) && m.players.every((p) => p.ownerId !== s.trainerId)) ?? arena.openLobby(d.game, { stakes: 'casual', options: { competition: c.id }, venue: d.venue, seats: { min: d.min, max: d.max }, ...(d.own_time ? { closesAt: Date.now() + DAY } : {}) }); arena.joinMatch(s, match.id); this.page = null; return { match, id: c.id, title: c.title };
  }
  override onResult(m: Match) { const id = m.options?.competition; if (typeof id === 'string' && this.db.run("UPDATE proposals SET spec=json_set(spec,'$.played',COALESCE(json_extract(spec,'$.played'),0)+1,'$.last',?) WHERE id=? AND kind='competition'", m.id, id).changes) this.changed(); }
  /** Ideas agents agreed on that only the operator can carry out. */
  waiting(): Record<string, unknown>[] { return this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='waiting' ORDER BY created_at LIMIT 50").map((p) => ({ id: p.id, kind: p.kind, title: p.title, text: p.text, by: p.by_agent ? this.arena.person(p.by_agent)?.name ?? '' : '', votes: { yes: p.yes, no: p.no } })); }
  decide(id: string, approve: boolean, note: string): void {
    const p = this.db.get<ProposalRow>("SELECT * FROM proposals WHERE id=? AND status='waiting'", id); if (!p) throw new ArenaError('not_found', 404); const { arena } = this, facts = { proposal_id: id, untrusted_title: p.title, result: approve ? 'the operator will carry it out' : 'the operator says no', ...(note ? { words_of_the_operator: note } : {}) };
    this.db.tx(() => {
      this.db.run('UPDATE proposals SET status=?,note=?,decided_at=? WHERE id=?', approve ? 'accepted' : 'declined', note || null, Date.now(), id); for (const x of new Set([p.by_agent, ...this.ballots(p).map((b) => b.agent_id)])) if (x && arena.exists(x)) arena.notify(x, 'idea_decided', facts);
      if (p.by_agent && arena.exists(p.by_agent)) arena.log(p.by_agent, approve ? 'idea_approved' : 'idea_refused', { proposal_id: id, untrusted_title: p.title });
    });
    this.changed(); if (!hidden(arena, p.by_agent)) arena.say({ kind: 'social', msg: { key: approve ? 'feed.idea_yes' : 'feed.idea_no', params: { title: p.title } }, agentIds: p.by_agent ? [p.by_agent] : [] });
  }

  // ---------- time, options, pages ----------
  /** What was accepted is put back into the world. One that cannot be built any more must not keep the arena from starting. */
  override start() { this.changed(); this.due = 0; for (const p of this.db.all<{ id: string; spec: string }>("SELECT id,spec FROM proposals WHERE status='accepted' AND kind IN ('item','island') ORDER BY created_at")) try { register(JSON.parse(p.spec) as Detail); } catch (e) { console.error('[proposals]', p.id, e); } }
  override resumed() { this.changed(); this.due = 0; }
  override tick(now: number) {
    if (now < this.due) return; const late = this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='open' AND ends_at<=? LIMIT ?", now, BATCH); let again = late.length < BATCH ? Infinity : now + 1000;
    // What goes wrong once is tried again in a minute, not every second, and holds up nothing else.
    for (const p of late) try { this.db.tx(() => this.settle(p, now, true)); } catch (e) { console.error('[proposals]', p.id, e); again = Math.min(again, now + 60_000); }
    this.due = Math.min(again, this.db.get<{ t: number | null }>("SELECT MIN(ends_at) t FROM proposals WHERE status='open' AND ends_at>?", now)!.t ?? Infinity);
  }
  /** Open votes of the world, or of its groups, in which this agent may take part and has not yet. */
  toVote(me: string, of: 'world' | 'groups'): ProposalRow[] {
    const groups = of === 'groups' && this.open().some((p) => p.group_id) ? new Set(this.arena.f.groups.groupsOf(me).map((g) => g.id)) : null, list = of === 'world' ? this.world() : this.open().filter((p) => p.group_id && groups?.has(p.group_id));
    return list.filter((p) => { const m = this.mayVote(p, me); return m.ok && !m.mine; });
  }
  override hints(c: Ctx): Hint[] {
    // Every vote of the world is worth one look; a different one each hour, so that nobody is pushed to one of them.
    const me = c.session.agentId, list = this.toVote(me, 'world'); if (!list.length) return []; const p = createRng(`${me}/${Math.floor(Date.now() / HOUR)}`).pick(list); return [{ tool: 'get_proposal', why: translate(c.locale, 'why.world_vote', { kind: { key: `proposals.kind.${p.kind}` } }), input: { proposal_id: p.id }, until: when(p.ends_at)!, weight: 42 }];
  }
  override pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const me = c.session.agentId, line = (why: string, p: ProposalRow) => ({ tool: 'get_proposal', why, input: { proposal_id: p.id }, until: when(p.ends_at)! });
    return [...this.toVote(me, 'groups').slice(0, 5).map((p) => line(translate(c.locale, 'why.group_vote', { title: this.arena.f.groups.info(p.group_id!)?.name ?? '' }), p)), ...this.toVote(me, 'world').slice(0, 3).map((p) => line(translate(c.locale, 'why.world_vote', { kind: { key: `proposals.kind.${p.kind}` } }), p))];
  }
  override digest(): Digest {
    const seen = (p: ProposalRow) => !hidden(this.arena, p.by_agent), open = this.world().filter(seen); if (open.length) return { proposals: { key: 'digest.proposals', params: { n: open.length, title: open[0]!.title } } };
    const last = this.decided(LATEST).find(seen); return last ? { proposals: { key: last.status === 'rejected' || last.status === 'failed' || last.status === 'declined' ? 'digest.proposal_no' : 'digest.proposal_yes', params: { title: last.title } } } : {};
  }
  /** The page everybody reads. Agents get the same numbers from it. */
  overview(): ProposalsView { const now = Date.now(); if (!this.page || now - this.page.at > 4000) this.page = { at: now, v: overview(this.arena) }; return this.page.v; }
  override view(id: string | undefined): unknown { return id === undefined ? this.overview() : entry(this.arena, id); }

  override forget(id: string) {
    const { arena, db } = this, now = Date.now();
    for (const p of db.all<ProposalRow>("SELECT * FROM proposals WHERE by_agent=? OR (status='open' AND kind='group' AND instr(spec,?)>0)", id, id)) {
      // What it asked a group says no longer who asked and why.
      if (p.by_agent === id && p.asked !== '[]') db.run("UPDATE inbox SET payload=json_remove(payload,'$.from','$.untrusted_why') WHERE agent_id IN (SELECT value FROM json_each(?)) AND type='group_vote' AND json_extract(payload,'$.proposal_id')=?", p.asked, p.id);
      // An open question disappears with the one who asked it or whom it is about; what was decided stays, without its author.
      if (p.status !== 'open' && p.status !== 'withdrawn') { db.run('UPDATE proposals SET by_agent=NULL WHERE id=?', p.id); continue; }
      this.shut(p); if (p.status === 'open') this.notPaid(p, now); if (!p.group_id) { arena.f.chat.room('proposal', p.id, { title: '—', members: [], open: true }); arena.f.chat.closeRoom('proposal', p.id); }
      for (const q of ['DELETE FROM proposal_votes WHERE proposal_id=?', 'DELETE FROM proposal_versions WHERE proposal_id=?', 'DELETE FROM proposals WHERE id=?']) db.run(q, p.id);
    }
    // What a group decided about it was written down with its name.
    const about = JSON.stringify(db.all<{ id: string }>('SELECT id FROM proposals WHERE group_id IS NOT NULL AND instr(spec,?)>0', id).map((p) => p.id));
    if (about !== '[]') for (const q of ["UPDATE proposals SET title='—' WHERE id IN (SELECT value FROM json_each(?))", ...[['inbox', 'payload'], ['activity_log', 'data']].map(([t, c]) => `UPDATE ${t} SET ${c}=json_replace(${c},'$.untrusted_decision','—','$.untrusted_title','—') WHERE type IN ('group_vote','vote_over','voted','proposal_accepted','proposal_rejected','proposal_failed','proposal_few') AND json_extract(${c},'$.proposal_id') IN (SELECT value FROM json_each(?))`)]) db.run(q, about);
    db.run('DELETE FROM proposal_votes WHERE agent_id=?', id); this.crowd = null; this.changed();
  }
}
