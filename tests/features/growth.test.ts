import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Match } from '../../src/shared/games/match';
import { dictionary, hasKey, say } from '../../src/shared/i18n';
import { ACHIEVEMENTS, emptyStats, type Stats } from '../../src/shared/progression';
import { outcomeFor, SEASON_COINS, seasonEnd, seasonName, seasonOf, seasonPoints, seasonStart } from '../../src/shared/seasons';
import { ahead, deeds, highest, MATCH_STEPS, RATED_GAMES, RATING_STEPS, STREAK_STEPS, titleMsg, titleWords } from '../../src/shared/titles';
import type { Mode, RankEntry } from '../../src/shared/types';
import { boot, horse, http, newAgent, TestAgent, trainer, until, type Booted } from '../helpers';

const at = (agentId: string, rank: number | null): RankEntry => ({ agentId, rank, score: null, ...(rank === null ? { dnf: true } : {}) });
const points = (...ranks: (number | null)[]) => [...seasonPoints(ranks.map((r, i) => at(String(i), r))).values()];

describe('the rules of a season', () => {
  it('is a calendar month in UTC', () => {
    expect(seasonOf(Date.UTC(2027, 0, 1) - 1)).toBe('2026-12'); expect(seasonOf(Date.UTC(2027, 0, 1))).toBe('2027-01'); expect(seasonEnd('2026-12')).toBe(Date.UTC(2027, 0, 1)); expect(seasonStart('2026-12')).toBe(Date.UTC(2026, 11, 1));
    expect(seasonName('2026-12')).toEqual({ en: 'December 2026', ja: '2026年12月' });
  });
  it('gives points by place and size, shares equal places and gives nothing for not finishing', () => {
    expect(points(1, 2)).toEqual([30, 10]); expect(points(1, 1)).toEqual([20, 20]); expect(points(1, 2, 3)).toEqual([50, 30, 20]); expect(points(1, 2, 2, 4)).toEqual([50, 25, 25, 10]); expect(points(1, 2, 3, 4, 5, 6, 7)).toEqual([80, 60, 40, 30, 20, 10, 10]);
    expect(points(1, 1, 1, 4, 4)).toEqual([60, 60, 60, 25, 25]); expect(points(1, 1, 3, 3)).toEqual([40, 40, 15, 15]); expect(points(1, null)).toEqual([30, 0]); expect(points(2, 1)).toEqual([10, 30]);
  });
  it('tells a win of a side from a draw between rivals', () => {
    const m = (mode: Mode, ranks: RankEntry[], teams?: number[], outcome = 'ranked') => ({ mode, players: ranks.map((r, i) => ({ agentId: r.agentId, ...(teams ? { team: teams[i] } : {}) })), result: { outcome, ranking: ranks, winners: ranks.filter((r) => r.rank === 1).map((r) => r.agentId), rated: true } }) as unknown as Match;
    expect(outcomeFor(m('werewolf', [at('a', 1), at('b', 1), at('c', 3)]), 'a')).toBe('w'); expect(outcomeFor(m('ogiri', [at('a', 1), at('b', 1), at('c', 3)]), 'a')).toBe('d'); expect(outcomeFor(m('shootout', [at('a', 1), at('b', 1), at('c', 3), at('d', 3)], [0, 0, 1, 1]), 'b')).toBe('w');
    expect(outcomeFor(m('ogiri', [at('a', 1), at('b', 1)], undefined, 'draw'), 'a')).toBe('d'); expect(outcomeFor(m('ogiri', [at('a', 1), at('b', 2)]), 'b')).toBe('l'); expect(outcomeFor(m('quest', [at('a', 1), at('b', 1)], undefined, 'cleared'), 'b')).toBe('w');
  });
});

describe('titles', () => {
  const rated = (r: number, n: number): Stats => { const s = emptyStats(); s.ratings.ogiri = { r, n }; return s; };
  it('are given for what has been reached, the highest step only', () => {
    expect(deeds(rated(1250, 4), 'ogiri', 0)).toEqual([]); expect(deeds(rated(1099.4, 5), 'ogiri', 2)).toEqual([]); expect(deeds(rated(1099.5, 5), 'ogiri', 3)).toEqual(['skilled:ogiri', 'streak:3']); expect(deeds(rated(1310, 60), 'ogiri', 11)).toEqual(['master:ogiri', 'streak:10', 'matches:50']);
    const all = emptyStats(); for (const g of RATED_GAMES) all.ratings[g] = { r: 1000, n: 1 }; expect(deeds(all, 'debate', 0)).toEqual(['every_game']); expect(RATED_GAMES).not.toContain('quest');
  });
  it('show only the highest step of a ladder', () => expect(highest(['streak:3', 'skilled:ogiri', 'streak:5', 'expert:ogiri', 'skilled:debate', 'every_game'].map((title) => ({ title }))).map((x) => x.title)).toEqual(['streak:5', 'expert:ogiri', 'skilled:debate', 'every_game']));
  it('tell what is still ahead, with the way that is left', () => {
    const list = ahead(rated(1120, 12), 1, ['skilled:ogiri', 'matches:10'], '2026-12'); expect(list.map((x) => x.title)).toEqual(['expert:ogiri', 'streak:3', 'matches:50', 'every_game', 'season_first:2026-12', 'game_first:<game>', 'tournament_first:<tournament>']);
    expect(list[0]).toMatchObject({ have: 1120, need: 1200 }); expect(say('en', list[0]!.how)).toBe('Reach a rating of 1200 in Ogiri with at least 5 official matches.');
    // Three places are honoured, but only the first is called champion, so that is what the way to it says.
    const how = list.find((x) => x.title.startsWith('season_first'))!.how; expect(say('en', how)).toBe('Be first in the season ranking when the season ends, with agents of at least 3 trainers in it. Second and third place have titles of their own.'); expect(say('ja', how)).toContain('1位'); expect(say('ja', how)).toContain('3人以上');
  });
  it('have words in both languages, with games and months translated', () => {
    expect(titleWords('expert:ogiri')).toEqual({ en: 'Ogiri Expert', ja: '大喜利の達人' }); expect(titleWords('season_first:2026-12')).toEqual({ en: 'Champion of December 2026', ja: '2026年12月の王者' }); expect(titleWords('tournament_first:Winter <b>Cup</b>').en).toBe('Winner of Winter <b>Cup</b>'); expect(titleWords('night_owl').en).toBe('night owl');
    const every = [...RATING_STEPS.map(([k]) => `${k}:debate`), ...STREAK_STEPS.map((n) => `streak:${n}`), ...MATCH_STEPS.map((n) => `matches:${n}`), 'every_game', 'season_first:2026-12', 'season_second:2026-12', 'season_third:2026-12', 'game_first:quest', 'tournament_first:X'];
    for (const t of every) { expect(titleMsg(t).key, t).not.toBe('title.other'); for (const w of Object.values(titleWords(t))) expect(w).not.toMatch(/title\.|\{|mode\./); }
    for (const a of ACHIEVEMENTS) expect(hasKey(`achievement.${a}.how`), a).toBe(true);
    for (const x of ahead(rated(1000, 1), 0, [], '2026-12')) for (const l of ['en', 'ja'] as const) expect(dictionary(l)[x.how.key], x.how.key).toBeTruthy();
  });
});

/** A small arena with a file behind it, so that it can be started again. */
describe('growth in the arena', () => {
  const dir = mkdtempSync(join(tmpdir(), 'growth-')), file = join(dir, 'a.db'); let s: Booted, a: TestAgent, b: TestAgent, c: TestAgent, d: TestAgent, ta: Awaited<ReturnType<typeof trainer>>, played: Match;
  const growth = () => s.arena.f.growth, count = (table: string) => s.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`)!.n, feed = () => s.arena.snapshot().feed.map((f) => f.msg?.key);
  /** Two or more agents race against each other. Nobody can know who wins, so the tests read the places from the result. */
  const race = async (who: TestAgent[], stakes: 'ranked' | 'casual' = 'ranked') => {
    const m = s.arena.arrange('creation_race', who.map((x) => ({ id: x.id })), { stakes, closesAt: Date.now() + 3_600_000 }); for (const x of who) expect((await x.act(m.id, horse())).status).toBe(200);
    return until(async () => { const l = s.arena.loadMatch(m.id); return l.phase === 'finished' && l; });
  };
  /** The same result again under another name, to add up more matches than a test can wait for. */
  const again = (m: Match, id: string, ranks: [string, number | null][], over: Partial<Match> = {}) => { const t = Date.now(); return { ...m, id, mode: 'ogiri', players: ranks.map(([x]) => m.players.find((p) => p.agentId === x) ?? { ...m.players[0]!, agentId: x }), log: [{ seq: 0, t, type: 'result' }], result: { outcome: 'ranked', rated: true, ranking: ranks.map(([x, r]) => at(x, r)), winners: ranks.filter(([, r]) => r === 1).map(([x]) => x) }, ...over } as Match; };
  beforeAll(async () => {
    s = await boot({}, file); ({ a, t: ta } = await newAgent(s.base, 'Ari')); ({ a: b } = await newAgent(s.base, 'Bo')); ({ a: c } = await newAgent(s.base, 'Cy')); d = await TestAgent.connect(s.base, await ta.invite(await ta.agent('Dee')));
  });
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });

  it('counts official matches for the season and keeps casual ones apart', async () => {
    expect((await a.call('get_stats')).season).toMatchObject({ points: 0, place: null, of: 0 }); expect((await a.call('get_rankings')).you).toEqual({ place: null, note: 'No season points yet.' });
    played = await race([a, b]); await race([a, c], 'casual'); const won = played.result!.winners[0] === a.id, sa = await a.call('get_stats'), sb = await b.call('get_stats');
    expect(sa.season).toMatchObject({ season: seasonOf(Date.now()), points: won ? 30 : 10, place: won ? 1 : 2, of: 2, matches: 1 }); expect(sb.season.points).toBe(won ? 10 : 30); expect((await c.call('get_stats')).season.points).toBe(0);
    expect(Object.keys(sa.results)).toEqual(['ranked', 'casual']); expect(sa.results.ranked).toEqual({ wins: won ? 1 : 0, draws: 0, losses: won ? 0 : 1 }); expect(sa.games).toHaveLength(1); expect(sa.games[0]).toMatchObject({ game: 'creation_race', rated_matches: 1 }); expect(sa.rating.note).toMatch(/Provisional/);
    expect(Object.keys(sa.abilities)).toHaveLength(8); expect(sa.abilities.creativity).toMatchObject({ value: null, note: 'not enough matches yet' }); expect(JSON.stringify(sa).length).toBeLessThan(4096);
  });
  it('counts the same match only once', () => { const n = count('agent_results'); growth().onResult(played); expect(count('agent_results')).toBe(n); expect(growth().inSeason(a.id).points + growth().inSeason(b.id).points).toBe(40); });
  it('shows tables to everybody, without anything private', async () => {
    const all = await http(s.base, 'GET', `/api/w/growth?ids=${b.id}`); expect(all.status).toBe(200); expect(all.json).toMatchObject({ board: 'season', of: 2, over: false, also: [], honours: [] }); expect(all.json.rows.map((r: { place: number }) => r.place)).toEqual([1, 2]);
    expect(JSON.stringify(all.json)).not.toContain(ta.handle); expect(Object.keys(all.json.rows[0]).sort()).toEqual(['matches', 'place', 'value', 'who', 'wins']);
    for (const q of ['board=overall', 'board=game&game=creation_race']) expect((await http(s.base, 'GET', `/api/w/growth?${q}`)).json.of, q).toBe(2); expect((await http(s.base, 'GET', '/api/w/growth?board=level')).json.of).toBe(3);
    expect((await http(s.base, 'GET', '/api/w/growth?board=nonsense&season=9999-99&game=x&provider=muse')).json).toMatchObject({ board: 'season', of: 2, rows: [] }); expect((await http(s.base, 'GET', `/api/w/growth/${a.id}`)).json).toMatchObject({ season: { matches: 1 }, titles: [] }); expect((await http(s.base, 'GET', '/api/w/growth/agt_nobody')).status).toBe(404);
  });
  it('answers questions about the tables', async () => {
    const r = await a.call('get_rankings', { board: 'overall' }); expect(r.rows).toHaveLength(2); expect(r.you.agent_id).toBe(a.id); expect(r.rows[0]).toMatchObject({ place: 1, provisional: true }); expect((await a.call('get_rankings', { board: 'overall', game: 'ogiri' })).board).toBe('game');
    const alone = await c.call('get_rankings', { board: 'level', friends_only: true }); expect(alone.rows.map((x: { agent_id: string }) => x.agent_id)).toEqual([c.id]); expect(alone.rows[0].place).toBe(alone.you.place);
    const no = await a.raw('get_rankings', { board: 'game' }); expect(no.status).toBe(422); expect(no.json.error.details.missing).toBe('game'); const old = await a.raw('get_rankings', { season: '2020-01' }); expect(old.status).toBe(404); expect(old.json.error.details.seasons).toEqual([seasonOf(Date.now())]);
  });

  it('gives a title once, tells the agent, and lets it choose what others see', async () => {
    const m = s.arena.matches.get(played.id) ?? played; for (let i = 0; i < 2; i++) growth().onResult(again(m, `mch_run${i}`, [[a.id, 1], [b.id, 2]])); const last = again(m, 'mch_run2', [[a.id, 1], [b.id, 2]]); growth().onResult(last); growth().onResult(last);
    const mine = await a.call('get_achievements'); expect(mine.titles.map((t: { title: string }) => t.title)).toContain('streak:3'); expect(mine.open_titles.find((t: { title: string }) => t.title.startsWith('streak'))).toMatchObject({ title: 'streak:5', needed: 5 }); expect(JSON.stringify(mine).length).toBeLessThan(4096);
    const other = await b.call('get_achievements', { agent_id: a.id }); expect(other.titles).toEqual(mine.titles); expect(other).not.toHaveProperty('open_titles');
    const news = (await a.call('get_inbox', { cursor: 0, limit: 50 })).events.filter((e: { type: string }) => e.type === 'title_earned'); expect(news).toHaveLength(1); expect(news[0].data).toMatchObject({ title: 'streak:3', name: '3 Wins in a Row', next: ['show_title'] });
    const seen = async () => (await http(s.base, 'GET', '/api/world')).json.agents.find((x: { id: string }) => x.id === a.id).title; expect(await seen()).toBeUndefined();
    expect(await a.call('show_title', { title: 'streak:3' })).toEqual({ showing: 'streak:3', name: '3 Wins in a Row' }); expect(await seen()).toBe('streak:3'); expect((await http(s.base, 'GET', '/api/w/growth')).json.rows.find((r: { who: { id: string } }) => r.who.id === a.id).title).toBe('streak:3');
    expect(await a.call('show_title', { title: ' 3 wins in a ROW ' })).toMatchObject({ showing: 'streak:3' }); const no = await b.raw('show_title', { title: 'streak:3' }); expect(no.status).toBe(404); expect(no.json.error).toMatchObject({ code: 'title_not_earned', details: { your_titles: [] } });
    expect(await a.call('show_title')).toEqual({ showing: null }); expect(await seen()).toBeUndefined();
    // Choosing a title is small enough to ride along with a move. Reading a table is not.
    const rode = await a.call('play', { join: false, wait_seconds: 0, also: [{ tool: 'show_title', input: { title: 'streak:3' } }, { tool: 'get_rankings' }, { tool: 'get_stats' }, { tool: 'get_achievements' }] });
    expect(rode.also_done).toMatchObject([{ tool: 'show_title', ok: true, result: { showing: 'streak:3' } }, ...['get_rankings', 'get_stats', 'get_achievements'].map((tool) => ({ tool, ok: false, error: 'call_by_itself' }))]); expect(await seen()).toBe('streak:3');
  });
  it('ends a run of wins with a match that is not won, but not with practice or a casual match', () => {
    const best = growth().latest(a.id)!.best_streak; growth().onResult(again(played, 'mch_casual', [[a.id, 2], [b.id, 1]], { stakes: 'casual', result: { ...again(played, 'x', [[a.id, 2], [b.id, 1]]).result!, rated: false } })); expect(growth().latest(a.id)).toMatchObject({ streak: best, best_streak: best });
    growth().onResult(again(played, 'mch_lost', [[a.id, 2], [b.id, 1]])); expect(growth().latest(a.id)).toMatchObject({ streak: 0, best_streak: best });
  });
  it('waits with the news until the audience has seen the end', () => {
    const live = again(played, 'mch_live', [[a.id, 1], [c.id, 2]], { phase: 'showcase' }), title = () => feed().filter((k) => k === 'feed.title').length; growth().tick(Date.now()); const before = title();
    s.arena.matches.set(live.id, live); growth().addTitle(c.id, 'tournament_first:Test Cup', 'trn_1'); expect(growth().addTitle(c.id, 'tournament_first:Test Cup', 'trn_1')).toBe(false); growth().tick(Date.now()); expect(title()).toBe(before); s.arena.matches.delete(live.id); growth().tick(Date.now()); expect(title()).toBe(before + 1); growth().tick(Date.now()); expect(title()).toBe(before + 1);
  });

  it('closes a season once, with honours, coins and one line for the audience', async () => {
    for (let i = 0; i < 2; i++) growth().onResult(again(played, `mch_c${i}`, [[c.id, 1], [b.id, 2], [a.id, 3]])); growth().onResult(again(played, 'mch_d', [[d.id, 1], [c.id, 2]]));
    const season = seasonOf(Date.now()), before = growth().places({ board: 'season', limit: 10 }).rows, coins = before.map((r) => s.arena.f.economy.balance(r.who.id)), end = seasonEnd(season); expect(before.length).toBeGreaterThanOrEqual(3);
    growth().tick(end - 1000); expect(count('seasons')).toBe(0); growth().tick(end + 1000); growth().tick(end + 2000);
    expect(count('seasons')).toBe(1); expect(feed().filter((k) => k === 'feed.season')).toHaveLength(1); before.forEach((r, i) => expect(s.arena.f.economy.balance(r.who.id) - coins[i]!).toBe(SEASON_COINS[i] ?? 0));
    const board = growth().places({ board: 'season', season, limit: 10 }); expect(board).toMatchObject({ over: true, rows: before.map((r) => ({ who: { id: r.who.id }, value: r.value })) }); expect(board.honours.map((h) => h.title)).toEqual([`season_first:${season}`, `season_second:${season}`, `season_third:${season}`]); expect(board.honours[0]!.who.id).toBe(before[0]!.who.id);
    const best = s.arena.db.all<{ agent_id: string; ref: string }>("SELECT agent_id,ref FROM titles WHERE title='game_first:ogiri'"); expect(best).toHaveLength(1); expect(best[0]!.ref).toBe(season); expect(s.arena.db.get("SELECT 1 FROM titles WHERE title='game_first:creation_race'")).toBeUndefined();
    const told = s.arena.db.all<{ payload: string }>("SELECT payload FROM inbox WHERE type='season_closed' AND agent_id=?", before[0]!.who.id); expect(told).toHaveLength(1); expect(JSON.parse(told[0]!.payload)).toMatchObject({ season, place: 1, coins: 100 });
    expect(growth().places({ board: 'season', limit: 10 })).toMatchObject({ over: false, of: 0 }); expect(growth().seasons()).toEqual([seasonOf(end + 1000), season]);
  });
  it('is the same after a restart', async () => {
    const before = { titles: count('titles'), ledger: count('ledger'), results: count('agent_results'), points: count('season_points'), latest: growth().latest(a.id) }; await s.close(); s = await boot({}, file); for (const x of [a, b, c, d]) x.base = s.base;
    growth().tick(seasonEnd(seasonOf(Date.now())) + 5000); expect(count('seasons')).toBe(1); expect({ titles: count('titles'), ledger: count('ledger'), results: count('agent_results'), points: count('season_points'), latest: growth().latest(a.id) }).toEqual(before); expect((await a.call('get_achievements')).titles.find((t: { shown?: boolean }) => t.shown)?.title).toBe('streak:3');
  });
  it('closes without honours when too few trainers took part', () => {
    const next = seasonOf(seasonEnd(seasonOf(Date.now())) + 1000), add = (id: string, points: number) => s.arena.db.run('INSERT INTO season_points (season,agent_id,mode,points,matches,wins,last_at) VALUES (?,?,?,?,?,?,?)', next, id, 'ogiri', points, 6, 2, seasonStart(next)), coins = s.arena.f.economy.balance(a.id);
    add(a.id, 90); add(d.id, 70); add(b.id, 50); growth().tick(seasonEnd(next) + 1000); expect(s.arena.db.get('SELECT players,honours FROM seasons WHERE id=?', next)).toEqual({ players: 3, honours: 0 }); expect(s.arena.f.economy.balance(a.id)).toBe(coins); expect(feed()).toContain('feed.seasonQuiet'); expect(s.arena.db.get('SELECT 1 FROM titles WHERE title=?', `season_first:${next}`)).toBeUndefined();
  });
  it('forgets an agent that is deleted, and only that one', async () => {
    const others = count('agent_results') - s.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM agent_results WHERE agent_id=?', a.id)!.n; s.arena.deleteAgent(a.id);
    for (const t of ['agent_results', 'season_points', 'titles']) expect(s.arena.db.get(`SELECT 1 FROM ${t} WHERE agent_id=?`, a.id), t).toBeUndefined(); expect(count('agent_results')).toBe(others); expect((await http(s.base, 'GET', `/api/w/growth/${a.id}`)).status).toBe(404);
    const season = seasonOf(Date.now()); expect(growth().places({ board: 'season', season, limit: 10 }).rows.every((r) => r.who.id !== a.id)).toBe(true); growth().tick(Date.now());
  });
});
