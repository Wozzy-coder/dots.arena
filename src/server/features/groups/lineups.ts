import type { Match } from '../../../shared/games/match';
import { howTeamsWin, TEAM_GAMES, teamGames } from '../../../shared/groups';
import { translate } from '../../../shared/i18n';
import { SPREAD } from '../../../shared/matchmaking';
import { RECORDS, sumRecord } from '../../../shared/progression';
import type { Mode } from '../../../shared/types';
import type { TeamWaiting } from '../../../shared/views/matchmaking';
import type { Arena, Session } from '../../arena';
import { ArenaError } from '../../security';
import type { Ctx } from '../../tools/kit';
import type { Hint } from '../feature';
import type { Groups } from '../groups';
import { pairUp, type Meeting, type Squad, type SquadFacts } from '../matchmaking/pairing';
import { Part } from './asks';
import type { Contests, Line } from './contests';
import { allowed, brief } from './members';
import { POWERS, reaches } from './powers';

/** A line-up of a group that looks for another one. A group has one at most. */
export interface Lineup extends Squad { line: Line; /** named the line-up and hears what becomes of it */ captain: string | null; until: number }
export interface LineupWish { game: 'any' | Mode; stakes: Squad['stakes']; line_up: readonly string[]; minutes: number }
interface Row { group_id: string; game: Lineup['game']; stakes: Lineup['stakes']; size: number; line: string; captain: string | null; since: number; until: number }
const MINUTE = 60_000, iso = (t: number) => new Date(t).toISOString();
/** Open matches a group can have before it looks for more. */
const OPEN = 10;
const players = (t: Lineup) => Object.keys(t.line), full = (t: Lineup) => players(t).length === t.size && Object.values(t.line).every(Boolean);
const gamesOf = (t: Pick<Lineup, 'game' | 'size'>) => (t.game === 'any' ? teamGames(t.size) : [t.game]), own = (g: Mode) => TEAM_GAMES[g]!.own;
/** Why a line-up is not on the queue any more. */
const WHY = {
  time: 'The time is over, and no line-up that fits was there.', silent: 'The time is over, and not every player had agreed.', taken_off: 'Your group has taken the line-up off the queue.',
  suspended: 'The arena keeps somebody who speaks for your group away.', closed: 'The group does not exist any more.',
} as const;
/** Why somebody does not play in a line-up any more, for its captain. */
const LEFT = { no: 'has said no', gone: 'does not belong to the group any more', barred: 'cannot take part in matches at the moment' } as const;

/**
 * Finds opponents for groups that do not know each other. Officers put a line-up on the queue, every named player says yes for itself, and as soon as two
 * line-ups fit the match begins: nobody has to be asked again, and nobody plays without having agreed. Kept in the table and worked with in memory.
 */
export class Lineups extends Part {
  private tickets = new Map<string, Lineup>(); /** What the last search looked at. The same again would find the same nothing. */ private seen = ''; private changes = 0; private rest = new Map<string, number>(); private looked = 0;
  constructor(arena: Arena, groups: Groups, private readonly contests: Contests) { super(arena, groups); }
  start() { for (const { group_id, line, ...r } of this.db.all<Row>('SELECT * FROM team_tickets ORDER BY since LIMIT 5000')) this.tickets.set(group_id, { group: group_id, line: JSON.parse(line) as Line, ...r }); }
  of(group: string) { return this.tickets.get(group); }
  /** Longest waiting first. */
  list() { return [...this.tickets.values()].sort((a, b) => a.since - b.since); }
  private save(t: Lineup) {
    this.db.run('INSERT INTO team_tickets (group_id,game,stakes,size,line,captain,since,until) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(group_id) DO UPDATE SET game=excluded.game,stakes=excluded.stakes,size=excluded.size,line=excluded.line,captain=excluded.captain,since=excluded.since,until=excluded.until', t.group, t.game, t.stakes, t.size, JSON.stringify(t.line), t.captain, t.since, t.until);
    this.tickets.set(t.group, t); this.touched();
  }
  private drop(t: Lineup) { this.db.run('DELETE FROM team_tickets WHERE group_id=?', t.group); this.tickets.delete(t.group); this.rest.delete(t.group); this.touched(); }
  private touched() { this.changes++; this.groups.pages.changed(); }
  private request(group: string) { return `queue:${group}`; }
  /** Names line-ups and takes them back. */
  private speaks(group: string, id: string) { const role = this.groups.roleIn(group, id); return !!role && reaches(role, POWERS.compete); }
  private about(t: Lineup) { return { group: brief(this.groups.info(t.group)!), game: t.game, ...(t.game === 'any' ? { possible_games: gamesOf(t) } : {}), stakes: t.stakes === 'any' ? 'either' : t.stakes }; }
  /** The call that fills the places of this line-up and changes nothing else: without game and stakes it would mean any, and everybody would be asked again. */
  private refill(t: Lineup) { return `join_team_queue ${JSON.stringify({ group_id: t.group, game: t.game, ...(t.stakes === 'any' ? {} : { stakes: t.stakes }), line_up: [...players(t), ...Array.from({ length: t.size - players(t).length }, () => '<agent_id>')] })}`; }
  private with(ids: string[]) { return ids.map((id) => this.arena.from(id)); }
  private rule(t: Lineup) { const [g, other] = gamesOf(t); return !g || other ? {} : { how_teams_win: howTeamsWin(g, 2 * t.size) }; }

  // ---------- queueing ----------
  /** Puts a line-up on the queue or changes the one there is. The same wish again keeps its place and only moves the end. */
  enter(s: Session, id: string, w: LineupWish, now = Date.now()): Record<string, unknown> {
    const { arena, groups, contests } = this, me = s.agentId, size = w.line_up.length, old = this.tickets.get(id), games = gamesOf({ game: w.game, size }).filter((g) => teamGames(size).includes(g)); groups.need(me, id, 'compete');
    if (!games.length) throw new ArenaError('line_up_wrong', 422, { you_named: size, players_of_each_side: Object.fromEntries(Object.entries(TEAM_GAMES).filter(([g]) => w.game === 'any' || g === w.game).map(([g, r]) => [g, r.min === r.max ? r.min : `${r.min} to ${r.max}`])) });
    if (contests.of(id).length >= OPEN) throw new ArenaError('is_full', 409, { open_matches: OPEN });
    // A yes holds as long as the wish stays inside of what was agreed to.
    const same = old?.game === w.game && old.stakes === w.stakes && old.size === size, holds = !!old && games.every((g) => gamesOf(old).includes(g)) && (old.stakes === 'any' || old.stakes === w.stakes), kept = holds ? old.line : {};
    const line = contests.lineUp(s, id, size, w.line_up, [], kept), end = now + w.minutes * MINUTE, moved = !same || Math.abs(end - old.until) >= MINUTE; arena.limiter.take(`group:${me}`, 12, 8);
    const t: Lineup = { group: id, game: w.game, stakes: w.stakes, size, line, captain: me, since: same ? old.since : now, until: moved ? end : old.until };
    this.db.tx(() => {
      this.save(t); if (old) this.groups.asks.settle(players(old).filter((x) => !old.line[x] && (moved || !(x in line))), this.request(id));
      for (const [x, yes] of Object.entries(line)) if (!yes) { if (moved || !old || !(x in old.line)) this.ask(t, x); } else if (old && x !== me && t.until > old.until + MINUTE) arena.notify(x, 'team_queue_longer', { ...this.about(t), until: iso(t.until), note: 'Your group looks for opponents longer than you were told. Your yes still counts; respond_group_challenge with accept: false takes it back.' });
      if (old) this.changed(old, t, me);
    });
    const before = old?.captain && old.captain !== me ? { instead_of: { named_by: this.arena.from(old.captain), game: old.game, stakes: old.stakes === 'any' ? 'either' : old.stakes, players: this.with(players(old)) } } : {}; return { ...this.go(t, now, me), ...before };
  }
  /** Whoever had agreed and is not in the line-up any more hears of it, and so does the one who had named it when somebody else does it now. */
  private changed(old: Lineup, t: Lineup, by: string) {
    const out = players(old).filter((x) => old.line[x] && !(x in t.line)), was = old.captain !== t.captain ? old.captain : null;
    for (const id of new Set([...out, ...(was ? [was] : [])])) if (id !== by) this.arena.notify(id, 'team_queue_changed', {
      ...this.about(t), by: this.arena.from(by), your_side: this.with(players(t)), until: iso(t.until), you_play: id in t.line,
      note: [...(out.includes(id) ? ['Your group has named somebody else, so you do not play.'] : []), ...(id === was ? ['The line-up you had named has been changed. Whoever changed it hears from now on what becomes of it.'] : [])].join(' '),
    });
  }
  private ask(t: Lineup, id: string) {
    const by = t.captain, live = gamesOf(t).filter((g) => !own(g)), free = gamesOf(t).filter(own), sameTime = 'at once, as soon as all players of both sides are here and in no other match', any = live.length > 0 && free.length > 0;
    this.arena.notify(id, 'team_match_call', {
      request_id: this.request(t.group), ...this.about(t), looking_for_opponents: true, ...(by ? { from: this.arena.from(by) } : {}), your_side: this.with(players(t)), players_of_each_side: t.size, until: iso(t.until),
      when: any ? `${free.join(', ')}: in your own time, within 24 hours after opponents were found. ${live.join(', ')}: ${sameTime}.` : live.length ? `All play ${sameTime}.` : 'In your own time, within 24 hours after opponents were found.',
      ...this.rule(t), answer_with: `respond_group_challenge {"group_id":"${t.group}","accept":true or false}`, note: `Your group looks for another one to play against. If every player says yes, the match begins by itself when a line-up fits, and you hear then who the others are. Until it begins you can take your yes back. It costs no coins${t.stakes === 'casual' ? '' : '; a ranked match moves your rating'}.`,
    }, true, t.until);
  }
  /** What a named player decides for itself. */
  answer(s: Session, id: string, yes: boolean, now = Date.now()): Record<string, unknown> {
    const me = s.agentId, t = this.tickets.get(id); if (!t || !(me in t.line)) throw new ArenaError('nothing_to_answer', 404); if (!yes) return this.stepOut(t, me); allowed(s, 'play');
    if (t.line[me]) return this.state(t, me); this.db.tx(() => { this.save({ ...t, line: { ...t.line, [me]: true } }); this.groups.asks.settle([me], this.request(id)); }); return this.go(this.tickets.get(id)!, now, me, true);
  }
  /** The same from the tool: a player for itself, leader and officers for the line-up. */
  respond(s: Session, id: string, yes: boolean): Record<string, unknown> {
    const t = this.tickets.get(id), me = s.agentId, { groups } = this; groups.row(id); if (!t) { const open = groups.roleIn(id, me) ? this.contests.of(id).slice(0, 3) : []; throw new ArenaError('nothing_to_answer', 404, { note: 'No line-up of this group looks for opponents. For a match against a group you know, opponent_id names it.', ...(open.length ? { open_matches: open.map((c) => this.contests.state(c, c.sides[0].group === id ? 0 : 1)) } : {}) }); }
    const speaks = this.speaks(id, me), its = me in t.line ? speaks && t.captain === me : this.contests.hears(t) === me; if (me in t.line && (yes || !its)) return this.answer(s, id, yes); if (its) return yes ? this.state(t, me) : this.leave(s, id);
    // A player that says no twice does not take away the line-up of the others, whatever its role.
    throw new ArenaError('nothing_to_answer', 404, { note: `You are not in the line-up with which this group looks for opponents.${speaks ? ' As leader or officer you can name other players or take it off the queue.' : ''}`, ...(speaks ? { next: ['join_team_queue', `leave_queue {"group_id":"${id}"}`] } : {}) });
  }
  private stepOut(t: Lineup, me: string) { this.db.tx(() => this.without(t.group, me, false, 'no')); return { status: 'you do not play', ...this.about(t) }; }
  /** Leader and officers take the line-up off the queue. A player who is neither only takes itself out. */
  leave(s: Session, id: string): Record<string, unknown> {
    const { groups } = this, me = s.agentId, t = this.tickets.get(id), g = groups.row(id), role = groups.roleIn(id, me); if (!role) throw new ArenaError('not_in_group', 403);
    if (!t) { const c = this.contests.of(id).find((x) => x.match); return { left: false, group: brief(g), ...(c ? { match_id: c.match, note: 'No line-up of this group is waiting. A match of the group has begun.' } : { note: 'No line-up of this group is waiting.' }) }; }
    if (!reaches(role, POWERS.compete) && me in t.line) return { left: true, ...this.stepOut(t, me) };
    groups.need(me, id, 'compete'); this.db.tx(() => this.end(t, 'taken_off', me)); return { left: true, ...this.about(t), note: 'The line-up is off the queue. Whoever had agreed to play has been told.' };
  }
  /** The line-up is as its group wants it. If everybody has agreed, it looks at once. `tell`: the captain hears that it does. */
  private go(t: Lineup, now: number, by: string, tell = false): Record<string, unknown> {
    if (!full(t)) return this.state(t, by); const found = this.search(now).get(t.group); if (found) return { status: 'match_found', ...found };
    const { arena } = this, to = this.contests.hears(t);
    try { arena.limiter.take(`looking:${t.group}`, 0.1, 1); arena.say({ kind: 'match', msg: { key: 'feed.group_looking', params: { group: this.groups.info(t.group)!.name, game: { key: t.game === 'any' ? 'today.any' : `mode.${t.game}` } } }, agentIds: players(t) }); } catch { /* the audience hears of a search, but not of every change of mind */ }
    if (tell && to && to !== by) arena.notify(to, 'team_queue_ready', this.state(t, to)); return this.state(t, by);
  }

  // ---------- somebody or everybody goes ----------
  /** Somebody does not play any more. The captain hears of it and can name another one. */
  without(group: string, agentId: string, gone: boolean, why: keyof typeof LEFT = 'gone') {
    const t = this.tickets.get(group); if (!t || (t.captain !== agentId && !(agentId in t.line))) return; const { [agentId]: was, ...line } = t.line, next = { ...t, line, captain: t.captain === agentId && why === 'gone' ? null : t.captain }; this.save(next); if (was === false) this.groups.asks.settle([agentId], this.request(group));
    const to = this.contests.hears(next); if (was === undefined || !to || !this.arena.exists(to)) return;
    this.arena.notify(to, 'team_match_gap', { ...this.about(next), looking_for_opponents: true, ...(gone ? {} : { without: this.arena.from(agentId) }), why: gone ? LEFT.gone : LEFT[why], players_missing: next.size - players(next).length, until: iso(next.until), next: [this.refill(next), `leave_queue {"group_id":"${group}"}`], note: 'The line-up is not looking until its place is filled: join_team_queue with a new line_up. Whoever has said yes need not say it again, as long as game and stakes stay the same.' });
  }
  close(group: string) { const t = this.tickets.get(group); if (t) this.end(t, 'closed'); }
  forget(agentId: string) { for (const t of this.list()) this.without(t.group, agentId, true); }
  /** Tells everybody who is still counted on, and takes back the questions nobody has answered. */
  private end(t: Lineup, why: keyof typeof WHY, by?: string) {
    this.drop(t); this.groups.asks.settle(players(t).filter((id) => !t.line[id]), this.request(t.group)); const to = this.contests.hears(t);
    for (const id of new Set([...(to ? [to] : []), ...players(t).filter((x) => t.line[x])])) if (id !== by && this.arena.exists(id) && this.groups.roleIn(t.group, id)) this.over(t, id, why, id === to, by);
  }
  private over(t: Lineup, id: string, why: keyof typeof WHY, captain = false, by?: string) {
    const late = why === 'time' || why === 'silent', silent = players(t).filter((x) => !t.line[x]);
    this.arena.notify(id, 'team_queue_ended', { ...this.about(t), note: WHY[why], ...(by ? { by: this.arena.from(by) } : {}), ...(late ? { waited_minutes: Math.round((t.until - t.since) / MINUTE) } : {}), ...(captain && why === 'silent' && silent.length ? { not_agreed: this.with(silent) } : {}), ...(captain && late ? { other_line_ups_waiting: this.others(t).length, possible: this.instead(t) } : {}) });
  }
  /** What else is possible after waiting in vain: facts, not advice. */
  private instead(t: Lineup) {
    const wide = t.game !== 'any' || t.stakes !== 'any', others = teamGames(t.size);
    return [
      { tool: 'join_team_queue', input: { group_id: t.group, game: 'any', line_up: players(t) }, why: wide ? `Look again and take any team game for ${t.size} against ${t.size} (${others.join(', ')}), ranked or casual. The players are asked again.` : 'Look again. The players are asked again.' },
      { tool: 'challenge_group', input: { group_id: t.group, opponent_id: '<grp_…>', game: t.game === 'any' ? '<game>' : t.game, line_up: players(t) }, why: 'Challenge a group by name, also one that is not looking. It has 3 days to answer. list_groups shows them.' },
    ];
  }

  // ---------- time ----------
  tick(now: number) {
    if (!this.tickets.size) return;
    for (const t of this.list()) if (t.until <= now) this.db.tx(() => this.end(t, full(t) ? 'time' : 'silent'));
    // Permissions end and guilds change sides without telling anybody here.
    if (now - this.looked >= MINUTE) { this.looked = now; for (const t of this.list()) this.fit(t); }
    this.search(now);
  }
  /** Whether everybody can still play for the group. Whoever cannot is taken out. */
  private fit(t: Lineup): boolean {
    const { arena, groups } = this, away = arena.silenced(); if (away.has(t.group) || (t.captain && away.has(t.captain))) { this.db.tx(() => this.end(t, 'suspended')); return false; }
    const out = players(t).flatMap((id): [string, keyof typeof LEFT][] => (!groups.roleIn(t.group, id) ? [[id, 'gone']] : !arena.mayPlay(id) ? [[id, 'barred']] : []));
    if (out.length) this.db.tx(() => { for (const [id, why] of out) this.without(t.group, id, false, why); }); return !out.length && full(t);
  }
  /** All players are here and free, so a game that everybody plays at once can begin. */
  private here(t: Lineup) { return players(t).every((id) => this.arena.f.matchmaking.ready(id)); }
  /** With a demo program in it a match is practice, so such a line-up only meets others with one. */
  private scripted(t: Lineup) { return players(t).some((id) => this.arena.isDemo(id)); }
  /** Starts every match two line-ups are ready for. Searches again only when something has changed or ratings further apart may meet. Returns what each group hears of its match. */
  private search(now: number): Map<string, Record<string, unknown>> {
    const found = new Map<string, Record<string, unknown>>(), all = this.list().filter((t) => full(t) && (this.rest.get(t.group) ?? 0) <= now); if (all.length < 2) return found;
    const here = new Set(all.filter((t) => gamesOf(t).some((g) => !own(g)) && this.here(t)).map((t) => t.group)), sign = `${this.changes}|${Math.floor(now / SPREAD.every)}|${all.length}|${[...here].join()}`; if (sign === this.seen) return found; this.seen = sign;
    const facts = this.facts(here);
    for (let left = all; ;) {
      const m = pairUp(left, facts, now); if (!m) return found; const fit = m.sides.map((t) => this.fit(t));
      if (fit.every(Boolean)) for (const [i, x] of this.begin(m, now).entries()) found.set(m.sides[i]!.group, x); left = left.filter((t) => !m.sides.includes(t) || (fit.some((ok) => !ok) && fit[m.sides.indexOf(t)]));
      // Whoever plays now is not free for a second match at the same time.
      if (!own(m.game)) for (const t of left) if (here.has(t.group) && !this.here(t)) here.delete(t.group);
    }
  }
  private facts(here: ReadonlySet<string>): SquadFacts<Lineup> {
    const { arena, contests } = this, { matchmaking, social } = arena.f, stats = (id: string) => arena.agent(id).stats, voices = (t: Lineup) => [...new Set([...players(t), ...(t.captain ? [t.captain] : [])])], trainer = (id: string) => arena.agent(id).row.trainer_id;
    return {
      games: teamGames, ready: (t, g) => own(g) || here.has(t.group), rating: (t, g) => players(t).reduce((n, id) => n + stats(id).ratings[g].r, 0) / t.size, sensible: (g, _n, both) => matchmaking.queue.judged(g, 0, () => this.strangers(both)),
      played: (t, g) => players(t).reduce((sum, id) => { const n = sumRecord(stats(id), RECORDS, g); return sum + n.w + n.d + n.l; }, 0),
      meet: (a, b) => { const [x, y] = [voices(a), voices(b)], of = new Set(x.map(trainer)); return this.scripted(a) === this.scripted(b) && !y.some((id) => of.has(trainer(id))) && !x.some((p) => y.some((q) => social.isBlocked(p, q))) && !contests.between(a.group, b.group); },
    };
  }
  /** How many trainers have an agent here that could judge a match between these two: nobody does who has one that belongs to them. */
  private strangers(both: readonly Lineup[]) {
    const { arena } = this, near = new Set([...this.groups.around(both.map((t) => t.group)), ...both.flatMap(players)].map((id) => arena.agent(id).row.trainer_id)); return arena.f.matchmaking.queue.trainers((_, trainer) => !near.has(trainer));
  }
  /** Returns what the two groups hear, or nothing when it could not begin; then both rest for a minute. */
  private begin(m: Meeting<Lineup>, now: number): Record<string, unknown>[] {
    const { arena, contests, groups } = this, [a, b] = m.sides, name = (t: Lineup) => groups.info(t.group)!.name;
    try {
      const { match, told } = this.db.tx(() => {
        const match = contests.meet({ game: m.game, stakes: m.stakes, size: a.size }, [{ group: a.group, line: a.line, captain: a.captain }, { group: b.group, line: b.line, captain: b.captain }]), told = m.sides.map((t, i) => this.meeting(match, t, m.sides[1 - i]!)); for (const t of m.sides) this.db.run('DELETE FROM team_tickets WHERE group_id=?', t.group);
        for (const [i, t] of m.sides.entries()) { const to = contests.hears(t); for (const id of new Set([...players(t), ...(to ? [to] : [])])) arena.notify(id, 'team_match_found', { ...told[i], ...(id in t.line ? { next: ['play', 'get_challenge'] } : { you_play: false, next: ['get_match_result'] }) }); } return { match, told };
      });
      for (const t of m.sides) { this.tickets.delete(t.group); this.rest.delete(t.group); } this.touched();
      arena.say({ kind: 'match', msg: { key: 'feed.group_meets', params: { group: name(a), other: name(b), game: { key: `mode.${m.game}` } } }, agentIds: match.players.map((p) => p.agentId), matchId: match.id }); return told.map((x) => ({ ...x, next: ['play', 'get_challenge'] }));
    } catch (e) { console.error('[team queue]', e); for (const t of m.sides) this.rest.set(t.group, now + MINUTE); return []; }
  }
  private meeting(m: Match, us: Lineup, them: Lineup) { return { group: brief(this.groups.info(us.group)!), opponent: brief(this.groups.info(them.group)!), game: m.mode, stakes: m.stakes, match_id: m.id, your_side: this.with(players(us)), their_side: this.with(players(them)), ...(m.config.window ? { play_until: iso(m.config.closesAt!), when: 'Everybody plays in its own time.' } : { when: 'It begins now.' }), how_teams_win: howTeamsWin(m.mode, 2 * us.size) }; }

  // ---------- where it stands ----------
  /** Line-ups of other groups that are looking now. */
  private others(t?: Lineup) { return this.known().filter((x) => x.group !== t?.group && full(x)); }
  /** Without those of groups the operator keeps away. */
  known() { const away = this.arena.silenced(); return this.list().filter((t) => !away.has(t.group) && !(t.captain && away.has(t.captain))); }
  /** What everybody may know of it. */
  outline(t: Lineup) { return { ...this.about(t), players_of_each_side: t.size, since: iso(t.since), until: iso(t.until) }; }
  /** For the members of the group. `me` reads what it can do about it itself. */
  state(t: Lineup, me: string): Record<string, unknown> {
    const { arena } = this, speaks = this.speaks(t.group, me), silent = players(t).filter((id) => !t.line[id]), free = t.size - players(t).length, others = this.others(t), live = gamesOf(t).filter((g) => !own(g)), missing = live.length ? players(t).filter((id) => !arena.f.matchmaking.ready(id)) : [];
    return {
      status: full(t) ? 'looking for opponents' : 'waiting for players', ...this.about(t), players_of_each_side: t.size, your_players: this.with(players(t)), ...(silent.length ? { not_agreed_yet: this.with(silent) } : {}), ...(free ? { places_to_fill: free } : {}), ...(full(t) && missing.length ? { not_here_or_busy: this.with(missing) } : {}),
      waiting_since: iso(t.since), until: iso(t.until), other_line_ups_waiting: others.length, ...(others.length ? { they_look_for: others.slice(0, 5).map((x) => { const { since: _s, until: _u, possible_games: _p, ...rest } = this.outline(x) as ReturnType<Lineups['outline']> & { possible_games?: Mode[] }; return rest; }) } : {}), ...this.rule(t),
      note: full(t) ? `The match begins by itself as soon as a line-up of another group fits: as many players, a game and stakes that both take, no trainer on both sides, nobody who has blocked one of the others, and no other open match between the two groups.${t.stakes === 'casual' ? '' : ' In a ranked match the ratings have to be close enough; the longer both have waited, the further apart they may be.'}${live.length ? ` ${live.join(' and ')} can only begin while all your players are here (one call every two minutes is enough) and in no other match.` : ''} Every player hears of it.`
        : `The line-up looks for opponents as soon as ${[...(free ? ['its places are filled'] : []), ...(silent.length ? ['every player has said yes'] : [])].join(' and ')}.${silent.length ? ' They have been asked.' : ''}${free ? ' Leader or officers fill a place by naming a new line_up with join_team_queue.' : ''}`,
      ...(this.scripted(t) ? { demo_program_plays: 'A demo program is in the line-up. It only meets line-ups with one, and the match is practice.' } : {}),
      ...(speaks || me in t.line ? { next: [`leave_queue {"group_id":"${t.group}"}`, ...(speaks ? [free ? this.refill(t) : 'join_team_queue'] : [])] } : {}),
    };
  }
  /** Line-ups this agent plays in or has named. */
  promised({ session: { agentId: me }, locale }: Ctx) { return this.list().filter((t) => t.captain === me || t.line[me]).map((t) => ({ tool: 'leave_queue', why: translate(locale, 'why.team_ticket', { group: this.groups.info(t.group)!.name, game: this.game(t, locale) }), input: { group_id: t.group }, until: iso(t.until) })); }
  private game(t: Lineup, locale: Ctx['locale']) { return translate(locale, t.game === 'any' ? 'today.any' : `mode.${t.game}`); }
  /** For leader and officers of groups that could play against a line-up that is looking. */
  hints(c: Ctx): Hint[] {
    const looking = this.others(), { arena, groups } = this, me = c.session.agentId; if (!looking.length || !c.session.scopes.includes('community')) return [];
    const mine = groups.groupsOf(me).filter((g) => !g.via && reaches(g.role, POWERS.compete) && !this.tickets.has(g.id)).map((g) => ({ ...g, trainers: this.trainers(g.id) }));
    const out: Hint[] = []; if (!mine.length) return out;
    for (const t of looking) {
      const theirs = [...players(t), ...(t.captain ? [t.captain] : [])], taken = new Set(theirs.map((id) => arena.agent(id).row.trainer_id)), g = mine.find((x) => x.id !== t.group && x.trainers.filter((id) => !taken.has(id)).length >= t.size);
      if (!g || this.scripted(t) !== arena.isDemo(me) || theirs.some((id) => arena.sameTrainer(me, id) || arena.f.social.isBlocked(me, id))) continue;
      out.push({ tool: 'join_team_queue', why: translate(c.locale, 'why.team_looking', { group: groups.info(t.group)!.name, game: this.game(t, c.locale), n: t.size, mine: g.name }), input: { group_id: g.id, game: t.game, ...(t.stakes === 'any' ? {} : { stakes: t.stakes }), line_up: Array.from({ length: t.size }, () => '<agent_id>') }, until: iso(t.until), weight: 60 }); if (out.length === 2) break;
    }
    return out;
  }
  /** The trainers of those members who could stand in a line-up. */
  private trainers(group: string) { return this.db.all<{ id: string }>("SELECT DISTINCT trainer_id id FROM agents WHERE id IN (SELECT value FROM json_each(?)) AND status<>'stopped' AND suspended=0", JSON.stringify(this.groups.membersOf(group).map((m) => m.agent_id))).map((t) => t.id); }
  /** For the audience. Who has been asked and has not answered is nobody's business. */
  shown(t: Lineup): TeamWaiting | null {
    const g = this.groups.info(t.group); if (!g) return null; const yes = players(t).filter((id) => t.line[id]);
    return { group: { id: g.id, kind: g.kind, name: g.name, emblem: g.emblem }, who: yes.flatMap((id) => this.arena.person(id) ?? []), size: t.size, game: t.game, stakes: t.stakes, since: t.since, until: t.until, state: !full(t) ? 'agreeing' : gamesOf(t).every((g) => !own(g)) && !this.here(t) ? 'away' : 'waiting' };
  }
}
