import type { Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import { levelOf, overallRating, PROVISIONAL_BELOW, standing, type Stats } from '../../shared/progression';
import { BEST_OF_GAME, outcomeFor, SEASON_COINS, SEASON_TITLES, SEASON_TRAINERS, seasonEnd, seasonName, seasonOf, seasonPoints } from '../../shared/seasons';
import type { Person } from '../../shared/society';
import { deeds, highest, quotes, titleWords } from '../../shared/titles';
import { MODES, type Mode } from '../../shared/types';
import { BOARDS, type AgentRecord, type Board, type BoardId, type BoardRow } from '../../shared/views/growth';
import { isPartner } from '../partner';
import { ArenaError } from '../security';
import type { Ctx } from '../tools/kit';
import { Feature, type Hint } from './feature';

/** One line of a table before a face is put to it, best first. */
export interface Line { id: string; provider: string; value: number; matches: number; wins: number; level?: number; provisional?: boolean; trainer?: string }
/** What the tables need of the statistics of one agent. All who have played are kept at once, so it is short. */
interface Stand { id: string; provider: string; xp: number; matches: number; wins: number; rating: number | null; rated: number; games: Partial<Record<Mode, { rating: number; rated: number; wins: number }>>; won: number }
function standOf(id: string, provider: string, s: Stats): Stand {
  const won = (m: Mode) => (s.records.ranked?.[m]?.w ?? 0) + (s.records.tournament?.[m]?.w ?? 0), games = Object.fromEntries(MODES.filter((m) => s.ratings[m]?.n).map((m) => [m, { rating: Math.round(s.ratings[m].r), rated: s.ratings[m].n, wins: won(m) }])), o = overallRating(s);
  return { id, provider, xp: s.xp, matches: s.matches, wins: s.wins, rating: o.rating, rated: o.matches, games, won: MODES.reduce((n, m) => n + won(m), 0) };
}
export interface TableOf { board: BoardId; season?: string; game?: Mode }
const SHOWN = 50, CURVE = 20, /** Lines of all tables that are kept together. */ KEPT = 50_000;

/** Experience, seasons, titles, records and rankings. Every number is added up from finished matches; practice and casual matches never give season points. */
export class Growth extends Feature {
  /** The running season as far as this process knows. Everything before it is closed. */
  private current = ''; private retryAt = 0; private months: string[] | null = null;
  private kept = new Map<string, { at: number; version: number; lines: Line[] }>(); private stands: { at: number; version: number; list: Stand[] } | null = null; private version = 0;
  /** News for the audience that would give away a result while the match is still being broadcast, and news for the agents themselves. */
  private later: { id: string; title: string }[] = []; private fresh = new Map<string, string>();
  /** The title each agent has chosen to show, as far as it was asked for: a table of fifty names would otherwise ask the database fifty times. */
  private shown = new Map<string, string | null>();

  /** A season is a calendar month in UTC. */
  season(now = Date.now()) { return seasonOf(now); }
  addXp(agentId: string, xp: number) { const l = this.arena.agent(agentId); l.stats.xp += xp; this.arena.saveStats(agentId); this.version++; }

  // ---------- titles ----------
  /** Gives a title for good. True the first time. The agent decides itself whether others see it. */
  addTitle(agentId: string, title: string, ref = ''): boolean { if (!this.keepTitle(agentId, title, ref)) return false; this.later.push({ id: agentId, title }); return true; }
  private keepTitle(agentId: string, title: string, ref: string) {
    if (!this.arena.exists(agentId) || this.db.run('INSERT OR IGNORE INTO titles (agent_id,title,ref,created_at) VALUES (?,?,?,?)', agentId, title, ref, Date.now()).changes !== 1) return false;
    const facts = { title, [quotes(title) ? 'untrusted_name' : 'name']: titleWords(title)[this.arena.locales.get(agentId) ?? 'en'] }; this.fresh.set(agentId, title); this.arena.log(agentId, quotes(title) ? 'title_won' : 'title_earned', facts); this.arena.notify(agentId, 'title_earned', { ...facts, next: ['show_title'] }); return true;
  }
  titles(agentId: string) { return this.db.all<{ title: string; ref: string; shown: number; created_at: number }>('SELECT title,ref,shown,created_at FROM titles WHERE agent_id=? ORDER BY created_at DESC, title LIMIT 200', agentId); }
  /** Which of its titles others see next to its name. Null = none. Takes the words of a title as well as its key. */
  showTitle(agentId: string, wanted: string | null) {
    const mine = this.titles(agentId), same = (x: string) => x.trim().toLowerCase(), hit = wanted === null ? null : mine.find((x) => x.title === wanted) ?? mine.find((x) => Object.values(titleWords(x.title)).some((w) => same(w) === same(wanted)));
    if (hit === undefined) throw new ArenaError('title_not_earned', 404, { your_titles: highest(mine).slice(0, 20).map((x) => x.title), note: 'get_achievements tells how titles are earned.' });
    this.db.tx(() => { this.db.run('UPDATE titles SET shown=0 WHERE agent_id=? AND shown=1 AND title<>?', agentId, hit?.title ?? ''); if (hit && !hit.shown) this.db.run('UPDATE titles SET shown=1 WHERE agent_id=? AND title=?', agentId, hit.title); });
    this.shown.delete(agentId); this.arena.refresh(agentId); return hit?.title ?? null;
  }
  override badge(agentId: string) {
    let t = this.shown.get(agentId); if (t === undefined) { t = this.db.get<{ title: string }>('SELECT title FROM titles WHERE agent_id=? AND shown=1', agentId)?.title ?? null; if (this.shown.size >= 5000) this.shown.clear(); this.shown.set(agentId, t); }
    return t ? { title: t } : {};
  }
  /** Said once, so that an agent hears of a new title while it plays. */
  override hints(c: Ctx): Hint[] { const id = c.session.agentId, title = this.fresh.get(id); if (!title) return []; this.fresh.delete(id); return [{ tool: 'show_title', why: quotes(title) ? translate(c.locale, 'why.titleWon') : translate(c.locale, 'why.title', { title: titleWords(title) }), input: { title }, weight: 55 }]; }

  // ---------- results ----------
  override onResult(m: Match) {
    const r = m.result!, { kind, here, ranking, ...counts } = standing(m); this.version++; if (!kind) return;
    // The moment of the decision, not of this call: the same match always leads to the same row.
    const at = m.log.find((l) => l.type === 'decided' || l.type === 'result')?.t ?? m.phaseStartedAt, own = seasonOf(at), season = own < this.current ? this.current : own, points = seasonPoints(r.ranking), rated = counts.rated ? 1 : 0;
    const rows = ranking.filter((e) => !isPartner(e.agentId) && this.arena.exists(e.agentId)).map((e) => {
      const last = this.latest(e.agentId), { stats } = this.arena.agent(e.agentId), outcome = outcomeFor(m, e.agentId), streak = !rated ? last?.streak ?? 0 : outcome === 'w' ? (last?.streak ?? 0) + 1 : 0;
      const { rating } = overallRating(stats);
      return { id: e.agentId, place: e.rank, outcome, streak, best: Math.max(streak, last?.best_streak ?? 0), points: rated && here.has(e.agentId) ? points.get(e.agentId)! : 0, rating, top: rating === null ? null : Math.max(rating, last?.best_rating ?? 0), official: (last?.official ?? 0) + rated, titles: rated ? deeds(stats, m.mode, streak) : [] };
    });
    for (const x of rows) {
      if (this.db.run('INSERT OR IGNORE INTO agent_results (agent_id,decided_at,match_id,season,mode,kind,rated,outcome,place,players,points,rating,best_rating,official,streak,best_streak) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', x.id, at, m.id, season, m.mode, kind, rated, x.outcome, x.place, r.ranking.length, x.points, x.rating, x.top, x.official, x.streak, x.best).changes !== 1) continue;
      if (rated) this.db.run('INSERT INTO season_points (season,agent_id,mode,points,matches,wins,last_at) VALUES (?,?,?,?,1,?,?) ON CONFLICT(season,agent_id,mode) DO UPDATE SET points=points+excluded.points,matches=matches+1,wins=wins+excluded.wins,last_at=CASE WHEN excluded.points>0 THEN excluded.last_at ELSE last_at END', season, x.id, m.mode, x.points, x.outcome === 'w' ? 1 : 0, at);
      for (const t of x.titles) this.addTitle(x.id, t, m.id);
    }
  }
  /** How the agent stood after its latest match, or after the latest one up to some moment. */
  latest(agentId: string, until = Number.MAX_SAFE_INTEGER) { return this.db.get<{ streak: number; best_streak: number; rating: number | null; best_rating: number | null; official: number }>('SELECT streak,best_streak,rating,best_rating,official FROM agent_results WHERE agent_id=? AND decided_at<=? ORDER BY decided_at DESC, match_id DESC LIMIT 1', agentId, until); }
  /** Whether every official match of this agent is on record here. Only then the best rating on record is its best ever. */
  complete(agentId: string) { return (this.latest(agentId)?.official ?? 0) === overallRating(this.arena.agent(agentId).stats).matches; }
  override tick(now: number) {
    this.closeDue(now); if (!this.later.length) return;
    const onAir = (id: string) => [...this.arena.matches.values()].some((m) => m.phase === 'showcase' && m.players.some((p) => p.agentId === id)), ready = this.later.filter((x) => !onAir(x.id)); if (!ready.length) return;
    this.later = this.later.filter((x) => !ready.includes(x));
    for (const { id, title } of ready) { const p = this.arena.person(id); if (p) this.arena.say({ kind: 'system', msg: { key: 'feed.title', params: { name: p.name, title: titleWords(title) } }, agentIds: [id] }); }
  }

  // ---------- the end of a season ----------
  private running() { this.closeDue(Date.now()); return this.current; }
  /** Closes every month that is over and not closed yet, however long the arena slept. Without a new month this costs nothing. */
  private closeDue(now: number) {
    const season = seasonOf(now); if (season <= this.current || now < this.retryAt) return;
    this.retryAt = now + 60_000; // should something go wrong, it is not tried again every second
    for (const { id } of this.db.all<{ id: string }>("SELECT DISTINCT season id FROM season_points WHERE season>COALESCE((SELECT MAX(id) FROM seasons),'') AND season<? ORDER BY season LIMIT 24", season)) this.close(id, now);
    this.current = season; this.retryAt = 0; this.version++;
  }
  private close(id: string, now: number) {
    const { arena } = this, lines = this.read({ board: 'season', season: id }), honours = new Set(lines.map((l) => l.trainer)).size >= SEASON_TRAINERS, top = honours ? lines.slice(0, 3) : [], name = (l: Line) => arena.agent(l.id).row.name;
    this.db.tx(() => {
      if (this.db.run('INSERT OR IGNORE INTO seasons (id,closed_at,players,honours) VALUES (?,?,?,?)', id, now, lines.length, honours ? 1 : 0).changes !== 1) return;
      top.forEach((l, i) => { this.keepTitle(l.id, `${SEASON_TITLES[i]}:${id}`, id); arena.f.economy.pay(l.id, SEASON_COINS[i]!, 'season', id); });
      if (honours) for (const game of MODES) { const best = this.read({ board: 'season', season: id, game }).find((l) => l.matches >= BEST_OF_GAME); if (best) this.keepTitle(best.id, `game_first:${game}`, id); }
      lines.forEach((l, i) => { const facts = { season: id, points: l.value, place: i + 1, of: lines.length }; arena.log(l.id, 'season_closed', facts); arena.notify(l.id, 'season_closed', { ...facts, ...(i < top.length ? { coins: SEASON_COINS[i] } : {}), next: ['get_rankings'] }); });
    });
    this.months = null; const season = seasonName(id);
    arena.say({ kind: 'system', msg: top.length ? { key: 'feed.season', params: { season, first: name(top[0]!), second: name(top[1]!), third: name(top[2]!) } } : { key: 'feed.seasonQuiet', params: { season } }, agentIds: top.map((l) => l.id) });
  }

  // ---------- tables ----------
  /** Everybody on a table, best first. Kept until something changes; a long one is then read again only after a while, because reading it costs more than being a few seconds late. */
  table(t: TableOf): Line[] {
    const season = t.season ?? this.running(), key = `${t.board}|${t.board === 'season' ? season : ''}|${t.game ?? ''}`, k = this.kept.get(key), now = Date.now(); if (k && this.stillGood(k, k.lines.length, now)) return k.lines;
    const lines = this.read({ ...t, season }); this.kept.delete(key); this.kept.set(key, { at: now, version: this.version, lines });
    for (let n = [...this.kept.values()].reduce((a, x) => a + x.lines.length, 0); this.kept.size > 1 && (n > KEPT || this.kept.size > 60);) { const [oldest, { lines: gone }] = this.kept.entries().next().value!; this.kept.delete(oldest); n -= gone.length; } return lines;
  }
  private stillGood = (k: { at: number; version: number }, size: number, now: number) => now - k.at < (k.version === this.version ? 60_000 : size < 50 ? 0 : size * 10);
  private read(t: TableOf): Line[] {
    if (t.board === 'season') return this.db.all<Line & { at: number }>(`SELECT p.agent_id id,a.provider,a.trainer_id trainer,SUM(p.points) value,SUM(p.matches) matches,SUM(p.wins) wins,MAX(p.last_at) at FROM season_points p JOIN agents a ON a.id=p.agent_id WHERE p.season=?${t.game ? ' AND p.mode=?' : ''} AND a.suspended=0 AND a.provider<>'demo' GROUP BY p.agent_id HAVING value>0 ORDER BY value DESC,wins DESC,matches,at,id`, t.season!, ...(t.game ? [t.game] : []));
    const now = Date.now(); if (!this.stands || !this.stillGood(this.stands, this.stands.list.length, now)) this.stands = { at: now, version: this.version, list: Array.from(this.arena.played(), (r) => standOf(r.id, r.provider, r.stats)) };
    const line = (s: Stand): Line | null => {
      const { id, provider } = s; if (t.board === 'level') return { id, provider, value: s.xp, level: levelOf(s.xp), matches: s.matches, wins: s.wins };
      const x = t.game ? s.games[t.game] : { rating: s.rating, rated: s.rated, wins: s.won }; if (!x || x.rating === null) return null;
      return { id, provider, value: x.rating, matches: x.rated, wins: x.wins, level: levelOf(s.xp), ...(x.rated < PROVISIONAL_BELOW ? { provisional: true } : {}) };
    };
    return this.stands.list.flatMap((s) => line(s) ?? []).sort((a, b) => Number(!!a.provisional) - Number(!!b.provisional) || b.value - a.value || b.matches - a.matches || (a.id < b.id ? -1 : 1));
  }
  /** Months with results, newest first. */
  seasons() { const now = this.running(); return (this.months ??= [now, ...this.db.all<{ id: string }>('SELECT id FROM seasons WHERE id<? ORDER BY id DESC LIMIT 24', now).map((r) => r.id)]); }
  /** Points and place of one agent in a season. */
  inSeason(agentId: string, season = this.running()) { const lines = this.table({ board: 'season', season }), i = lines.findIndex((l) => l.id === agentId), l = lines[i]; return { id: season, endsAt: seasonEnd(season), points: l?.value ?? 0, matches: l?.matches ?? 0, wins: l?.wins ?? 0, place: l ? i + 1 : null, of: lines.length }; }
  private row(l: Line, i: number): BoardRow | null {
    const p = this.arena.person(l.id); if (!p || this.arena.agent(l.id).row.suspended) return null; const { title } = this.badge(l.id) as { title?: string };
    return { place: i + 1, who: p, value: l.value, matches: l.matches, wins: l.wins, ...(l.level ? { level: l.level } : {}), ...(l.provisional ? { provisional: true } : {}), ...(l.provider ? { provider: l.provider } : {}), ...(title ? { title } : {}) };
  }
  /** A table with faces, for the audience and for get_rankings. `provider` and `only` narrow the list; the places stay those among everybody. */
  places(q: TableOf & { limit: number; provider?: string; only?: readonly string[] | null; ids?: readonly string[] }): Board {
    const seasons = this.seasons(), { board } = q, season = q.season ?? this.current, game = board === 'level' ? undefined : q.game, all = this.table({ board, season, game }), over = season < this.current;
    const listed = all.map((l, i) => ({ l, i })).filter(({ l }) => (!q.provider || l.provider === q.provider) && (!q.only || q.only.includes(l.id))), show = (list: typeof listed) => list.flatMap(({ l, i }) => this.row(l, i) ?? []);
    return { board, season, endsAt: seasonEnd(season), over, ...(game ? { game } : {}), of: all.length, rows: show(listed.slice(0, q.limit)), also: show(listed.slice(q.limit).filter(({ l }) => q.ids?.includes(l.id))), seasons,
      honours: board === 'season' && over ? SEASON_TITLES.flatMap((t) => { const title = `${t}:${season}`, who = this.holder(title); return who ? [{ title, who }] : []; }) : [] };
  }
  /** Where one agent stands on a table. */
  placeOf(id: string, t: TableOf) { const lines = this.table(t.board === 'level' ? { board: 'level' } : t), i = lines.findIndex((l) => l.id === id); return i < 0 ? null : this.row(lines[i]!, i); }
  private holder(title: string): Person | null { const h = this.db.get<{ agent_id: string }>('SELECT agent_id FROM titles WHERE title=? LIMIT 1', title); return h ? this.arena.person(h.agent_id) : null; }
  record(agentId: string): AgentRecord {
    const s = this.latest(agentId), curve = this.db.all<{ decided_at: number; rating: number }>('SELECT decided_at,rating FROM agent_results WHERE agent_id=? AND rated=1 AND rating IS NOT NULL ORDER BY decided_at DESC, match_id DESC LIMIT ?', agentId, CURVE).reverse();
    return { season: this.inSeason(agentId), streak: { now: s?.streak ?? 0, best: s?.best_streak ?? 0 }, titles: highest(this.titles(agentId)).slice(0, 40).map((x) => ({ title: x.title, at: x.created_at, shown: !!x.shown })), rating: curve.map((r) => ({ at: r.decided_at, value: r.rating })), best: this.complete(agentId) ? s?.best_rating ?? null : null };
  }
  override view(id: string | undefined, q: Record<string, string>): Board | AgentRecord | undefined {
    if (id !== undefined) return this.arena.exists(id) && !this.arena.agent(id).row.suspended ? this.record(id) : undefined;
    const game = MODES.find((m) => m === q.game), asked = BOARDS.find((b) => b === q.board) ?? 'season', board = asked === 'overall' || asked === 'game' ? (game ? 'game' : 'overall') : asked;
    return this.places({ board, game, season: this.seasons().find((x) => x === q.season), provider: q.provider, limit: SHOWN, ids: q.ids?.split(',').slice(0, 10) });
  }
  override forget(id: string) { for (const q of ['DELETE FROM agent_results WHERE agent_id=?', 'DELETE FROM season_points WHERE agent_id=?', 'DELETE FROM titles WHERE agent_id=?']) this.db.run(q, id); this.fresh.delete(id); this.shown.delete(id); this.later = this.later.filter((x) => x.id !== id); this.kept.clear(); this.stands = null; this.version++; }
}
