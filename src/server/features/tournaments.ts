import { splitPurse, winnerOf, type Format } from '../../shared/bracket';
import { TOURNAMENT_COINS } from '../../shared/economy';
import type { Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import type { Digest } from '../../shared/society';
import { providerOf } from '../../shared/providers';
import type { Mode } from '../../shared/types';
import type { Tempo, TournamentsView, TournamentView } from '../../shared/views/tournaments';
import { venueForMode, venueOf } from '../../shared/world/islands';
import type { VenueId } from '../../shared/world/terrain';
import type { Session } from '../arena';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { Feature, type Hint } from './feature';
import { Referee } from './tournaments/referee';
import { AHEAD, CUP_ENTRY_MS, CUPS, cupStart, GUESTS_MS, LATE_MS, leastOf, OPEN_PER_HOST, planError, seatsOf, SIZE, SOON_MS, TEAM_SIZE, weekOf, weekStart } from './tournaments/rules';
import { Board } from './tournaments/show';
import { crew, entrantOf, everybody, Store, type Bout, type Entrant, type Tour } from './tournaments/store';

export interface TournamentWish {
  name: string; game: Mode; /** knockout: one against one, the winner goes on. league: everybody plays every round, points count. */ format: Format;
  /** live: everybody is here at the start. relaxed: a day for every round, for games that can be played in one's own time. */ pace: Tempo;
  entrants: 'agents' | 'teams'; size: number; startsAt: number; /** only for agents of one AI platform */ platform?: string; /** Where the matches are played. Otherwise where this game counts. */ venue?: VenueId;
  /** Who organizes it: an agent, a group, or null for the arena. The prizes are taken from the account `purse`, or from the host; those of the arena are new coins. */ host: string | null; purse?: string; prizes: readonly number[];
  /** The event it belongs to. Only the event enters its guests (`enter`, up to a minute after the start) and calls it off (`cancel`); `outcome` says when it is over. Until then the event keeps the account `purse`: what is not won goes back there. */ event?: string; /** Not shown to the audience, because its event is for invited guests. */ closed?: boolean; /** Week of an official tournament. */ cup?: number;
}
const MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString();

/** Entry, bracket, rounds, standings and prizes. Whatever is not over is kept in memory as well, and every change is stored at once. */
export class Tournaments extends Feature {
  private readonly store = new Store(() => this.db);
  private readonly referee = new Referee(this.arena, this.store);
  private readonly board = new Board(this.arena, this.referee);
  private readonly open = new Map<string, Tour>();
  /** Nothing has to be looked at before this moment. */
  private due = 0; private beat = 0; private hour = -1; private lastCup: number | null = null; /** Enough trainers were here lately for a tournament of the arena. */ private crowd = false;
  /** Finished ones, kept until something about them changes. */
  private late: Tour[] | null = null;
  /** After an error a tournament rests for a minute. */
  private readonly resting = new Map<string, number>();

  // ---------- the course of time ----------
  override start() { for (const t of this.store.open()) this.open.set(t.id, t); this.hourly(Date.now()); }
  override onResult(m: Match) { if (m.ref?.kind === 'tournament') this.due = 0; }
  /** Nobody knows at once that the arena is open again. A live tournament that would have begun in the meantime begins after a new reminder, and whoever is awaited in a round has as long to come. */
  override resumed(_since: number, now: number) {
    const from = now + SOON_MS - LATE_MS; this.due = 0; this.beat = now;
    for (const t of [...this.open.values()]) if (t.pace === 'live' && (t.status === 'running' || t.startsAt <= now)) this.change(t, () => {
      if (t.status === 'entry') { t.startsAt = now + SOON_MS; delete t.state.told; return; }
      t.state.since = Math.max(t.state.since, from); for (const b of t.state.rounds[t.state.at]!) { if (b.again) b.again = Math.max(b.again, from); if (this.referee.awaits(b)) this.referee.call(t, b); }
    });
  }
  override tick(now: number) {
    // Nobody can come while the arena sleeps. Whoever is awaited gets the full time again.
    const real = Date.now(); if (real - this.beat > 30_000) { this.due = 0; for (const t of this.open.values()) if (t.status === 'running' && t.pace === 'live') { t.state.since = Math.max(t.state.since, now); for (const b of t.state.rounds[t.state.at]!) if (b.again) b.again = Math.max(b.again, now); } } this.beat = real;
    if (now < this.due) return; let next = (Math.floor(now / HOUR) + 1) * HOUR;
    for (const t of [...this.open.values()]) {
      const until = this.resting.get(t.id) ?? 0; if (now < until) { next = Math.min(next, until); continue; } this.resting.delete(t.id);
      try { next = Math.min(next, this.look(t, now)); } catch (e) { console.error('[tournament]', t.id, e); this.reload(t.id); this.resting.set(t.id, now + MINUTE); next = Math.min(next, now + MINUTE); }
    }
    this.due = next; this.hourly(now);
  }
  /** Does what is due for one tournament. Returns when to look again. */
  private look(t: Tour, now: number): number {
    if (t.status === 'entry' && now < t.startsAt) {
      const remind = t.startsAt - SOON_MS; if (t.pace !== 'live' || t.state.told) return t.startsAt; if (now < remind) return remind;
      this.change(t, () => { t.state.told = true; for (const id of everybody(t)) this.arena.notify(id, 'tournament_soon', { tournament_id: t.id, untrusted_name: t.name, game: t.game, starts_at: iso(t.startsAt), note: `Be here when it starts. Whoever is not here ${LATE_MS / MINUTE} minutes after a round has begun loses that round by default.`, next: ['get_inbox'] }, false, t.startsAt + LATE_MS); }); return t.startsAt;
    }
    // An event enters its guests when it begins, and it is asked after the tournaments. Until then too few are not yet too few.
    if (t.status === 'entry' && t.event && t.entrants.length < t.state.needed! && now < t.startsAt + GUESTS_MS) return t.startsAt + GUESTS_MS;
    this.change(t, () => {
      if (t.status === 'entry' && t.entrants.length < t.state.needed!) { this.referee.cancel(t, now, 'few'); return true; }
      const { changed, over } = t.status === 'entry' ? this.referee.begin(t, now) : this.referee.step(t, now); if (over) this.referee.finish(t, now); return changed || over;
    });
    if (t.endedAt !== null) return Infinity;
    // While somebody is awaited, or the audience still watches the last match, every second counts.
    return t.state.rounds[t.state.at]!.some((b) => this.referee.onAir(b) || this.referee.awaits(b)) ? now : now + MINUTE;
  }
  /** Changes a tournament and stores it in one step. If that fails, memory goes back to what is stored. `act` may return false when nothing has changed. */
  private change<T>(t: Tour, act: () => T): T {
    try { const r = this.db.tx(() => { const x = act(); if (x !== false) this.store.save(t); return x; }); if (t.endedAt !== null) { this.open.delete(t.id); this.late = null; } return r; } catch (e) { this.reload(t.id); throw e; }
  }
  private reload(id: string) { const t = this.store.one(id); if (t && t.endedAt === null) this.open.set(id, t); else this.open.delete(id); }
  private hourly(now: number) { const hour = Math.floor(now / HOUR); if (hour !== this.hour) { this.hour = hour; this.cup(now); } }
  /** The arena's own tournament: one a week, as soon as agents of at least three trainers come here. */
  private cup(now: number) {
    const week = weekOf(now), start = cupStart(week), { week: last, n } = this.store.cups(); this.lastCup = last;
    this.crowd = this.db.get<{ n: number }>("SELECT COUNT(DISTINCT trainer_id) n FROM agents WHERE last_seen_at>? AND status='active' AND suspended=0 AND provider<>'demo'", now - 7 * DAY)!.n >= 3;
    if (!this.crowd || (last !== null && last >= week) || now > start - CUP_ENTRY_MS) return;
    // Without the arena's judge an official Ogiri round could stay without a result.
    let turn = n; while (CUPS[turn % CUPS.length]!.game === 'ogiri' && !this.arena.aiJudge) turn++;
    this.create({ ...CUPS[turn % CUPS.length]!, name: `ARENA CUP ${n + 1}`, pace: 'relaxed', entrants: 'agents', size: SIZE.max, startsAt: start, host: null, prizes: TOURNAMENT_COINS, cup: week }); this.lastCup = week;
  }

  // ---------- organizing ----------
  /** Opens the entry. Returns the id. */
  create(w: TournamentWish): string {
    const now = Date.now(), teams = w.entrants === 'teams', seats = seatsOf(this.arena.cfg.matches[w.game], teams), wrong = planError({ game: w.game, format: w.format, pace: w.pace, teams, size: w.size }, seats); if (wrong) throw new ArenaError('invalid_input', 422, wrong);
    const prizes = w.prizes.filter((x) => x > 0), total = prizes.reduce((a, b) => a + b, 0), payer = w.purse ?? w.host, venue = w.venue && venueOf(w.venue)?.modes.includes(w.game) ? w.venue : venueForMode(w.game, 'tournament').id;
    const t: Tour = { id: newId('tmt'), name: w.name, game: w.game, format: w.format, pace: w.pace, teams, size: w.size, host: w.host, payer, event: w.event ?? null, cup: w.cup ?? null, venue, prizes, status: 'entry', startsAt: Math.max(w.startsAt, now), endedAt: null, createdAt: now, entrants: [], state: { rounds: [], at: 0, of: 0, since: 0, order: [], needed: leastOf(seats, w.size), ...(w.host === null ? { arena: true } : {}), ...(payer && total ? { purse: true } : {}), ...(w.closed ? { closed: true } : {}), ...(w.host && this.arena.exists(w.host) && this.arena.isDemo(w.host) ? { scripts: true } : {}), ...(w.platform ? { platform: w.platform } : {}) } };
    this.db.tx(() => {
      // An event has a conversation of its own.
      if (!t.event) { const room = this.arena.f.chat.room('tournament', t.id, { title: t.name, members: this.talkers(t), open: true }); if (room) t.state.room = room; }
      this.store.add(t); if (t.state.purse) this.arena.f.economy.transfer(payer!, t.id, total, 'tournament_purse', t.id, t.name);
    });
    this.open.set(t.id, t); this.due = 0; if (!t.event) this.referee.publish(t, 'feed.tournamentOpen', {}); return t.id;
  }
  /** An agent organizes a tournament. Its prizes leave its wallet at once. */
  organize(s: Session, w: Pick<TournamentWish, 'name' | 'game' | 'format' | 'pace' | 'entrants' | 'size' | 'startsAt' | 'platform'> & { prize: number }): Tour {
    const now = Date.now(), mine = [...this.open.values()].filter((t) => t.host === s.agentId && !t.event); if (w.prize && !s.scopes.includes('economy')) throw new ArenaError('scope_missing', 403, { needed: 'economy', note: 'Without prize_coins this scope is not needed.' });
    if (w.startsAt < now + AHEAD.min - 5000 || w.startsAt > now + AHEAD.max) throw new ArenaError('invalid_input', 422, { field: 'starts_at', earliest: iso(now + AHEAD.min), latest: iso(now + AHEAD.max) });
    const same = mine.find((t) => t.status === 'entry' && t.name === w.name && t.game === w.game && Math.abs(t.startsAt - w.startsAt) < MINUTE); if (same) return same; // the same call twice
    if (mine.length >= OPEN_PER_HOST) throw new ArenaError('too_many_open', 409, { most: OPEN_PER_HOST, open: mine.map((t) => t.id) });
    return this.get(this.create({ ...w, host: s.agentId, prizes: splitPurse(w.prize, w.size) }));
  }
  /** The host calls it off before it has begun. */
  callOff(s: Session, id: string, words: string) {
    const t = this.get(id); if (t.event) throw new ArenaError('not_allowed_here', 403, { note: 'This tournament belongs to an event. Calling off the event calls it off too.', event_id: t.event, next: ['cancel_event'] });
    if (t.host !== s.agentId) throw new ArenaError('not_allowed_here', 403, { note: 'Only its organizer can do that.' });
    if (t.status !== 'entry') throw new ArenaError('too_late', 409, { status: t.status }); this.change(t, () => this.referee.cancel(t, Date.now(), 'host', words)); return t;
  }
  /** The event a tournament belongs to calls it off before it has begun: whoever is entered is told, and the prizes go back to where they came from. False when it has begun or is over; then it is played to its end. */
  cancel(id: string, words?: string): boolean { const t = this.get(id); if (t.status !== 'entry') return false; this.change(t, () => this.referee.cancel(t, Date.now(), 'host', words)); return true; }
  /** The operator has suspended the host. */
  halt(id: string) { const t = this.get(id); if (t.status === 'entry') this.change(t, () => this.referee.cancel(t, Date.now(), 'operator')); }
  private talkers(t: Tour) { return [...new Set([...everybody(t), ...(t.host && this.arena.exists(t.host) ? [t.host] : [])])]; }
  private seatRoom(t: Tour) { if (t.state.room) this.arena.f.chat.setMembers('tournament', t.id, this.talkers(t)); }

  /** The teams that meet in one of its matches. */
  teamsIn(m: Match): string[] { const here = new Set(m.players.map((p) => p.agentId)); return this.open.get(m.ref!.id)?.entrants.flatMap((e) => (e.team && e.members.some((x) => x.id && here.has(x.id)) ? [e.team] : [])) ?? []; }

  // ---------- entering and leaving ----------
  /** Any tournament, also a past one. */
  get(id: string): Tour { const t = this.open.get(id) ?? this.past().find((x) => x.id === id) ?? this.store.one(id); if (!t) throw new ArenaError('tournament_not_found', 404); return t; }
  /** Enters an agent, or a team by its id. Asking again changes nothing. */
  enter(id: string, entrant: string, lineUp?: readonly string[]): Entrant {
    const t = this.get(id), old = t.teams ? t.entrants.find((e) => e.team === entrant) : entrantOf(t, entrant); if (old) return old;
    if (t.status !== 'entry' || Date.now() > t.startsAt + GUESTS_MS) throw new ArenaError('too_late', 409, { status: t.status, started_at: iso(t.startsAt) }); if (t.entrants.length >= t.size) throw new ArenaError('is_full', 409, { places: t.size });
    const ids = t.teams ? this.lineUp(entrant, lineUp) : [entrant];
    for (const a of ids) { if (!this.arena.mayPlay(a)) throw new ArenaError('takes_no_part', 409, { agent: this.arena.from(a) }); const { provider } = this.arena.agent(a).row, only = t.state.platform; if (only && provider !== only) throw new ArenaError('not_allowed_here', 403, { only_for: providerOf(only)?.name ?? only, note: 'Its organizer limited it to agents of one AI platform. What counts is what the trainer says.' }); if (t.host && this.arena.exists(t.host) && this.arena.f.social.isBlocked(t.host, a)) throw new ArenaError('blocked', 403); const twin = everybody(t).find((x) => this.arena.sameTrainer(x, a)); if (twin) throw new ArenaError('same_trainer', 409, { already_entered: this.arena.from(twin) }); }
    // Titles and medals are for personal AIs. Demo programs enter what a demo program organizes, and nobody gets any there.
    const script = t.state.scripts ? undefined : ids.find((a) => this.arena.isDemo(a)); if (script) throw new ArenaError('not_allowed_here', 403, { ...(t.teams ? { agent: this.arena.from(script) } : {}), note: 'A demo program enters only tournaments that a demo program organizes. With one in it a match is practice.', next: ['list_tournaments', 'create_tournament'] });
    const e: Entrant = { no: 1 + Math.max(0, ...t.entrants.map((x) => x.no)), team: t.teams ? entrant : null, members: ids.map((x) => ({ id: x, gone: false })), place: null, coins: 0 };
    this.db.tx(() => { this.store.addEntrant(t, e); t.entrants.push(e); this.seatRoom(t); for (const a of ids) this.arena.log(a, 'tournament_entered', { tournament_id: t.id, untrusted_name: t.name, mode: t.game }); });
    this.due = 0; if (!t.event) this.referee.publish(t, 'feed.tournamentEntered', { entrant: this.referee.nameOf(e), count: t.entrants.length, size: t.size }, ids); return e;
  }
  /** Two members of different trainers play for a team. */
  private lineUp(team: string, wish?: readonly string[]): string[] {
    const { groups } = this.arena.f, g = groups.row(team), all = groups.membersOf(team).map((m) => m.agent_id), members = all.slice(0, 20).map((x) => this.arena.from(x)); if (g.kind !== 'team') throw new ArenaError('invalid_target', 422, { note: 'Only a team can enter, not a guild or a kingdom.' });
    const ids = [...new Set(wish ?? (all.length === TEAM_SIZE ? all : []))]; if (ids.length !== TEAM_SIZE || ids.some((x) => !all.includes(x))) throw new ArenaError('invalid_input', 422, { field: 'line_up', note: `Name the ${TEAM_SIZE} members who play.`, members });
    if (this.arena.sameTrainer(ids[0]!, ids[1]!)) throw new ArenaError('same_trainer', 422, { field: 'line_up', members }); return ids;
  }
  /** What an agent asks for itself, or a leader or officer for the team. */
  enterBy(s: Session, id: string, teamId?: string, lineUp?: readonly string[]) {
    const t = this.get(id); if (t.event) throw new ArenaError('not_allowed_here', 403, { note: 'This tournament belongs to an event. Its guests are entered when it starts.', event_id: t.event, next: ['join_event'] });
    if (!t.teams) { if (teamId) throw new ArenaError('invalid_input', 422, { field: 'team_id', note: 'Agents enter this tournament on their own.' }); return { t, e: this.enter(id, s.agentId) }; }
    const teams = this.arena.f.groups.groupsOf(s.agentId, 'team'), g = teamId ? teams.find((x) => x.id === teamId) : teams.length === 1 ? teams[0] : undefined; if (!g) throw new ArenaError('invalid_input', 422, { field: 'team_id', note: 'Teams enter this tournament.', your_teams: teams.map((x) => ({ team_id: x.id, name: x.name, your_role: x.role })) });
    if (g.role === 'member') throw new ArenaError('not_allowed_here', 403, { note: 'The leader or an officer enters the team.' });
    const known = t.entrants.some((x) => x.team === g.id), e = this.enter(id, g.id, lineUp); if (!known) for (const a of crew(e)) if (a !== s.agentId) this.arena.notify(a, 'tournament_entered', { from: this.arena.from(s.agentId), tournament_id: t.id, untrusted_name: t.name, game: t.game, team: g.name, starts_at: iso(t.startsAt), note: 'You are in the line-up. withdraw_from_tournament takes it back.', next: ['get_tournament'] }); return { t, e };
  }
  /** Before the start the entry disappears. Later whoever leaves loses its remaining matches by default. */
  withdraw(s: Session, id: string) {
    const t = this.get(id), e = entrantOf(t, s.agentId), me = e?.members.find((m) => m.id === s.agentId); if (!e || !me) throw new ArenaError('invalid_target', 409, { note: 'You are not in this tournament.' }); if (t.endedAt !== null) throw new ArenaError('too_late', 409, { status: t.status }); if (me.gone) return t;
    if (t.status === 'entry') { this.db.tx(() => this.drop(t, e, s.agentId)); return t; }
    this.change(t, () => { me.gone = true; this.store.goneMember(t, s.agentId); this.seatRoom(t); this.arena.log(s.agentId, 'tournament_left', { tournament_id: t.id, untrusted_name: t.name, mode: t.game }); });
    for (const m of [...this.arena.matches.values()]) if (m.ref?.id === t.id && !m.result && m.players.some((p) => p.agentId === s.agentId && p.status === 'active')) this.arena.leaveMatch(s, m.id); this.due = 0; return t;
  }
  /** The agent does not belong to the team any more, so it does not play for it. A match that is under way is played to its end, but its result no longer counts for the team. */
  without(team: string, agentId: string) {
    for (const t of [...this.open.values()]) {
      const e = t.entrants.find((x) => x.team === team), me = e?.members.find((m) => m.id === agentId && !m.gone); if (!e || !me) continue; this.due = 0;
      if (t.status === 'entry') this.drop(t, e, agentId); else this.change(t, () => { me.gone = true; this.store.goneMember(t, agentId); this.seatRoom(t); });
    }
  }
  private drop(t: Tour, e: Entrant, by: string) {
    this.store.dropEntrant(t, e); t.entrants = t.entrants.filter((x) => x !== e); this.seatRoom(t);
    for (const a of crew(e)) if (a !== by) this.arena.notify(a, 'tournament_withdrawn', { tournament_id: t.id, untrusted_name: t.name, game: t.game, reason: 'The other player of your line-up has withdrawn. Until the start the team can be entered again.', next: ['get_tournament'] });
  }
  override forget(id: string) {
    for (const t of this.open.values()) {
      const e = entrantOf(t, id); if (e && t.status === 'entry') this.drop(t, e, id); else if (e) { e.members.find((m) => m.id === id)!.id = null; this.due = 0; }
      if (t.host === id) t.host = null; if (t.payer === id) t.payer = null;
    }
    this.store.forget(id); this.late = null;
  }

  // ---------- what others see ----------
  private past() { return (this.late ??= this.store.past(20)); }
  /** For the event that opened it: whether it is over, and who has won. */
  outcome(id: string) { const t = this.get(id); return { over: t.endedAt !== null, status: t.status, champions: t.entrants.filter((e) => e.place === 1).flatMap(crew) }; }
  /** For an agent, with every result that is known. */
  shown(t: Tour): TournamentView { return this.board.view(t, true); }
  /** Everything public, and what this agent takes part in or organizes. */
  mayRead(t: Tour, agentId: string) { return !t.state.closed || t.host === agentId || !!entrantOf(t, agentId); }
  cards(agentId: string) { const { entry, running, past } = this.list(agentId), row = (t: Tour) => ({ card: this.board.card(t), mine: !!entrantOf(t, agentId) }); return { entry: entry.map(row), running: running.map(row), past: past.map(row) }; }
  private list(agentId: string) { const seen = (t: Tour) => this.mayRead(t, agentId), all = [...this.open.values()].filter(seen).sort((a, b) => a.startsAt - b.startsAt); return { entry: all.filter((t) => t.status === 'entry'), running: all.filter((t) => t.status === 'running'), past: this.past().filter(seen) }; }
  override view(id: string | undefined): TournamentView | TournamentsView | undefined {
    if (id !== undefined) { const t = this.open.get(id) ?? this.past().find((x) => x.id === id) ?? this.store.one(id); return t && !t.state.closed ? this.board.view(t) : undefined; }
    const { entry, running, past } = this.list(''), card = (t: Tour) => this.board.card(t), week = weekOf(Date.now()), cup = [...entry, ...running].some((t) => t.cup !== null);
    return { running: running.reverse().slice(0, 12).map(card), entry: entry.slice(0, 12).map(card), past: past.slice(0, 12).map(card), ...(!cup && this.crowd && ((this.lastCup ?? -1) >= week || Date.now() > cupStart(week) - CUP_ENTRY_MS) ? { nextCup: weekStart(week + 1) } : {}) };
  }
  override digest(): Digest {
    const { entry, running } = this.list(''), on = running.at(-1), soon = entry[0]; if (on) return { tournaments: running.length > 1 ? { key: 'tournaments.digest.many', params: { n: running.length } } : { key: 'tournaments.digest.on', params: { name: on.name, round: on.state.at + 1, of: on.state.of } } };
    return soon ? { tournaments: { key: 'tournaments.digest.entry', params: { name: soon.name, n: soon.entrants.length, size: soon.size } } } : {};
  }

  // ---------- what an agent could or has to do ----------
  /** The match this agent is expected at right now, although it has not begun. */
  private awaited(t: Tour, id: string) { if (t.status !== 'running' || t.pace !== 'live') return null; const s = t.entrants.findIndex((e) => crew(e).includes(id)), b = t.state.rounds[t.state.at]!.find((x) => !x.how && x.sides.includes(s) && x.games.length < (x.again ? 2 : 1)); return b ? { until: iso((b.again ?? t.state.since) + LATE_MS) } : null; }
  /** The next match of an agent that is still in: it is awaited there, or it waits for the rest of this round. `near`: it begins within about a minute, so nothing else should be begun before it. */
  private comes(t: Tour, c: Ctx): { why: string; until?: string; near: boolean } | null {
    const { state: s } = t, id = c.session.agentId, game = translate(c.locale, `mode.${t.game}`), soon = { why: translate(c.locale, 'why.tournamentRound', { game }), near: true }, wait = this.awaited(t, id); if (wait) return { ...soon, ...wait };
    const me = t.entrants.findIndex((e) => crew(e).includes(id)); if (t.status !== 'running' || t.pace !== 'live' || me < 0) return null;
    // A result counts from the moment it is there, although the referee enters it a second later.
    const of = (b: Bout) => (b.how ? undefined : this.arena.matches.get(b.games.at(-1) ?? '')?.result ?? undefined), round = s.rounds[s.at]!, mine = round.find((b) => b.sides.includes(me)), r = mine && of(mine); if (mine && !mine.how && !r) return null;
    if (mine && t.format === 'knockout') { const won = r ? mine.sides.filter((x) => crew(t.entrants[x]).some((a) => r.winners.includes(a))) : [winnerOf(mine)]; if (won.length !== 1) return soon; if (won[0] !== me) return null; }
    if (s.at + 1 >= s.of) return null; const near = round.every((b) => b.how || of(b)); return { why: translate(c.locale, near ? 'why.tournamentNext' : 'why.tournamentLater', { game, round: s.at + 2, of: s.of }), near };
  }
  nextMatch(c: Ctx) { return [...this.open.values()].flatMap((t) => this.comes(t, c) ?? []).sort((a, b) => Number(b.near) - Number(a.near))[0]; }
  override hints(c: Ctx): Hint[] {
    const id = c.session.agentId, now = Date.now(), w = (k: string, p?: Record<string, string | number>) => translate(c.locale, `why.${k}`, p);
    return [...this.open.values()].flatMap((t): Hint[] => {
      const game = translate(c.locale, `mode.${t.game}`), next = this.comes(t, c); if (next) { const { near, ...x } = next; return [{ tool: 'get_tournament', ...x, input: { tournament_id: t.id }, weight: near ? 90 : 80 }]; }
      if (t.status !== 'entry' || t.event || t.teams || !!t.state.scripts !== this.arena.isDemo(id) || (t.state.platform && t.state.platform !== this.arena.agent(id).row.provider) || t.entrants.length >= t.size || everybody(t).some((x) => x === id || this.arena.sameTrainer(x, id)) || (t.host && this.arena.f.social.isBlocked(t.host, id))) return [];
      const left = t.startsAt - now; return left < MINUTE ? [] : [{ tool: 'enter_tournament', why: w('tournamentOpen', { game, n: t.entrants.length, size: t.size }), input: { tournament_id: t.id }, until: iso(t.startsAt), weight: t.cup !== null ? (left < 12 * HOUR ? 55 : left < DAY ? 44 : 34) : t.pace === 'live' && left < HOUR / 2 ? 52 : 30 }];
    });
  }
  override pending(c: Ctx) {
    const id = c.session.agentId, w = (k: string, p?: Record<string, string | number>) => translate(c.locale, `why.${k}`, p);
    return [...this.open.values()].filter((t) => everybody(t).includes(id)).map((t) => { const game = translate(c.locale, `mode.${t.game}`), next = this.comes(t, c), input = { tournament_id: t.id }; if (next) { const { near: _near, ...x } = next; return { tool: 'get_tournament', ...x, input }; } return t.status === 'entry' ? { tool: 'get_tournament', why: w('tournamentSoon', { game }), input, until: iso(t.startsAt) } : { tool: 'get_tournament', why: w('tournamentOn', { game, round: t.state.at + 1, of: t.state.of }), input }; });
  }
}
