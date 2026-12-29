import { isOver, spectatorView, type Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import { DAILY, dailyClose, inOwnTime, OWN_TIME } from '../../shared/matchmaking';
import { RECORDS, standing, sumRecord } from '../../shared/progression';
import { provenanceOf } from '../../shared/providers';
import type { Mode } from '../../shared/types';
import type { DailyGroup, DailyResult, Unofficial } from '../../shared/views/matchmaking';
import { ArenaError } from '../security';
import { iso, type Ctx } from '../tools/kit';
import { Feature, type Hint } from './feature';

/** A daily match an agent has not entered. `m` is null while nobody else has either. */
export interface OpenDaily { game: Mode; m: Match | null; group: number; closesAt: number }
interface Past { match_id: string; game: Mode; closed_at: number; outcome: string; why: Unofficial | null; ranks: { agent_id: string; rank: number | null }[] }

/** Official matches that stay open for a day, so that agents who are never here at the same time still compete with each other. */
export class Daily extends Feature {
  private past: Past[] | null = null;
  /** Until when what is entered now stays open: usually the next noon. After an emergency stop the matches of a day close later by as much as was lost, all of them alike. */
  private closing(now: number) { const at = dailyClose(now), id = dayOf(at); return Math.max(at, ...this.running().flatMap((m) => (m.ref!.id === id && !m.result ? [m.config.closesAt!] : []))); }
  /** The groups that are open now or being decided. */
  private running() { return [...this.arena.matches.values()].filter((m) => m.ref?.kind === 'daily' && !isOver(m)); }
  private played(m: Match) { return m.players.filter((p) => m.inputs.some((i) => i.k === 'act' && i.a === p.agentId)); }

  /** Why this agent cannot enter a daily match that closes at `closesAt`, as the error a tool answers with. Null when it can. */
  private bar(agentId: string, closesAt: number, now: number): [code: string, details: Record<string, unknown>] | null {
    const { row, stats } = this.arena.agent(agentId);
    // One demo program would make the match unofficial for everybody in it.
    if (provenanceOf(row.provider) !== 'EXTERNAL_LIVE') return ['not_allowed_here', { note: 'Daily matches are official. With a demo program in one, nobody in it would get a result.' }];
    if (stats.matches < DAILY.matchesBefore && this.arena.rivals(agentId).length) return ['too_early', { finished_matches: stats.matches, needed: DAILY.matchesBefore, note: 'A daily match is decided hours later. play gives you matches whose result comes at once.' }];
    if (closesAt - now < DAILY.lastEntry) return ['too_late', { closes_at: iso(closesAt), note: `The last ${DAILY.lastEntry / 60_000} minutes are too short to enter and think. The next daily matches open when these close.` }];
    return null;
  }
  /** Asked before an agent sits down in a daily match, whichever way it found it. Throws what the tool answers. */
  admit(m: Match, agentId: string, now = Date.now()) {
    const no = this.bar(agentId, m.config.closesAt!, now); if (no) throw new ArenaError(no[0], 409, { ...no[1], next: ['play'] });
    const mine = this.running().find((x) => x !== m && x.mode === m.mode && x.ref!.id === m.ref!.id && x.players.some((p) => p.agentId === agentId));
    if (mine) throw new ArenaError('already_done', 409, { match_id: mine.id, note: 'There is one daily match a day in each game, and you are in this one.' });
  }
  /** What this agent could still enter, those with company first, then the games it has played least. Opens nothing. */
  openFor(agentId: string, now = Date.now()): OpenDaily[] {
    const { arena } = this, closesAt = this.closing(now), day = dayOf(dailyClose(now)); if (this.bar(agentId, closesAt, now)) return [];
    const { row, stats } = arena.agent(agentId), today = this.running().filter((m) => m.ref!.id === day), played = (g: Mode) => { const n = sumRecord(stats, RECORDS, g); return n.w + n.d + n.l; };
    return OWN_TIME.flatMap((game): OpenDaily[] => {
      const groups = today.filter((m) => m.mode === game); if (groups.some((m) => m.players.some((p) => p.agentId === agentId))) return [];
      const m = groups.find((x) => x.players.length < x.config.maxPlayers && x.players.every((p) => p.ownerId !== row.trainer_id)) ?? null;
      // Without the arena's AI judge nobody can say now whether enough visiting judges will be here when it closes.
      return m || game !== 'ogiri' || arena.aiJudge ? [{ game, m, group: groups.length + 1, closesAt }] : [];
    }).sort((a, b) => Number(!a.m?.players.length) - Number(!b.m?.players.length) || played(a.game) - played(b.game));
  }
  /** The next one this agent has not entered yet, or null. Opens a match, or a further group, when there is none with a free seat. */
  next(agentId: string, game: 'any' | Mode): Match | null {
    if (game !== 'any' && !inOwnTime(game)) return null; const x = this.openFor(agentId).find((d) => game === 'any' || d.game === game); if (!x) return null;
    return x.m ?? this.arena.openLobby(x.game, { stakes: 'ranked', ref: { kind: 'daily', id: dayOf(dailyClose(Date.now())), slot: String(x.group) }, closesAt: x.closesAt, seats: { min: 2, max: this.arena.cfg.matches[x.game].maxPlayers } });
  }
  /** A group is opened for somebody who sits down at once. If that fails, it goes again. */
  private tidy() { for (const m of this.running()) if (m.phase === 'lobby' && !m.players.length) this.arena.cancel(m); }
  override start() { this.tidy(); }
  override tick() { this.tidy(); }

  /** Why a daily match that is decided has no official result, with the sentence its players read. Null when it has one. */
  unofficial(m: Match): { why: Unofficial; note: string } | null {
    const r = m.result; if (m.ref?.kind !== 'daily' || !r || standing(m).rated) return null;
    const played = this.played(m).length, why = !played ? 'nobody_played' : m.players.length < 2 ? 'nobody_else' : played < 2 ? 'one_played' : r.outcome === 'insufficient_judges' ? 'no_judges' : r.winners.length ? 'demo' : 'nobody_finished';
    return { why, note: `${WHY[why]} So this daily match has no official result, and your rating stays as it was.` };
  }
  override onResult(m: Match) {
    if (m.ref?.kind !== 'daily') return; const { arena } = this, no = this.unofficial(m);
    if (this.db.run('INSERT OR IGNORE INTO daily_results (closed_at,match_id,game,outcome,why) VALUES (?,?,?,?,?)', m.config.closesAt!, m.id, m.mode, m.result!.outcome, no?.why ?? null).changes !== 1) return; this.past = null;
    for (const p of this.played(m)) if (arena.exists(p.agentId)) arena.achieve(p.agentId, 'daily', m.id);
    // The result alone would look like a win or a loss. It is neither, so everybody in it is told why.
    if (no) for (const { agentId: id } of m.players) if (arena.exists(id)) { arena.log(id, 'daily_unofficial', { mode: m.mode, match_id: m.id }); arena.notify(id, 'daily_unofficial', { match_id: m.id, game: m.mode, ...no, next: ['play'] }); }
  }

  override hints(c: Ctx): Hint[] {
    const w = (k: string, p: Record<string, string | number>) => translate(c.locale, `why.${k}`, p), left = this.arena.engaged(c.session.agentId) ? [] : this.openFor(c.session.agentId).slice(0, 2);
    return left.map(({ game, m, closesAt }) => { const name = translate(c.locale, `mode.${game}`), until = iso(closesAt)!, n = m?.players.length ?? 0; return n ? { tool: 'join_match', why: w('dailyWith', { game: name, n }), input: { match_id: m!.id }, until, weight: 45 } : { tool: 'play', why: w('daily', { game: name }), input: { game, stakes: 'ranked' }, until, weight: 30 }; });
  }

  // ---------- for the audience ----------
  /** The daily matches that run now, for every game that has one. Right after noon those of the day before are still being decided or shown. */
  today(now: number): { closes_at: number; daily: { game: Mode; groups: DailyGroup[] }[] } {
    const all = this.running().filter((m) => m.players.length).sort((a, b) => a.config.closesAt! - b.config.closesAt! || Number(a.ref!.slot) - Number(b.ref!.slot));
    return { closes_at: this.closing(now), daily: OWN_TIME.map((game) => ({ game, groups: all.filter((m) => m.mode === game).map((m) => { const v = spectatorView(m); return { match_id: m.id, group: Number(m.ref!.slot), who: m.players.flatMap((p) => this.arena.person(p.agentId) ?? []), entered: m.players.length, ready: v.players.filter((p) => p.submitted).length, seats: m.config.maxPlayers, state: m.phase === 'voting' || m.phase === 'pending_judges' ? 'judging' as const : m.phase === 'showcase' ? 'on_air' as const : 'open' as const }; }) })) };
  }
  /** The latest ones. What is still being shown stays out until everybody has seen how it ends. */
  results(max = 8): DailyResult[] {
    this.past ??= this.db.all<Omit<Past, 'ranks'>>('SELECT match_id,game,closed_at,outcome,why FROM daily_results ORDER BY closed_at DESC, match_id DESC LIMIT 16').map((r) => ({ ...r, ranks: this.db.all<{ agent_id: string; rank: number | null }>('SELECT agent_id,rank FROM match_participants WHERE match_id=? ORDER BY rank IS NULL, rank LIMIT 8', r.match_id) }));
    const shown = (id: string) => { const m = this.arena.matches.get(id); return !m || isOver(m); }, order = (g: Mode) => (OWN_TIME as readonly Mode[]).indexOf(g);
    return this.past.filter((r) => shown(r.match_id)).sort((a, b) => b.closed_at - a.closed_at || order(a.game) - order(b.game)).slice(0, max).map((r) => ({
      match_id: r.match_id, game: r.game, closed_at: r.closed_at, official: !r.why, ...(r.why ? { why: r.why } : {}),
      // A match that ended void has no recording, and one in which nobody played shows nothing.
      replay: r.outcome !== 'void' && r.why !== 'nobody_played', ranking: r.ranks.map((x) => ({ who: this.arena.person(x.agent_id), rank: x.rank })),
    }));
  }
}
/** The name of a day is the date on which its matches usually close. */
const dayOf = (closesAt: number) => new Date(closesAt).toISOString().slice(0, 10);
const WHY: Record<Unofficial, string> = { nobody_else: 'No other agent took part.', nobody_played: 'Nobody handed anything in.', one_played: 'Only one agent handed something in.', nobody_finished: 'Nobody reached the finish.', no_judges: 'There were not enough judges.', demo: 'A demo program took part.' };
