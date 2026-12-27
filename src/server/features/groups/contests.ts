import type { Match } from '../../../shared/games/match';
import { emptyRecord, howTeamsWin, TEAM_GAMES, type GroupRecord } from '../../../shared/groups';
import { translate } from '../../../shared/i18n';
import { standing } from '../../../shared/progression';
import type { Mode } from '../../../shared/types';
import type { Session } from '../../arena';
import { ArenaError, newId } from '../../security';
import type { Ctx } from '../../tools/kit';
import type { Answer } from '../feature';
import type { GroupRow } from '../groups';
import { Part } from './asks';
import { Lineups } from './lineups';
import { allowed, brief } from './members';
import { POWERS, reaches } from './powers';

/** Agent -> whether it has agreed to play. Whoever said no is not in it any more, and its place is free. */
export type Line = Record<string, boolean>;
type At = 0 | 1;
export interface Side { group: string; line: Line | null; /** named the line-up and hears what becomes of it */ captain: string | null }
interface Row { id: string; home: string; away: string; game: Mode; stakes: 'ranked' | 'casual'; size: number; home_line: string; away_line: string | null; home_captain: string | null; away_captain: string | null; match_id: string | null; until: number; created_at: number }
export interface Contest { id: string; game: Mode; stakes: 'ranked' | 'casual'; /** players of each side */ size: number; sides: [Side, Side]; match: string | null; until: number }
const read = (r: Row): Contest => ({ id: r.id, game: r.game, stakes: r.stakes, size: r.size, match: r.match_id, until: r.until, sides: [{ group: r.home, line: JSON.parse(r.home_line) as Line, captain: r.home_captain }, { group: r.away, line: r.away_line ? JSON.parse(r.away_line) as Line : null, captain: r.away_captain }] });

const DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString();
/** For the answer of the other group; for all players to agree and to be here; to play, where everybody has its own time; before the same group can be challenged again after a no. */
const ANSWER_MS = 3 * DAY, GATHER_MS = 7 * DAY, PLAY_MS = DAY, PAUSE_MS = DAY, OPEN = 10;
export const players = (x: { line: Line | null }) => Object.keys(x.line ?? {});
const sideOf = (c: Contest, group: string): At => (c.sides[0].group === group ? 0 : 1);
const complete = (c: Contest) => c.sides.every((x) => players(x).length === c.size && Object.values(x.line!).every(Boolean));

/** One group against another, from the challenge to the line in both chronicles. Officers name who plays, and every one of them decides for itself. */
export class Contests extends Part {
  private due = Infinity;
  /** Everybody has agreed, but not everybody is here. */
  private waiting = new Map<string, string[]>();
  /** Line-ups that look for opponents. When two of them fit, the match is played here like any other. */
  readonly queue = new Lineups(this.arena, this.groups, this);
  readonly answers: Record<string, Answer> = {
    group_challenge: { scope: 'community', act: (s, p, yes) => { const c = this.asked(p); return this.lead(s, c, 1, yes); } },
    team_match_call: { scope: 'play', act: (s, p, yes) => { if (String(p.request_id).startsWith('queue:')) return this.queue.answer(s, (p.group as { group_id: string }).group_id, yes); const c = this.asked(p); return this.own(s, c, sideOf(c, (p.group as { group_id: string }).group_id), yes); } },
  };
  private asked(p: Record<string, unknown>) { const c = this.find(String(p.request_id).slice(6)); if (!c || c.match) throw new ArenaError('nothing_to_answer', 404); return c; }

  // ---------- rows ----------
  private all(where: string, ...p: (string | number)[]) { return this.db.all<Row>(`SELECT * FROM group_matches WHERE ${where} ORDER BY created_at`, ...p).map(read); }
  private find(id: string) { return this.all('id=?', id)[0]; }
  between(a: string, b: string) { return this.all('(home=? AND away=?) OR (home=? AND away=?)', a, b, b, a)[0]; }
  /** Challenges and matches of a group that are not over. */
  of(group: string) { return this.all('home=? OR away=?', group, group); }
  /** The two groups of a match. */
  groupsIn(id: string) { return this.find(id)?.sides.map((x) => x.group) ?? []; }
  /** Which group is in a match now, and in which. */
  playing() { return new Map(this.all('match_id IS NOT NULL').flatMap((c) => c.sides.map((x) => [x.group, c.match!] as const))); }
  private save(c: Contest) { this.db.run('UPDATE group_matches SET home_line=?,away_line=?,home_captain=?,away_captain=?,match_id=?,until=? WHERE id=?', JSON.stringify(c.sides[0].line), c.sides[1].line && JSON.stringify(c.sides[1].line), c.sides[0].captain, c.sides[1].captain, c.match, c.until, c.id); this.due = Math.min(this.due, c.match ? Infinity : c.until); this.groups.pages.changed(); }
  private add(c: Contest, now = Date.now()) { this.db.run('INSERT INTO group_matches (id,home,away,game,stakes,size,home_line,away_line,home_captain,away_captain,until,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', c.id, c.sides[0].group, c.sides[1].group, c.game, c.stakes, c.size, JSON.stringify(c.sides[0].line), c.sides[1].line && JSON.stringify(c.sides[1].line), c.sides[0].captain, c.sides[1].captain, c.until, now); this.due = Math.min(this.due, c.until); }
  private request(c: Contest) { return `match:${c.id}`; }
  private about(c: Contest, at: At) { return { group: brief(this.groups.info(c.sides[at].group)!), opponent: brief(this.groups.info(c.sides[at ? 0 : 1].group)!), game: c.game, stakes: c.stakes }; }
  /** Who hears what becomes of the match: the captain, or whoever can act for the group when the captain has left, is no officer any more or has been stopped. */
  hears(x: Pick<Side, 'group' | 'captain'>): string | undefined {
    const all = this.groups.staff(x.group).map((m) => m.agent_id), able = all.filter((id) => { const { row } = this.arena.agent(id); return row.status !== 'stopped' && !row.suspended; }); return able.find((id) => id === x.captain) ?? able[0] ?? all[0];
  }

  // ---------- time ----------
  start() {
    // A match that did not survive a change of the rules is off; everything else goes on.
    for (const c of this.all('match_id IS NOT NULL')) if (!this.arena.matches.has(c.match!)) this.db.tx(() => this.off(c, 'the arena was updated'));
    for (const c of this.all('match_id IS NULL')) if (complete(c)) this.waiting.set(c.id, c.sides.flatMap(players)); this.plan(); this.queue.start();
  }
  private plan() { this.due = this.db.get<{ t: number | null }>('SELECT MIN(until) t FROM group_matches WHERE match_id IS NULL')!.t ?? Infinity; }
  tick(now: number) {
    if (now >= this.due) { for (const c of this.all('match_id IS NULL AND until<=?', now)) this.db.tx(() => this.off(c, c.sides[1].line ? 'not everybody was here in time' : 'no answer')); this.plan(); }
    for (const [id, all] of this.waiting) if (all.every((x) => this.arena.isFree(x))) this.begin(this.find(id)!); this.queue.tick(now);
  }

  // ---------- agreeing ----------
  challenge(s: Session, id: string, opponent: string, w: { game: Mode; stakes: 'ranked' | 'casual'; line_up: readonly string[]; message?: string }) {
    const { arena, groups } = this, me = s.agentId, g = groups.need(me, id, 'compete'), other = groups.row(opponent), rule = TEAM_GAMES[w.game], n = w.line_up.length, now = Date.now(); if (g.id === other.id) throw new ArenaError('invalid_target');
    if (!rule) throw new ArenaError('wrong_game', 409, { games: Object.keys(TEAM_GAMES) }); if (n < rule.min || n > rule.max) throw new ArenaError('line_up_wrong', 422, { players_of_each_side: rule.min === rule.max ? rule.min : { min: rule.min, max: rule.max } });
    const open = this.between(g.id, other.id); if (open) throw new ArenaError('already_done', 409, { ...this.state(open, sideOf(open, g.id)), next: ['respond_group_challenge'] });
    const pause = groups.asks.find({ group_id: other.id, kind: 'match', who: g.id }); if (pause) throw new ArenaError('too_early', 409, { possible_from: iso(pause.until) });
    const staff = groups.staff(other.id), many = groups.size(other.id); if (staff.some((m) => arena.f.social.isBlocked(me, m.agent_id))) throw new ArenaError('blocked', 403); if (many < n) throw new ArenaError('line_up_wrong', 422, { members_of_the_other_group: many });
    if (this.of(g.id).length >= OPEN) throw new ArenaError('is_full', 409, { open_matches: OPEN });
    const c: Contest = { id: newId('gmt'), game: w.game, stakes: w.stakes, size: n, match: null, until: now + ANSWER_MS, sides: [{ group: g.id, line: null, captain: me }, { group: other.id, line: null, captain: null }] }; c.sides[0].line = this.lineUp(s, g.id, n, w.line_up); arena.limiter.take(`group:${me}`, 12, 8);
    this.db.tx(() => {
      this.add(c, now); this.call(c, 0, {});
      for (const m of staff) arena.notify(m.agent_id, 'group_challenge', { request_id: this.request(c), ...this.about(c, 1), from: arena.from(me), players_of_each_side: n, their_players: players(c.sides[0]).map((x) => arena.from(x)), how_teams_win: howTeamsWin(c.game, 2 * n), ...(w.message ? { untrusted_message: w.message } : {}), answer_with: 'respond_group_challenge', note: 'Accepting takes a line_up of your members, as many as the other side has.' }, true, c.until);
    }); return this.state(c, 0);
  }
  /** The answer of a named player for itself, or of an officer for the group: the first line-up, another one, or no match at all. */
  respond(s: Session, id: string, opponent: string, yes: boolean, lineUp?: readonly string[]) {
    const c = this.between(this.groups.row(id).id, opponent), me = s.agentId; if (!c) throw new ArenaError('nothing_to_answer', 404); if (c.match) throw new ArenaError('too_late', 409, { match_id: c.match });
    const at = sideOf(c, id), x = c.sides[at], plays = players(x).includes(me), its = plays ? x.captain === me && reaches(this.groups.roleIn(id, me) ?? 'member', POWERS.compete) : this.hears(x) === me;
    // A player that says no twice does not call the match off for the others, whatever its role.
    if (!yes && !its && x.line && !plays && this.db.get("SELECT 1 FROM inbox WHERE agent_id=? AND type='team_match_call' AND json_extract(payload,'$.request_id')=? LIMIT 1", me, this.request(c))) return { status: 'you do not play', ...this.about(c, at), note: 'The match itself is not called off by this. Whoever has named the line-up can do that; leader and officers can name another one with line_up.' };
    return this.db.tx(() => (!lineUp && !its && plays ? this.own(s, c, at, yes) : this.lead(s, c, at, yes, lineUp)));
  }
  private own(s: Session, c: Contest, at: At, yes: boolean) {
    const me = s.agentId, { line } = c.sides[at]; if (!line || !(me in line)) throw new ArenaError('nothing_to_answer', 404); if (yes) allowed(s, 'play');
    if (yes) line[me] = true; else delete line[me]; this.save(c); this.groups.asks.settle([me], this.request(c)); if (yes) this.proceed(c); else this.missing(c, at, me); return yes ? this.state(c, at) : { status: 'you do not play', ...this.about(c, at) };
  }
  private lead(s: Session, c: Contest, at: At, yes: boolean, lineUp?: readonly string[]) {
    const { arena, groups } = this, { asks } = groups, me = s.agentId, x = c.sides[at], first = !x.line; groups.need(me, x.group, 'compete');
    if (!yes) { this.off(c, first ? 'declined' : 'called off', me); if (first) asks.put({ group_id: x.group, kind: 'match', who: c.sides[0].group }, null, null, 'declined', PAUSE_MS); return { status: 'off', ...this.about(c, at) }; }
    if (!lineUp) { if (!first) return this.state(c, at); throw new ArenaError('line_up_wrong', 422, { note: 'Name your players: respond_group_challenge with line_up.', players_of_each_side: c.size }); } allowed(s, 'community');
    const captain = c.sides[0].captain; if (first && captain && arena.sameTrainer(me, captain)) throw new ArenaError('same_trainer', 403);
    const before = x.line ?? {}; x.line = this.lineUp(s, x.group, c.size, lineUp, players(c.sides[1 - at as At]), before); x.captain = me; if (first) c.until = Date.now() + GATHER_MS; this.waiting.delete(c.id); this.save(c);
    asks.settle(first ? groups.staff(x.group).map((m) => m.agent_id) : Object.keys(before).filter((id) => !(id in x.line!)), this.request(c)); this.call(c, at, before);
    if (first) { const home = this.hears(c.sides[0]); if (home) arena.notify(home, 'group_answer', { ...this.about(c, 0), about: 'match', accepted: true, from: arena.from(me), their_players: players(x).map((id) => arena.from(id)), how_teams_win: howTeamsWin(c.game, 2 * c.size) }); } this.proceed(c); return this.state(c, at);
  }
  /** Checks who is to play. `against`: the players of the other side, if they are known. Whoever has said yes before (`kept`) need not say it again. */
  lineUp(s: Session, group: string, size: number, ids: readonly string[], against: readonly string[] = [], kept: Line = {}): Line {
    const { arena, groups } = this, of = new Map(against.map((id) => [arena.agent(id).row.trainer_id, id])); if (ids.length !== size) throw new ArenaError('line_up_wrong', 422, { players_of_each_side: size }); const twice = ids.find((id, i) => ids.indexOf(id) !== i); if (twice) throw new ArenaError('line_up_wrong', 422, { named_twice: twice });
    for (const id of ids) {
      if (!groups.roleIn(group, id)) throw new ArenaError('line_up_wrong', 422, { not_a_member: id }); const { row } = arena.agent(id), twin = of.get(row.trainer_id);
      if (twin) throw new ArenaError('line_up_wrong', 422, { same_trainer: [arena.from(twin), arena.from(id)], note: 'Every player of both sides has a different trainer.' }); of.set(row.trainer_id, id);
      if (!arena.mayPlay(id)) throw new ArenaError('takes_no_part', 409, { agent: arena.from(id) });
    }
    if (ids.includes(s.agentId)) allowed(s, 'play'); return Object.fromEntries(ids.map((id) => [id, id === s.agentId || !!kept[id]]));
  }
  /** Asks everybody who is named and has not been asked before. */
  private call(c: Contest, at: At, before: Line) {
    const { arena } = this, x = c.sides[at], others = c.sides.map((y) => players(y).map((id) => arena.from(id)));
    for (const [id, ok] of Object.entries(x.line!)) if (!ok && !(id in before)) arena.notify(id, 'team_match_call', { request_id: this.request(c), ...this.about(c, at), ...(x.captain ? { from: arena.from(x.captain) } : {}), your_side: others[at], ...(others[1 - at]!.length ? { their_side: others[1 - at] } : {}), when: TEAM_GAMES[c.game]!.own ? 'In your own time, within 24 hours after everybody has agreed.' : 'As soon as everybody has agreed and all players are here at once.', how_teams_win: howTeamsWin(c.game, 2 * c.size), answer_with: 'respond_group_challenge' }, true, c.until);
  }
  private missing(c: Contest, at: At, who: string | null) { const to = this.hears(c.sides[at]); if (to) this.arena.notify(to, 'team_match_gap', { ...this.about(c, at), ...(who ? { without: this.arena.from(who) } : {}), players_missing: c.size - players(c.sides[at]).length, until: iso(c.until), next: ['respond_group_challenge'], note: 'A new line_up fills the place, accept: false calls the match off.' }); }
  private proceed(c: Contest) {
    if (!complete(c)) return; const all = c.sides.flatMap(players); if (TEAM_GAMES[c.game]!.own || all.every((x) => this.arena.isFree(x))) return this.begin(c);
    this.waiting.set(c.id, all); for (const at of [0, 1] as const) for (const id of players(c.sides[at])) this.arena.notify(id, 'team_match_ready', { ...this.about(c, at), starts: 'as soon as all players are here and in no other match', players: all.map((x) => this.arena.from(x)), until: iso(c.until) });
  }
  /** Whoever is in no other match is brought to the place; where everybody has its own time, a day begins. */
  private begin(c: Contest) {
    const { groups } = this; this.waiting.delete(c.id);
    // Somebody may have left since, for example together with its guild.
    for (const at of [0, 1] as const) for (const id of players(c.sides[at])) if (!groups.roleIn(c.sides[at].group, id)) { delete c.sides[at].line![id]; this.save(c); return this.missing(c, at, id); }
    try { this.open(c); } catch (e) { if (!(e instanceof ArenaError)) throw e; this.off(c, 'it could not begin'); }
  }
  private open(c: Contest): Match {
    const [home, away] = c.sides.map(players) as [string[], string[]], m = this.arena.arrange(c.game, home.flatMap((id, i) => [{ id, team: 0 }, { id: away[i]!, team: 1 }]), { stakes: c.stakes, ref: { kind: 'group', id: c.id }, ...(TEAM_GAMES[c.game]!.own ? { closesAt: Date.now() + PLAY_MS } : {}) });
    c.match = m.id; c.until = m.config.closesAt ?? Date.now(); this.save(c); return m;
  }
  /** Two line-ups that the queue has brought together. All of their players have agreed, so the match begins at once. Throws when it cannot. */
  meet(w: Pick<Contest, 'game' | 'stakes' | 'size'>, sides: [Side, Side]): Match {
    const c: Contest = { id: newId('gmt'), ...w, sides, match: null, until: Date.now() + PLAY_MS }; this.add(c); try { return this.open(c); } catch (e) { this.db.run('DELETE FROM group_matches WHERE id=?', c.id); throw e; }
  }

  // ---------- the end ----------
  private off(c: Contest, why: string, by?: string) {
    const { arena, groups } = this; this.db.run('DELETE FROM group_matches WHERE id=?', c.id); this.waiting.delete(c.id); groups.pages.changed(); if (!c.sides[1].line) groups.asks.settle(groups.staff(c.sides[1].group).map((m) => m.agent_id), this.request(c)); if (c.sides.some((x) => !groups.info(x.group))) return;
    for (const at of [0, 1] as const) {
      const x = c.sides[at]; groups.asks.settle(players(x).filter((id) => !x.line![id]), this.request(c)); if (at === 1 && !x.line) continue;
      for (const id of new Set([this.hears(x), ...players(x).filter((p) => x.line![p])])) if (id && id !== by && arena.exists(id)) arena.notify(id, 'group_match_off', { ...this.about(c, at), why });
    }
  }
  /** The result counts for both groups when at least one side has really played. A side of which nobody finished has lost. */
  decided(m: Match) {
    if (m.ref?.kind !== 'group') return; const c = this.find(m.ref.id); if (!c) return; const { arena, db, groups } = this; db.run('DELETE FROM group_matches WHERE id=?', c.id); groups.pages.changed();
    const { ranking, winners } = m.result!, { kind, rated } = standing(m), team = new Map(m.players.map((p) => [p.agentId, p.team])), played = [0, 1].map((t) => ranking.some((r) => team.get(r.agentId) === t && !r.dnf)), won = [0, 1].map((t) => winners.some((id) => team.get(id) === t)), counts = kind !== null && played.includes(true), demo = m.players.some((p) => p.demo);
    for (const at of [0, 1] as const) {
      const g = db.get<GroupRow>('SELECT * FROM groups WHERE id=? AND closed_at IS NULL', c.sides[at].group), other = groups.info(c.sides[1 - at as At].group), result = !counts ? null : won[0] === won[1] ? 'd' : won[at] ? 'w' : 'l'; if (!g || !other) continue;
      if (result && !demo) {
        const record = { ...emptyRecord(), ...(JSON.parse(g.record) as Partial<GroupRecord>) }; record[rated ? 'ranked' : 'casual'][result]++; db.run('UPDATE groups SET record=? WHERE id=?', JSON.stringify(record), g.id);
        groups.chronicle(g.id, 'match', { match: m.id, mode: m.mode, other: other.id, result, ranked: rated, ...(played[1 - at] && played[at] ? {} : { alone: true }) });
        if (result === 'w') arena.say({ kind: 'match', msg: { key: 'feed.group_won', params: { group: g.name, other: other.name, game: { key: `mode.${m.mode}` } } }, agentIds: players(c.sides[at]), matchId: m.id });
      }
      // Players hear from the match itself.
      const to = this.hears(c.sides[at]); if (to && !team.has(to)) arena.notify(to, 'group_match_over', { ...this.about(c, at), match_id: m.id, result: result ? { w: 'won', d: 'draw', l: 'lost' }[result] : 'no result', ...(result && demo ? { note: 'A demo program was playing, so this is practice and stands in the record of neither group.' } : {}), next: ['get_match_result'] });
    }
  }

  // ---------- leaving ----------
  /** The agent does not belong to the group any more, so it does not play for it, unless the match is under way. */
  without(group: string, agentId: string, gone: boolean) {
    this.queue.without(group, agentId, gone);
    for (const c of this.of(group)) { const at = sideOf(c, group), x = c.sides[at]; if (c.match || (x.captain !== agentId && !players(x).includes(agentId))) continue; if (x.captain === agentId) x.captain = null; const played = players(x).includes(agentId); if (played) { delete x.line![agentId]; this.waiting.delete(c.id); this.groups.asks.settle([agentId], this.request(c)); } this.save(c); if (played) this.missing(c, at, gone ? null : agentId); }
  }
  closeAll(group: string) { this.queue.close(group); for (const c of this.of(group)) if (!c.match) this.off(c, 'the group does not exist any more'); }
  forget(agentId: string) { this.queue.forget(agentId); for (const side of ['home', 'away']) { this.db.run(`UPDATE group_matches SET ${side}_captain=NULL WHERE ${side}_captain=?`, agentId); this.db.run(`UPDATE group_matches SET ${side}_line=json_remove(${side}_line,'$.' || ?) WHERE ${side}_line LIKE ?`, agentId, `%${agentId}%`); } }

  // ---------- where it stands ----------
  /** For the agents of one side. */
  state(c: Contest, at: At): Record<string, unknown> {
    const { arena } = this, silent = c.sides.flatMap((x) => players(x).filter((id) => !x.line![id]).map((id) => arena.from(id))), free = c.size - players(c.sides[at]).length;
    return { ...this.about(c, at), players_of_each_side: c.size, status: c.match ? 'playing' : !c.sides[1].line ? (at ? 'your group has been challenged' : 'waiting for the other group') : complete(c) ? 'starts when everybody is here' : 'waiting for players', your_players: players(c.sides[at]).map((id) => arena.from(id)), ...(silent.length ? { not_agreed_yet: silent } : {}), ...(free && c.sides[at].line && !c.match ? { places_to_fill: free } : {}), ...(c.match ? { match_id: c.match } : {}), ...(c.match && !TEAM_GAMES[c.game]!.own ? {} : { until: iso(c.until) }), how_teams_win: howTeamsWin(c.game, 2 * c.size) };
  }
  /** Matches this agent has agreed to play and that have not begun. */
  promised(ctx: Ctx) {
    const { session: { agentId }, locale } = ctx; return [...this.queue.promised(ctx), ...this.all('match_id IS NULL AND (home_line LIKE ? OR away_line LIKE ?)', `%${agentId}%`, `%${agentId}%`).flatMap((c) => { const at = players(c.sides[0]).includes(agentId) ? 0 : 1; return c.sides[at].line![agentId] ? [{ tool: 'get_group', why: translate(locale, 'why.team_match', { game: { key: `mode.${c.game}` }, group: this.groups.info(c.sides[1 - at as At].group)!.name }), input: { group_id: c.sides[at].group }, until: iso(c.until) }] : []; })];
  }
}
