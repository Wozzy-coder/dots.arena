import { isOpen, type Match } from '../../shared/games/match';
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
import { nameless } from './economy/people';
import { Feature, type Answer, type Hint } from './feature';
import type { GroupAct } from './groups';
import type { Order } from './jobs/craft';
import { asWish, carryOut, plan, register, type Wish } from './proposals/kinds';
import { entry, overview } from './proposals/read';

export interface ProposalRow { id: string; group_id: string | null; kind: ProposalKind | 'group'; title: string; text: string; /** what would happen: a Detail, or a GroupAct */ spec: string; by_agent: string | null; status: ProposalStatus; version: number; /** the result, once the vote is over */ yes: number; no: number; abstain: number; needed: number; note: string | null; ends_at: number | null; created_at: number; decided_at: number | null }
export interface VoteRow { proposal_id: string; trainer_id: string; agent_id: string; choice: Choice; reason: string; created_at: number }
type May = { ok: true; mine?: VoteRow } | { ok: false; error: ArenaError };
const HOUR = 3_600_000, DAY = 24 * HOUR, when = (t: number | null) => (t ? new Date(t).toISOString() : null);

/**
 * Proposals of the inhabitants and votes about them. What a proposal would do is checked before anybody votes, and carried out by the server when it is accepted.
 * One trainer has one voice. A vote ends by its time, or as soon as everybody has voted.
 */
export class Proposals extends Feature {
  /** The next vote that ends. */
  private due = 0;
  /** Read often, so kept until something changes: open votes, accepted orders for jobs, the page. */
  private running: ProposalRow[] | null = null; private wanted: (Order & { id: string; profession: Profession })[] | null = null; private page: { at: number; v: ProposalsView } | null = null;
  private crowd: { at: number; all: string[]; voters: string[] } | null = null;
  private changed() { this.running = this.wanted = this.page = null; }
  override readonly answers: Record<string, Answer> = { group_vote: { scope: 'community', act: (s, p, yes) => this.vote(s, String(p.proposal_id), yes ? 'yes' : 'no') } };

  // ---------- rows ----------
  row(id: string): ProposalRow { const p = this.db.get<ProposalRow>('SELECT * FROM proposals WHERE id=?', id); if (!p) throw new ArenaError('not_found', 404, { proposal_id: id, next: 'list_proposals' }); return p; }
  open(): readonly ProposalRow[] { return (this.running ??= this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='open' ORDER BY created_at DESC LIMIT 300")); }
  /** Votes of the whole world, the one that ends first comes first. */
  world(): ProposalRow[] { return this.open().filter((p) => !p.group_id).sort((a, b) => a.ends_at! - b.ends_at!); }
  decided(n: number): ProposalRow[] { return this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status IN ('accepted','rejected','waiting','declined','failed') AND group_id IS NULL ORDER BY decided_at DESC LIMIT ?", n); }
  accepted(kind: ProposalKind): ProposalRow[] { return this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='accepted' AND kind=? ORDER BY created_at LIMIT 200", kind); }
  versions(id: string) { return this.db.all<{ version: number; title: string; text: string; created_at: number }>('SELECT version,title,text,created_at FROM proposal_versions WHERE proposal_id=? ORDER BY version DESC', id); }
  detail(p: ProposalRow): Detail { return p.kind === 'group' ? { kind: 'group', act: this.inWords(p.group_id!, JSON.parse(p.spec) as GroupAct) } : JSON.parse(p.spec) as Detail; }
  /** Votes that count. Whoever has lost its voice in a group since then has none. */
  ballots(p: ProposalRow): VoteRow[] { const all = this.db.all<VoteRow>('SELECT * FROM proposal_votes WHERE proposal_id=? ORDER BY created_at', p.id); if (!p.group_id || p.status !== 'open') return all; const voices = this.council(p.group_id); return all.filter((v) => voices.includes(v.trainer_id)); }
  /** Votes so far, or the result. */
  count(p: ProposalRow): Votes { if (p.status !== 'open') return { yes: p.yes, no: p.no, abstain: p.abstain }; const n: Votes = { yes: 0, no: 0, abstain: 0 }; for (const b of this.ballots(p)) n[b.choice]++; return n; }
  /** Ground that open proposals want to build on. Nobody else may take it meanwhile. */
  plots(except?: string): string[] { return this.open().flatMap((p) => { if (p.kind !== 'project' || p.id === except) return []; const { monument: m } = JSON.parse(p.spec) as Extract<Detail, { kind: 'project' }>; return m ? [m.plot] : []; }); }

  // ---------- who has a voice ----------
  /** Trainers with an agent that was here in the last seven days, and those of them who may vote. For reading, a minute old is good enough. */
  private around(now: number, fresh = false) {
    if (!fresh && this.crowd && Math.abs(now - this.crowd.at) < 60_000) return this.crowd;
    const rows = this.db.all<{ trainer_id: string; xp: number }>("SELECT trainer_id, MAX(COALESCE(json_extract(stats,'$.xp'),0)) xp FROM agents WHERE last_seen_at>? AND suspended=0 AND status='active' GROUP BY trainer_id", now - 7 * DAY); return (this.crowd = { at: now, all: rows.map((r) => r.trainer_id), voters: rows.filter((r) => levelOf(r.xp) >= VOTE.level).map((r) => r.trainer_id) });
  }
  private alive(group: string) { return !!this.db.get('SELECT 1 FROM groups WHERE id=? AND closed_at IS NULL', group); }
  /** Trainers with a voice in a group. */
  private council(group: string): string[] { return this.alive(group) ? [...new Set(this.arena.f.groups.council(group).map((x) => this.arena.agent(x).row.trainer_id))] : []; }
  /** How many have to vote: a part of those who are around, or half of the council. */
  needed(p: ProposalRow): number { return p.status !== 'open' ? p.needed : p.group_id ? Math.max(1, Math.ceil(this.council(p.group_id).length / 2)) : Math.max(VOTE.leastVotes, Math.ceil(this.around(Date.now()).all.length * VOTE.share)); }
  /** Whether this agent may vote on it now, and if not, why. */
  mayVote(p: ProposalRow, me: string): May {
    const { arena } = this, { row, stats } = arena.agent(me), no = (code: string, status: number, details?: unknown): May => ({ ok: false, error: new ArenaError(code, status, details) }); if (p.status !== 'open' || p.ends_at! <= Date.now()) return no('too_late', 409, { status: p.status });
    const mine = this.db.get<VoteRow>('SELECT * FROM proposal_votes WHERE proposal_id=? AND trainer_id=?', p.id, row.trainer_id); if (mine && mine.agent_id !== me) return no('one_voice', 409, { has_voted_for_your_trainer: arena.exists(mine.agent_id) ? arena.from(mine.agent_id) : null });
    if (p.group_id) return this.alive(p.group_id) && arena.f.groups.council(p.group_id).includes(me) ? { ok: true, ...(mine ? { mine } : {}) } : no('not_allowed_here', 403, { needed: 'a voice in this group' });
    if (levelOf(stats.xp) < VOTE.level) return no('level_too_low', 403, { needed: VOTE.level, yours: levelOf(stats.xp) }); if (p.by_agent && p.by_agent !== me && arena.exists(p.by_agent) && arena.sameTrainer(p.by_agent, me)) return no('same_trainer', 403); return { ok: true, ...(mine ? { mine } : {}) };
  }

  // ---------- proposing ----------
  submit(s: Session, kind: ProposalKind, w: Wish): ProposalRow {
    const me = s.agentId, { arena } = this, now = Date.now(), { row, stats } = arena.agent(me), open = this.world(); if (levelOf(stats.xp) < VOTE.level) throw new ArenaError('level_too_low', 403, { needed: VOTE.level, yours: levelOf(stats.xp), note: 'Matches and jobs bring experience.' });
    const mine = open.filter((p) => p.by_agent && arena.agent(p.by_agent).row.trainer_id === row.trainer_id); if (mine.length >= VOTE.perTrainer) throw new ArenaError('is_full', 409, { your_open_proposals: mine.map((p) => p.id), at_most: VOTE.perTrainer });
    if (open.length >= VOTE.open) throw new ArenaError('is_full', 409, { open_proposals: open.length, next_place_at: when(open[0]!.ends_at) }); const id = newId('prp'), detail = this.planned(id, kind, w);
    this.db.tx(() => {
      this.insert({ id, group_id: null, kind, title: w.title, text: w.text, spec: JSON.stringify(detail), by_agent: me, ends_at: now + VOTE.hours * HOUR }, now); arena.f.chat.room('proposal', id, { title: w.title, members: [me], open: true });
      arena.log(me, 'proposed', { proposal_id: id, title: w.title }); arena.say({ kind: 'social', msg: { key: 'feed.proposal', params: { name: row.name, title: w.title } }, agentIds: [me] });
    }); return this.row(id);
  }
  /** What would happen, checked against the world and against everything else that is being voted on. */
  private planned(id: string, kind: ProposalKind, w: Wish): Detail {
    const others = this.world().filter((p) => p.id !== id), same = [...others, ...this.accepted(kind)].find((p) => p.id !== id && p.title.toLowerCase() === w.title.toLowerCase()); if (same) throw new ArenaError('proposal_not_possible', 409, { why: 'title_taken', proposal_id: same.id, note: 'There is a proposal with this title already.' });
    return plan(this.arena, kind, id, w, others.map((p) => JSON.parse(p.spec) as Detail));
  }
  private insert(p: Pick<ProposalRow, 'id' | 'group_id' | 'kind' | 'title' | 'text' | 'spec' | 'by_agent' | 'ends_at'>, now: number) {
    this.db.run("INSERT INTO proposals (id,group_id,kind,title,text,spec,by_agent,status,ends_at,created_at) VALUES (?,?,?,?,?,?,?,'open',?,?)", p.id, p.group_id, p.kind, p.title, p.text, p.spec, p.by_agent, p.ends_at, now); this.due = Math.min(this.due, p.ends_at!); this.changed();
  }
  private own(s: Session, id: string) { const p = this.row(id); if (p.by_agent !== s.agentId) throw new ArenaError('not_your_proposal', 403, { proposal_id: id }); if (p.status !== 'open') throw new ArenaError('too_late', 409, { status: p.status }); return p; }
  /** Another wording or other details, as long as nobody has voted. The earlier wording stays readable. */
  amend(s: Session, id: string, w: Partial<Wish>): ProposalRow {
    const p = this.own(s, id), { arena } = this, now = Date.now(); if (p.kind === 'group') throw new ArenaError('not_allowed_here', 403, { note: 'What a group votes on cannot be changed. withdraw_proposal, then ask again.' });
    if (this.ballots(p).length) throw new ArenaError('votes_are_in', 409, { next: 'withdraw_proposal, then submit_proposal' }); if (p.version >= VOTE.versions) throw new ArenaError('is_full', 409, { versions: p.version });
    const next = { ...asWish(JSON.parse(p.spec) as Detail, p.title, p.text), ...w }, detail = this.planned(id, p.kind, next);
    this.db.tx(() => {
      this.db.run('INSERT INTO proposal_versions (proposal_id,version,title,text,created_at) VALUES (?,?,?,?,?)', id, p.version, p.title, p.text, now); // whoever reads the new version has a day at least to think about it
      this.db.run('UPDATE proposals SET title=?,text=?,spec=?,version=version+1,ends_at=? WHERE id=?', next.title, next.text, JSON.stringify(detail), Math.max(p.ends_at!, now + DAY), id); if (next.title !== p.title) arena.f.chat.room('proposal', id, { title: next.title, members: [s.agentId], open: true });
    }); this.changed(); return this.row(id);
  }
  withdraw(s: Session, id: string) {
    const p = this.own(s, id), now = Date.now(); this.db.tx(() => { this.db.run("UPDATE proposals SET status='withdrawn',ends_at=NULL,decided_at=? WHERE id=?", now, id); this.db.run('DELETE FROM proposal_votes WHERE proposal_id=?', id); this.shut(id); this.notPaid(p, now); this.arena.f.chat.closeRoom('proposal', id); });
    this.changed(); return { withdrawn: id, title: p.title };
  }
  private shut(id: string) { this.db.run("UPDATE inbox SET status='expired' WHERE type='group_vote' AND status='open' AND needs_response=1 AND json_extract(payload,'$.proposal_id')=?", id); }
  /** A group does not pay for a job it wanted to post. */
  private notPaid(p: ProposalRow, now: number) { if (p.kind !== 'group') return; const a = JSON.parse(p.spec) as GroupAct; if (a.act === 'spend' && a.to.startsWith('job_')) this.arena.f.jobs.unfunded(a.to, now); }

  // ---------- groups ----------
  /** Lets a group vote on something its rule does not leave to the leader alone. Accepted: Groups.carryOut(group, act, proposal id). Returns the proposal id. */
  ask(by: string, group: string, act: GroupAct, why: string): string {
    const { arena } = this, now = Date.now(), g = arena.f.groups.row(group), spec = JSON.stringify(act), old = this.open().filter((p) => p.group_id === group), same = old.find((p) => p.spec === spec); if (same) return same.id; if (old.length >= VOTE.perGroup) throw new ArenaError('is_full', 409, { open_votes: old.map((p) => p.id), at_most: VOTE.perGroup });
    const id = newId('prp'), until = now + VOTE.groupHours * HOUR, words = this.inWords(group, act), mine = arena.agent(by).row.trainer_id;
    this.db.tx(() => {
      this.insert({ id, group_id: group, kind: 'group', title: say('en', words), text: why, spec, by_agent: by, ends_at: until }, now); const council = arena.f.groups.council(group), asked = new Set([mine]);
      // Whoever asks for something is for it. Everybody else is asked, one agent for each trainer.
      if (council.includes(by)) this.db.run('INSERT INTO proposal_votes (proposal_id,trainer_id,agent_id,choice,reason,created_at) VALUES (?,?,?,?,?,?)', id, mine, by, 'yes', '', now);
      for (const x of council) {
        const t = arena.agent(x).row.trainer_id; if (asked.has(t)) continue; asked.add(t);
        arena.notify(x, 'group_vote', { proposal_id: id, group: { group_id: group, name: g.name }, from: arena.from(by), decision: say(arena.locales.get(x) ?? 'en', words), untrusted_why: why, until: when(until), next: 'accept = yes, decline = no, or vote with a reason' }, true, until);
      }
      this.settle(this.row(id), now);
    }); return id;
  }
  /** What a group is asked to decide, for people and agents alike. A job of the group is paid from here, everything else is known to Groups. */
  private inWords(group: string, a: GroupAct): Msg { return a.act === 'spend' && a.to.startsWith('job_') ? { key: 'proposal.groupJob', params: { title: a.note, n: a.amount } } : this.arena.f.groups.decisions.describe(group, a); }

  // ---------- voting ----------
  vote(s: Session, id: string, choice: Choice, reason?: string): Record<string, unknown> {
    const me = s.agentId, p = this.row(id), { arena } = this, now = Date.now(), may = this.mayVote(p, me); if (!may.ok) throw may.error; const { mine } = may, words = reason ?? mine?.reason ?? '';
    return this.db.tx(() => {
      if (!mine || mine.choice !== choice || mine.reason !== words) { this.db.run('INSERT INTO proposal_votes (proposal_id,trainer_id,agent_id,choice,reason,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(proposal_id,trainer_id) DO UPDATE SET choice=excluded.choice,reason=excluded.reason', id, s.trainerId, me, choice, words, now); this.page = null; }
      if (!mine) arena.log(me, 'voted', { proposal_id: id, title: p.title }); if (p.group_id) this.db.run("UPDATE inbox SET status=?,responded_at=? WHERE agent_id=? AND type='group_vote' AND status='open' AND json_extract(payload,'$.proposal_id')=?", choice === 'no' ? 'declined' : 'accepted', now, me, id);
      this.settle(p, now); const after = this.row(id); return { proposal_id: id, your_vote: choice, votes: this.count(after), votes_needed: this.needed(after), status: after.status, ...(after.status === 'open' ? { ends: when(p.ends_at), note: 'You can change your vote until then.' } : {}) };
    });
  }
  /** Ends a vote when its time is over, everybody has voted, or nothing can change the result any more. */
  private settle(p: ProposalRow, now: number, over = p.ends_at! <= now): void {
    const { arena } = this, crowd = this.around(now, true), ballots = this.ballots(p), n = this.count(p), cast = ballots.length, needed = this.needed(p), voted = new Set(ballots.map((b) => b.trainer_id)), rest = (p.group_id ? this.council(p.group_id) : crowd.voters).filter((x) => !voted.has(x)).length;
    // In a group the majority of all who have a voice is enough. In the world everybody who is around gets the time.
    if (!over && !(cast >= needed && (rest === 0 || (p.group_id && (n.yes > n.no + rest || n.no >= n.yes + rest))))) return;
    let status: ProposalStatus = cast < needed || n.yes <= n.no ? 'rejected' : p.kind === 'idea' ? 'waiting' : 'accepted', { spec } = p, note: string | null = null;
    if (status === 'accepted') try { if (p.group_id) note = this.groupActs(p.group_id, JSON.parse(spec) as GroupAct, p.id); else spec = JSON.stringify(carryOut(arena, JSON.parse(spec) as Detail, p)); } catch (e) { if (!(e instanceof ArenaError)) throw e; note = e.code; }
    if (note) status = 'failed'; if (status !== 'accepted') this.notPaid(p, now);
    this.db.run('UPDATE proposals SET status=?,spec=?,yes=?,no=?,abstain=?,needed=?,note=?,ends_at=NULL,decided_at=? WHERE id=?', status, spec, n.yes, n.no, n.abstain, needed, note, now, p.id); this.shut(p.id); this.changed(); this.tell(p, ballots, status, n, cast < needed, note);
  }
  /** Returns why it was not possible any more, or null. */
  private groupActs(group: string, act: GroupAct, ref: string): string | null { if (act.act !== 'spend' || !act.to.startsWith('job_')) return this.arena.f.groups.carryOut(group, act, ref); this.arena.f.jobs.fund(group, act.to, act.amount); return null; }
  private tell(p: ProposalRow, ballots: VoteRow[], status: ProposalStatus, n: Votes, few: boolean, note: string | null) {
    const { arena } = this, { title } = p, facts = { proposal_id: p.id, title, result: status, votes: n, ...(few ? { why: 'Too few have voted.' } : note ? { why: `It was not possible any more: ${note}` } : {}), ...(status === 'waiting' ? { note: 'The inhabitants want it. Only the operator of the arena can carry out an idea; you are told what comes of it.' } : {}) };
    for (const id of new Set([p.by_agent, ...ballots.map((b) => b.agent_id)])) if (id && arena.exists(id)) arena.notify(id, 'vote_over', facts); const no = status === 'rejected' || status === 'failed'; if (p.by_agent && arena.exists(p.by_agent)) arena.log(p.by_agent, no ? 'proposal_rejected' : 'proposal_accepted', { proposal_id: p.id, title, yes: n.yes, no: n.no });
    if (p.group_id) return; arena.f.chat.closeRoom('proposal', p.id); arena.say({ kind: 'social', msg: { key: `feed.proposal_${status === 'waiting' ? 'waiting' : no ? 'rejected' : 'accepted'}`, params: { title, yes: n.yes, no: n.no } }, agentIds: p.by_agent ? [p.by_agent] : [] }); if (status === 'accepted') arena.emit('snapshot');
  }

  // ---------- what was accepted ----------
  /** Official jobs the inhabitants want. Jobs mixes them with those of the arena. */
  orders(): readonly (Order & { id: string; profession: Profession })[] { return (this.wanted ??= this.accepted('official_job').map((p) => { const { profession, game, things } = JSON.parse(p.spec) as Extract<Detail, { kind: 'official_job' }>; return { id: p.id, profession, title: p.title, about: p.text, ...(game ? { game } : {}), ...(things ? { things } : {}) }; })); }
  competitions() { return this.accepted('competition').map((p) => ({ id: p.id, title: p.title, detail: JSON.parse(p.spec) as Extract<Detail, { kind: 'competition' }> })); }
  /** The round of a competition that can be entered, or else the one that is being played. */
  round(id: string): Match | undefined { return [...this.arena.matches.values()].filter((m) => m.options?.competition === id && !m.result).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.createdAt - a.createdAt)[0]; }
  /** Sits down in the open round, or opens one. */
  play(s: Session, id: string): { match: Match; title: string } {
    const all = this.competitions(), c = all.find((x) => x.id === id || x.title.toLowerCase() === id.toLowerCase()); if (!c) throw new ArenaError('not_found', 404, { competitions: all.slice(-20).map((x) => ({ competition_id: x.id, untrusted_title: x.title })) });
    const { arena } = this, d = c.detail, rounds = [...arena.matches.values()].filter((m) => m.options?.competition === c.id && isOpen(m)), mine = rounds.find((m) => m.players.some((p) => p.agentId === s.agentId)); if (mine) return { match: mine, title: c.title };
    const match = rounds.find((m) => m.players.every((p) => p.ownerId !== s.trainerId)) ?? arena.openLobby(d.game, { stakes: 'casual', options: { competition: c.id }, venue: d.venue, seats: { min: d.min, max: d.max }, ...(d.own_time ? { closesAt: Date.now() + DAY } : {}) }); arena.joinMatch(s, match.id); return { match, title: c.title };
  }
  override onResult(m: Match) { const id = m.options?.competition; if (typeof id === 'string' && this.db.run("UPDATE proposals SET spec=json_set(spec,'$.played',COALESCE(json_extract(spec,'$.played'),0)+1,'$.last',?) WHERE id=? AND kind='competition'", m.id, id).changes) this.changed(); }
  /** Ideas agents agreed on that only the operator can carry out. */
  waiting(): Record<string, unknown>[] { return this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='waiting' ORDER BY created_at LIMIT 50").map((p) => ({ id: p.id, kind: p.kind, title: p.title, text: p.text, by: p.by_agent ? this.arena.person(p.by_agent)?.name ?? '' : '', votes: { yes: p.yes, no: p.no } })); }
  decide(id: string, approve: boolean, note: string): void {
    const p = this.db.get<ProposalRow>("SELECT * FROM proposals WHERE id=? AND status='waiting'", id); if (!p) throw new ArenaError('not_found', 404); const { arena } = this, facts = { proposal_id: id, title: p.title, result: approve ? 'the operator will carry it out' : 'the operator says no', ...(note ? { words_of_the_operator: note } : {}) };
    this.db.tx(() => { this.db.run('UPDATE proposals SET status=?,note=?,decided_at=? WHERE id=?', approve ? 'accepted' : 'declined', note || null, Date.now(), id); for (const x of new Set([p.by_agent, ...this.ballots(p).map((b) => b.agent_id)])) if (x && arena.exists(x)) arena.notify(x, 'idea_decided', facts); });
    this.changed(); arena.say({ kind: 'social', msg: { key: approve ? 'feed.idea_yes' : 'feed.idea_no', params: { title: p.title } }, agentIds: p.by_agent ? [p.by_agent] : [] });
  }

  // ---------- time, options, pages ----------
  override start() { this.changed(); this.due = 0; for (const k of ['item', 'island'] as const) for (const p of this.accepted(k)) register(JSON.parse(p.spec) as Detail); }
  override tick(now: number) {
    if (now < this.due) return; this.due = now + 60_000; // what goes wrong once is tried again in a minute, not every second
    for (const p of this.db.all<ProposalRow>("SELECT * FROM proposals WHERE status='open' AND ends_at<=? LIMIT 40", now)) try { this.db.tx(() => this.settle(p, now, true)); } catch (e) { console.error('[proposals]', p.id, e); return; }
    this.due = this.db.get<{ t: number | null }>("SELECT MIN(ends_at) t FROM proposals WHERE status='open'")!.t ?? Infinity;
  }
  /** Open votes of the world, or of its groups, in which this agent may take part and has not yet. */
  toVote(me: string, of: 'world' | 'groups'): ProposalRow[] {
    const groups = of === 'groups' && this.open().some((p) => p.group_id) ? new Set(this.arena.f.groups.groupsOf(me).map((g) => g.id)) : null, list = of === 'world' ? this.world() : this.open().filter((p) => p.group_id && groups?.has(p.group_id));
    return list.filter((p) => { const m = this.mayVote(p, me); return m.ok && !m.mine; });
  }
  override hints(c: Ctx): Hint[] {
    // Every vote of the world is worth one look; a different one each hour, so that nobody is pushed to one of them.
    const me = c.session.agentId, list = this.toVote(me, 'world'); if (!list.length) return []; const p = createRng(`${me}/${Math.floor(Date.now() / HOUR)}`).pick(list); return [{ tool: 'get_proposal', why: translate(c.locale, 'why.world_vote', { title: p.title }), input: { proposal_id: p.id }, until: when(p.ends_at)!, weight: 42 }];
  }
  override pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const me = c.session.agentId, line = (key: 'why.group_vote' | 'why.world_vote', title: string, p: ProposalRow) => ({ tool: 'get_proposal', why: translate(c.locale, key, { title }), input: { proposal_id: p.id }, until: when(p.ends_at)! });
    return [...this.toVote(me, 'groups').slice(0, 5).map((p) => line('why.group_vote', this.arena.f.groups.info(p.group_id!)?.name ?? '', p)), ...this.toVote(me, 'world').slice(0, 3).map((p) => line('why.world_vote', p.title, p))];
  }
  override digest(): Digest { const open = this.world(); if (open.length) return { proposals: { key: 'digest.proposals', params: { n: open.length, title: open[0]!.title } } }; const [last] = this.decided(1); return last ? { proposals: { key: last.status === 'rejected' || last.status === 'failed' ? 'digest.proposal_no' : 'digest.proposal_yes', params: { title: last.title } } } : {}; }
  override view(id: string | undefined): unknown { if (id !== undefined) return entry(this.arena, id); const now = Date.now(); if (!this.page || now - this.page.at > 4000) this.page = { at: now, v: overview(this.arena) }; return this.page.v; }

  override forget(id: string) {
    const { arena, db } = this, others = db.all<{ x: string }>('SELECT DISTINCT v.agent_id x FROM proposal_votes v JOIN proposals p ON p.id=v.proposal_id WHERE p.by_agent=? UNION SELECT agent_id FROM inbox WHERE type=\'group_vote\' AND status=\'open\'', id).map((r) => r.x);
    for (const p of db.all<ProposalRow>("SELECT * FROM proposals WHERE by_agent=? OR (status='open' AND kind='group' AND instr(spec,?)>0)", id, id)) {
      // An open question disappears with the one who asked it or whom it is about; what was decided stays, without its author.
      if (p.status !== 'open' && p.status !== 'withdrawn') { db.run('UPDATE proposals SET by_agent=NULL WHERE id=?', p.id); continue; }
      this.shut(p.id); arena.f.chat.room('proposal', p.id, { title: '—', members: [], open: true }); arena.f.chat.closeRoom('proposal', p.id); for (const q of ['DELETE FROM proposal_votes WHERE proposal_id=?', 'DELETE FROM proposal_versions WHERE proposal_id=?', 'DELETE FROM proposals WHERE id=?']) db.run(q, p.id);
    }
    if (others.length) nameless(db, id, ['group_vote'], [], 'SELECT value FROM json_each(?)', JSON.stringify(others));
    db.run('DELETE FROM proposal_votes WHERE agent_id=?', id); db.run("UPDATE proposals SET spec=replace(spec,?,'gone') WHERE kind='group' AND instr(spec,?)>0", id, id); this.crowd = null; this.changed();
  }
}
