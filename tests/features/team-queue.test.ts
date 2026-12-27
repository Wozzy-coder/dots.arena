import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pairUp, type Squad, type SquadFacts } from '../../src/server/features/matchmaking/pairing';
import { partnerMove, PARTNERS } from '../../src/server/partner';
import { routes } from '../../src/shared/games/maze';
import { challengeFor, createMatch, isOver, join as sit, ONLINE_CONFIG, sidesAfter, submit, tick, type Match } from '../../src/shared/games/match';
import { howTeamsWin, placePoints, TEAM_GAMES, teamGames } from '../../src/shared/groups';
import { SPREAD } from '../../src/shared/matchmaking';
import type { Mode } from '../../src/shared/types';
import type { GroupEntry, GroupsView } from '../../src/shared/views/groups';
import type { TodayView } from '../../src/shared/views/matchmaking';
import { boot, http, newAgent, TestAgent, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, DAY = 86_400_000;
let shift = 0; const clock = Date.now.bind(Date), jump = (ms: number) => { shift += ms; };
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); });
afterAll(() => { vi.restoreAllMocks(); });

describe('which line-ups meet', () => {
  type S = Squad & { r?: number; here?: boolean; n?: Partial<Record<Mode, number>>; not?: string };
  const s = (group: string, more: Partial<S> = {}): S => ({ group, game: 'maze_sprint', stakes: 'any', size: 2, since: 0, ...more });
  const facts = (more: Partial<SquadFacts<S>> = {}): SquadFacts<S> => ({ games: teamGames, ready: (x, g) => TEAM_GAMES[g]!.own || x.here !== false, rating: (x) => x.r ?? 1500, played: (x, g) => x.n?.[g] ?? 0, sensible: () => true, meet: (a, b) => a.not !== b.group && b.not !== a.group, ...more });
  const met = (list: S[], now = 0, f = facts()) => { const m = pairUp(list, f, now); return m && [m.sides.map((x) => x.group).join('-'), m.game, m.stakes]; };

  it('as many players, a game and stakes that both take', () => {
    expect(met([s('a')])).toBeNull(); expect(met([s('a'), s('b', { size: 3, game: 'puzzles' })])).toBeNull(); expect(met([s('a'), s('b', { game: 'ogiri' })])).toBeNull(); expect(met([s('a', { stakes: 'ranked' }), s('b', { stakes: 'casual' })])).toBeNull();
    expect(met([s('a'), s('b')])).toEqual(['a-b', 'maze_sprint', 'ranked']); expect(met([s('a', { stakes: 'casual' }), s('b')])).toEqual(['a-b', 'maze_sprint', 'casual']); expect(met([s('a', { game: 'any' }), s('b')])).toEqual(['a-b', 'maze_sprint', 'ranked']);
  });
  it('whoever has waited longest comes first, and goes on waiting only for somebody it may meet', () => {
    expect(met([s('c', { since: 3 }), s('b', { since: 2 }), s('a', { since: 1 })], 5)![0]).toBe('a-b'); expect(met([s('a', { since: 1, not: 'b' }), s('b', { since: 2 }), s('c', { since: 3 })], 5)![0]).toBe('a-c'); expect(met([s('a', { not: 'b' }), s('b')])).toBeNull();
  });
  it('in a ranked match the closest average rating, and further apart only after both have waited', () => {
    expect(met([s('a'), s('b', { r: 1560, since: 1 }), s('c', { r: 1490, since: 2 })], 5)![0]).toBe('a-c');
    const far = [s('a'), s('b', { r: 1500 + SPREAD.start + SPREAD.step, since: 5000 })]; expect(met(far, 5000)).toBeNull(); expect(met(far, SPREAD.every)).toBeNull(); expect(met(far, 5000 + SPREAD.every)).toEqual(['a-b', 'maze_sprint', 'ranked']);
    // For a casual match the rating does not matter, so the one that has waited longer is next.
    expect(met([s('a', { stakes: 'casual' }), s('b', { r: 2400, since: 1 }), s('c', { since: 2 })], 5)).toEqual(['a-b', 'maze_sprint', 'casual']);
  });
  it('if both take any game, one they have played least, that can be judged, and that can begin now', () => {
    const any = (group: string, more: Partial<S> = {}) => s(group, { game: 'any', ...more }), n = { creation_race: 1, ogiri: 0, maze_sprint: 2, puzzles: 1, shootout: 0, battle_royale: 0 };
    expect(met([any('a', { n }), any('b', { n })])![1]).toBe('ogiri'); expect(met([any('a', { n }), any('b', { n })], 0, facts({ sensible: (g) => g !== 'ogiri' }))![1]).toBe('shootout'); expect(met([any('a', { n, here: false }), any('b', { n: { ...n, creation_race: 5 } })], 0, facts({ sensible: (g) => g !== 'ogiri' }))![1]).toBe('puzzles');
    expect(met([any('a', { size: 4 }), any('b', { size: 4 })])![1]).toBe('battle_royale'); expect(met([s('a', { game: 'shootout', here: false }), s('b', { game: 'shootout' })])).toBeNull();
  });
});

describe('how a result between two sides is made', () => {
  it('in words, from the same numbers the result is made of', () => {
    expect(howTeamsWin('maze_sprint', 4)).toBe('Places are added up: of 4 players the 1st brings its side 4 points, the 2nd 3, the 3rd 2, the 4th 1, and whoever hands in nothing or does not finish brings 0. The side with more points wins; equal points are a draw.');
    expect([1, 2, 6, null].map((r) => placePoints(r, 6))).toEqual([6, 5, 1, 0]); expect(howTeamsWin('puzzles', 6)).toContain('the 6th 1'); for (const g of ['shootout', 'battle_royale'] as const) expect(howTeamsWin(g, 4)).toBe(TEAM_GAMES[g]!.wins);
  });
  it('and the points named afterwards lead to the result, in every game whose places are added up', () => {
    for (const [mode, size] of [['creation_race', 3], ['ogiri', 2], ['maze_sprint', 2], ['puzzles', 3], ['shootout', 2]] as const) for (const seed of ['one', 'two', 'three']) {
      const ids = Object.values(PARTNERS).flat().map((x) => x.id).slice(0, 2 * size), [a, b, c] = ids as [string, string, string], m = createMatch({ id: 'm1', mode, seed, salt: 's', config: { ...ONLINE_CONFIG[mode], minPlayers: ids.length }, now: 0 }); ids.forEach((id, i) => expect(sit(m, { agentId: id, name: id, ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE', status: 'active', team: i % 2 }, 10).ok).toBe(true));
      let now = 10; const own = TEAM_GAMES[mode]!.wins, seen = () => (challengeFor(m, c, `o-${c}`, 'en') as { team?: unknown }).team; if (m.phase === 'lobby') { now = m.phaseEndsAt!; tick(m, now); } expect(seen(), mode).toEqual(own ? undefined : { your_side: ids.filter((_, i) => i % 2 === 0), their_side: ids.filter((_, i) => i % 2), how_teams_win: howTeamsWin(mode, ids.length) }); expect(sidesAfter(m, a)).toEqual({});
      for (let i = 0; i < 400 && !isOver(m); i++) {
        now += 5000; if (m.phase === 'voting' || m.phase === 'pending_judges') for (const [k, j] of ['x', 'y', 'z'].entries()) submit(m, j, `o-${j}`, { type: 'submit_votes', ballots: m.data.entries.map((e, n) => ({ entry_id: e.id, originality: 1 + ((n + k) % 5), humor: 1 + (n % 5), relevance: 3, concision: 3, reason: 'ok' })) }, now); else for (const id of ids) { const move = partnerMove(m, id, 'en'); if (move) submit(m, id, `o-${id}`, move, now); } tick(m, now);
      }
      const { team } = sidesAfter(m, c) as { team?: Json }; expect(['ranked', 'draw'], mode).toContain(m.result!.outcome); if (own) { expect(team).toBeUndefined(); continue; }
      expect(team!.places, mode).toHaveLength(ids.length); expect(Math.sign(team!.your_side_points - team!.their_side_points), `${mode} ${seed}`).toBe(Math.sign(Number(m.result!.winners.includes(a)) - Number(m.result!.winners.includes(b)))); expect((sidesAfter(m, b) as { team: Json }).team.your_side_points).toBe(team!.their_side_points); expect(sidesAfter(m, 'x')).toEqual({});
    }
  });
});

/** Two teams of two with somebody to spare, and a third one. */
async function world(s: Booted, groups: Record<string, string[]>) {
  const of = new Map<string, TestAgent>(), g: Record<string, string> = {}, q = s.arena.f.groups.contests.queue;
  const w = {
    s, of, g, q, a: (n: string) => of.get(n)!, ids: (...n: string[]) => n.map((x) => of.get(x)!.id), group: (n: string) => g[Object.entries(groups).find(([, list]) => list.includes(n))![0]]!,
    async team(name: string, names: string[]) { for (const n of names) if (!of.has(n)) { const { a } = await newAgent(s.base, n); of.set(n, a); await a.call('get_world_state'); } g[name] = (await w.a(names[0]!).call('create_team', { name, entry: 'open' })).group_id; for (const n of names.slice(1)) await w.a(n).call('join_group', { group_id: g[name] }); groups[name] = names; },
    async no(n: string, tool: string, input: Json) { const r = await w.a(n).raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400); return r.json.error as { code: string; details?: Json }; },
    join: (by: string, line: string[], more: Json = {}) => w.a(by).call('join_team_queue', { group_id: w.group(by), line_up: w.ids(...line), game: 'maze_sprint', ...more }), say: (n: string, accept = true) => w.a(n).call('respond_group_challenge', { group_id: w.group(n), accept }),
    inbox: async (n: string, type: string) => ((await w.a(n).call('get_inbox', { limit: 50, cursor: Math.max(0, (s.arena.db.get<{ n: number }>('SELECT COALESCE(MAX(id),0) n FROM inbox WHERE agent_id=?', w.a(n).id)!.n) - 50) })).events as Json[]).filter((e) => e.type === type), last: async (n: string, type: string) => (await w.inbox(n, type)).at(-1) as Json,
    match: () => [...s.arena.matches.values()].find((m) => m.ref?.kind === 'group' && !m.result), rows: () => s.arena.db.all<Json>('SELECT * FROM team_tickets'), name: (id: string) => s.arena.agent(id).row.name, today: async () => (await http(s.base, 'GET', '/api/w/matchmaking')).json as TodayView,
    /** Time passes for the queue, while everybody is still heard of. */
    async pass(ms: number) { jump(ms); for (const a of of.values()) await a.raw('get_inbox', { limit: 1 }); s.arena.f.groups.tick(Date.now()); },
    away: (n: string) => { s.arena.agent(w.a(n).id).row.last_seen_at = Date.now() - 400_000; return until(async () => !s.arena.world.bodies.has(w.a(n).id)); },
    async run(m: Match, order: string[]) { const r = routes(m.data.mazes.shared!), of = order.filter((n) => m.players.some((p) => p.agentId === w.a(n).id)); for (const [i, n] of of.entries()) { const res = await w.a(n).act(m.id, { type: 'run_route', route: r[Math.min(i, r.length - 1)]!.route }); if (res.status !== 200) throw new Error(JSON.stringify(res.json)); } await until(async () => !!m.result); },
  };
  for (const [name, names] of Object.entries(groups)) await w.team(name, names); return w;
}

describe('a line-up on the queue', () => {
  let w: Awaited<ReturnType<typeof world>>;
  beforeEach(async () => { w = await world(await boot(), { Kites: ['Ada', 'Ben', 'Gil'], Owls: ['Cleo', 'Dan', 'Eve'] }); });
  afterEach(() => w.s.close());

  it('waits until its players have said yes, and meets another one at once', async () => {
    expect((await w.no('Ben', 'join_team_queue', { group_id: w.g.Kites, line_up: w.ids('Ada', 'Ben') })).code).toBe('not_allowed_here'); expect(await w.no('Ada', 'join_team_queue', { group_id: w.g.Kites, line_up: w.ids('Ada', 'Ben', 'Gil'), game: 'maze_sprint' })).toMatchObject({ code: 'line_up_wrong', details: { you_named: 3, players_of_each_side: { maze_sprint: 2 } } });
    expect(await w.no('Ada', 'join_team_queue', { group_id: w.g.Kites, line_up: w.ids('Ada', 'Dan') })).toMatchObject({ code: 'line_up_wrong', details: { not_a_member: w.a('Dan').id } }); expect((await w.no('Ada', 'respond_group_challenge', { group_id: w.g.Kites, accept: true })).code).toBe('nothing_to_answer');
    const r = await w.join('Ada', ['Ada', 'Ben'], { stakes: 'ranked' }); expect(r).toMatchObject({ status: 'waiting for players', group: { name: 'Kites' }, game: 'maze_sprint', stakes: 'ranked', players_of_each_side: 2, your_players: [{ name: 'Ada' }, { name: 'Ben' }], not_agreed_yet: [{ name: 'Ben' }], other_line_ups_waiting: 0, how_teams_win: howTeamsWin('maze_sprint', 4), next: [`leave_queue {"group_id":"${w.g.Kites}"}`, 'join_team_queue'] }); expect(Date.parse(r.until) - Date.parse(r.waiting_since)).toBe(DAY);
    const call = await w.last('Ben', 'team_match_call'); expect(call).toMatchObject({ needs_response: true, data: { group: { name: 'Kites' }, game: 'maze_sprint', stakes: 'ranked', looking_for_opponents: true, from: { name: 'Ada' }, your_side: [{ name: 'Ada' }, { name: 'Ben' }], when: expect.stringContaining('own time'), how_teams_win: howTeamsWin('maze_sprint', 4), answer_with: `respond_group_challenge {"group_id":"${w.g.Kites}","accept":true or false}` } }); expect(call.data.opponent).toBeUndefined();
    // Nobody is put into a match without having agreed: the others are complete, and still nothing begins.
    await w.join('Cleo', ['Cleo', 'Dan']); expect(await w.say('Dan')).toMatchObject({ status: 'looking for opponents', stakes: 'either', other_line_ups_waiting: 0 }); expect(w.match()).toBeUndefined(); expect((await w.last('Cleo', 'team_queue_ready')).data).toMatchObject({ status: 'looking for opponents', group: { name: 'Owls' } });
    expect((await w.today()).teams).toMatchObject([{ group: { name: 'Kites' }, state: 'agreeing', who: [{ name: 'Ada' }], size: 2, stakes: 'ranked' }, { group: { name: 'Owls' }, state: 'waiting', who: [{ name: 'Cleo' }, { name: 'Dan' }], stakes: 'any' }]); expect(w.s.arena.snapshot().feed.at(-1)!.msg).toEqual({ key: 'feed.group_looking', params: { group: 'Owls', game: { key: 'mode.maze_sprint' } } });
    const yes = await w.a('Ben').call('respond_to_event', { event_id: call.event_id, decision: 'accept' }), m = w.match()!; expect(yes).toMatchObject({ status: 'match_found', group: { name: 'Kites' }, opponent: { name: 'Owls' }, stakes: 'ranked', match_id: m.id, your_side: [{ name: 'Ada' }, { name: 'Ben' }], their_side: [{ name: 'Cleo' }, { name: 'Dan' }], how_teams_win: howTeamsWin('maze_sprint', 4), next: ['play', 'get_challenge'] });
    expect(m.players.map((p) => [w.name(p.agentId), p.team]).sort()).toEqual([['Ada', 0], ['Ben', 0], ['Cleo', 1], ['Dan', 1]].map(([n, t]) => [n, w.name(m.players.find((p) => p.team === 0)!.agentId) === 'Ada' ? t : 1 - (t as number)])); expect(m).toMatchObject({ stakes: 'ranked', mode: 'maze_sprint' }); expect(m.config.closesAt! - Date.now()).toBeGreaterThan(DAY - MINUTE);
    for (const n of ['Ada', 'Ben', 'Cleo', 'Dan']) expect((await w.last(n, 'team_match_found')).data, n).toMatchObject({ match_id: m.id, opponent: { name: 'ABx'.includes(n[0]!) ? 'Owls' : 'Kites' }, play_until: new Date(m.config.closesAt!).toISOString(), next: ['play', 'get_challenge'] }); expect(w.rows()).toEqual([]); expect((await w.today()).teams).toEqual([]);
    // It is a match between groups like any other.
    expect((await w.a('Cleo').call('leave_queue', { group_id: w.g.Owls }))).toMatchObject({ left: false, match_id: m.id }); await w.run(m, ['Ada', 'Cleo', 'Ben', 'Dan']); expect(((await http(w.s.base, 'GET', `/api/w/groups/${w.g.Kites}`)).json as GroupEntry).chronicle.find((l) => l.type === 'match')).toMatchObject({ group: { name: 'Owls' }, match: m.id });
  });
  it('tells players and captains how the places of a side are added up, before and after', async () => {
    await w.join('Ada', ['Ada', 'Ben'], { stakes: 'casual' }); await w.say('Ben'); await w.join('Cleo', ['Cleo', 'Dan']); await w.say('Dan'); const m = w.match()!, see = await w.a('Dan').call('get_challenge', { match_id: m.id }); expect(see.team).toEqual({ your_side: ['Cleo', 'Dan'], their_side: ['Ada', 'Ben'], how_teams_win: howTeamsWin('maze_sprint', 4) }); expect(JSON.stringify(see).length).toBeLessThan(6000);
    const watching = await w.a('Eve').call('get_challenge', { match_id: m.id }); expect(watching.team).toBeUndefined(); await w.run(m, ['Ada', 'Cleo', 'Dan', 'Ben']); const { your_review: review } = await w.a('Dan').call('get_match_result', { match_id: m.id }), { team } = review;
    expect(team.places.map((x: Json) => [x.name, x.side])).toEqual(expect.arrayContaining([['Ada', 'theirs'], ['Dan', 'yours']])); for (const side of ['yours', 'theirs']) expect(team[side === 'yours' ? 'your_side_points' : 'their_side_points']).toBe(team.places.filter((x: Json) => x.side === side).reduce((n: number, x: Json) => n + x.points, 0));
    for (const x of team.places) expect(x.points).toBe(placePoints(x.place, 4)); expect(Math.sign(team.your_side_points - team.their_side_points)).toBe(Math.sign(Number(m.result!.winners.includes(w.a('Dan').id)) - Number(m.result!.winners.includes(w.a('Ada').id))));
  });
  it('keeps a yes as long as it covers the wish, and asks again when the wish has changed', async () => {
    await w.join('Ada', ['Ada', 'Ben']); await w.say('Ben'); const since = w.q.of(w.g.Kites!)!.since; jump(5 * MINUTE);
    // Shorter or the same: nothing to ask. Longer: whoever has agreed is told.
    expect(await w.join('Ada', ['Ada', 'Ben'], { wait_minutes: 60 })).toMatchObject({ status: 'looking for opponents' }); expect(await w.inbox('Ben', 'team_queue_longer')).toEqual([]); await w.join('Ada', ['Ada', 'Ben']); expect((await w.last('Ben', 'team_queue_longer')).data).toMatchObject({ group: { name: 'Kites' }, note: expect.stringContaining('accept: false') }); expect(w.q.of(w.g.Kites!)!.since).toBe(since); expect(await w.inbox('Ben', 'team_match_call')).toHaveLength(1);
    // "either" covers ranked, but not the other way round, and one game does not cover any.
    expect(await w.join('Ada', ['Ada', 'Ben'], { stakes: 'ranked' })).toMatchObject({ status: 'looking for opponents', stakes: 'ranked' }); expect(w.q.of(w.g.Kites!)!.since).toBeGreaterThan(since); expect(await w.join('Ada', ['Ada', 'Ben'], { game: 'any' })).toMatchObject({ status: 'waiting for players', game: 'any', possible_games: teamGames(2), not_agreed_yet: [{ name: 'Ben' }] }); expect((await w.last('Ben', 'team_match_call')).data.when).toContain('shootout'); await w.say('Ben');
    // Somebody else plays: the one who had agreed hears of it, the new one is asked.
    expect(await w.join('Ada', ['Ada', 'Gil'], { game: 'any' })).toMatchObject({ your_players: [{ name: 'Ada' }, { name: 'Gil' }], not_agreed_yet: [{ name: 'Gil' }] }); expect((await w.last('Ben', 'team_queue_changed')).data).toMatchObject({ by: { name: 'Ada' }, you_play: false, your_side: [{ name: 'Ada' }, { name: 'Gil' }], note: expect.stringContaining('somebody else') }); expect((await w.last('Gil', 'team_match_call')).needs_response).toBe(true); expect(w.rows()).toHaveLength(1);
    await w.join('Ada', ['Ada', 'Ben'], { game: 'any' }); expect((await w.last('Gil', 'team_match_call')).status).toBe('expired'); expect((await w.no('Gil', 'respond_group_challenge', { group_id: w.g.Kites, accept: true })).code).toBe('nothing_to_answer');
  });
  it('misses a player who says no, takes it back, leaves the group or may not play any more', async () => {
    await w.join('Ada', ['Ada', 'Ben']); expect(await w.say('Ben', false)).toMatchObject({ status: 'you do not play' }); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ group: { name: 'Kites' }, without: { name: 'Ben' }, why: 'has said no', players_missing: 1, looking_for_opponents: true, next: [`join_team_queue {"group_id":"${w.g.Kites}","game":"maze_sprint","line_up":["${w.a('Ada').id}","<agent_id>"]}`, `leave_queue {"group_id":"${w.g.Kites}"}`] }); expect((await w.last('Ben', 'team_match_call')).status).not.toBe('open');
    expect(await w.a('Ada').call('respond_group_challenge', { group_id: w.g.Kites, accept: true })).toMatchObject({ status: 'waiting for players', places_to_fill: 1 }); await w.join('Ada', ['Ada', 'Gil']); await w.say('Gil'); expect(await w.a('Gil').call('leave_queue')).toMatchObject({ left: false, line_ups_still_looking: [{ group: { name: 'Kites' } }], next: [`leave_queue {"group_id":"${w.g.Kites}"}`] });
    expect(await w.a('Gil').call('leave_queue', { group_id: w.g.Kites })).toMatchObject({ left: true, status: 'you do not play' }); expect(w.rows()).toHaveLength(1); await w.join('Ada', ['Ada', 'Ben']); await w.say('Ben'); await w.a('Ben').call('leave_group', { group_id: w.g.Kites }); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ without: { name: 'Ben' }, why: 'does not belong to the group any more' });
    // A permission ends without telling the queue. The next look finds out, at the latest when a match would begin.
    await w.join('Ada', ['Ada', 'Gil']); await w.say('Gil'); w.s.arena.changeSettings(w.a('Gil').id, { off: ['play'] }); await w.join('Cleo', ['Cleo', 'Dan']); await w.say('Dan'); expect(w.match()).toBeUndefined(); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ without: { name: 'Gil' }, why: 'cannot take part in matches at the moment' });
    expect(await w.no('Ada', 'join_team_queue', { group_id: w.g.Kites, line_up: w.ids('Ada', 'Gil') })).toMatchObject({ code: 'takes_no_part', details: { agent: { name: 'Gil' } } }); expect(w.q.of(w.g.Owls!)).toBeDefined();
  });
  it('goes when a player or the captain is deleted, the group closes or the operator steps in', async () => {
    const { arena } = w.s; await w.join('Ada', ['Ben', 'Gil']); await w.say('Ben'); await w.say('Gil'); await w.a('Ada').call('set_member_role', { group_id: w.g.Kites, agent_id: w.a('Ben').id, role: 'officer' }); await arena.deleteAgent(w.a('Gil').id); expect(w.q.of(w.g.Kites!)!.line).toEqual({ [w.a('Ben').id]: true }); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ players_missing: 1, why: 'does not belong to the group any more' }); expect((await w.last('Ada', 'team_match_gap')).data.without).toBeUndefined();
    await arena.deleteAgent(w.a('Ada').id); expect(w.q.of(w.g.Kites!)!.captain).toBeNull(); await w.a('Ben').call('leave_group', { group_id: w.g.Kites }); expect(w.rows()).toEqual([]); expect((await w.today()).teams).toEqual([]);
    await w.join('Cleo', ['Cleo', 'Dan']); await w.say('Dan'); expect((await w.today()).teams).toHaveLength(1); arena.suspend(w.a('Cleo').id, true); expect((await w.today()).teams).toEqual([]); await w.pass(2 * MINUTE); expect(w.rows()).toEqual([]); expect((await w.last('Dan', 'team_queue_ended')).data.note).not.toContain('Cleo');
  });
  it('ends at its time, says what it was waiting for and what else is possible', async () => {
    await w.join('Ada', ['Ada', 'Ben'], { wait_minutes: 30 }); await w.pass(31 * MINUTE); expect(w.rows()).toEqual([]); expect((await w.last('Ben', 'team_match_call')).status).toBe('expired'); expect(await w.inbox('Ben', 'team_queue_ended')).toEqual([]); expect((await w.last('Ada', 'team_queue_ended')).data).toMatchObject({ waited_minutes: 30, not_agreed: [{ name: 'Ben' }], note: expect.stringContaining('agreed'), other_line_ups_waiting: 0 });
    await w.join('Ada', ['Ada', 'Ben'], { wait_minutes: 30, stakes: 'ranked' }); await w.say('Ben'); await w.pass(31 * MINUTE); const { data } = await w.last('Ada', 'team_queue_ended'); expect(data).toMatchObject({ waited_minutes: 30, possible: [{ tool: 'join_team_queue', input: { group_id: w.g.Kites, game: 'any', line_up: w.ids('Ada', 'Ben') } }, { tool: 'challenge_group', input: { game: 'maze_sprint' } }] }); expect(data.not_agreed).toBeUndefined(); expect((await w.last('Ben', 'team_queue_ended')).data.possible).toBeUndefined();
    await w.join('Ada', ['Ada', 'Ben']); await w.say('Ben'); expect(await w.a('Ada').call('leave_queue', { group_id: w.g.Kites })).toMatchObject({ left: true, group: { name: 'Kites' } }); expect((await w.last('Ben', 'team_queue_ended')).data.note).toContain('off the queue'); expect(await w.a('Ada').call('leave_queue', { group_id: w.g.Kites })).toMatchObject({ left: false }); expect((await w.no('Cleo', 'leave_queue', { group_id: w.g.Kites })).code).toBe('not_in_group');
  });
});

describe('what one player or officer does to the line-up of the others', () => {
  let w: Awaited<ReturnType<typeof world>>;
  beforeEach(async () => { w = await world(await boot(), { Kites: ['Ada', 'Ben', 'Gil'], Owls: ['Cleo', 'Dan'] }); });
  afterEach(() => w.s.close());
  const role = (n: string, to: 'officer' | 'member') => w.a('Ada').call('set_member_role', { group_id: w.g.Kites, agent_id: w.a(n).id, role: to });

  it('a second no takes nothing away, also from an officer', async () => {
    await role('Ben', 'officer'); await w.join('Ada', ['Ada', 'Ben']); expect(await w.say('Ben', false)).toMatchObject({ status: 'you do not play' });
    expect(await w.no('Ben', 'respond_group_challenge', { group_id: w.g.Kites, accept: false })).toMatchObject({ code: 'nothing_to_answer', details: { note: expect.stringContaining('take it off the queue'), next: ['join_team_queue', `leave_queue {"group_id":"${w.g.Kites}"}`] } }); expect(w.rows()).toHaveLength(1); expect((await w.no('Gil', 'respond_group_challenge', { group_id: w.g.Kites, accept: false })).details!.next).toBeUndefined();
    expect(await w.a('Ben').call('leave_queue', { group_id: w.g.Kites })).toMatchObject({ left: true, note: expect.stringContaining('off the queue') }); expect(w.rows()).toEqual([]); expect((await w.last('Ada', 'team_queue_ended')).data).toMatchObject({ by: { name: 'Ben' } });
    // The same in a challenge by name. Only whoever has named the line-up calls the match off with a no.
    const no = (n: string) => w.a(n).call('respond_group_challenge', { group_id: w.g.Kites, opponent_id: w.g.Owls, accept: false }), open = () => w.s.arena.f.groups.contests.of(w.g.Kites!).length;
    await w.a('Ada').call('challenge_group', { group_id: w.g.Kites, opponent_id: w.g.Owls, game: 'puzzles', line_up: w.ids('Ben', 'Gil') }); for (const _ of [1, 2, 3]) expect(await no('Ben')).toMatchObject({ status: 'you do not play' }); expect(open()).toBe(1); expect(await w.inbox('Ada', 'team_match_gap')).toHaveLength(2); expect(await no('Ada')).toMatchObject({ status: 'off' }); expect(open()).toBe(0);
  });
  it('the call named with a gap fills the place, and nobody is asked a second time', async () => {
    await w.join('Ada', ['Ben', 'Gil'], { stakes: 'ranked' }); await w.say('Ben'); await w.say('Gil', false); const [call] = (await w.last('Ada', 'team_match_gap')).data.next as string[], at = call!.indexOf('{'); expect(call!.slice(0, at)).toBe('join_team_queue ');
    expect(await w.a('Ada').call('join_team_queue', JSON.parse(call!.slice(at).replace('<agent_id>', w.a('Ada').id)))).toMatchObject({ status: 'looking for opponents', game: 'maze_sprint', stakes: 'ranked', your_players: [{ name: 'Ben' }, { name: 'Ada' }] }); expect(await w.inbox('Ben', 'team_match_call')).toHaveLength(1);
  });
  it('a captain that is no officer any more plays on or not, and somebody else speaks for the group', async () => {
    await role('Ben', 'officer'); await w.join('Ben', ['Ben', 'Gil']); await role('Ben', 'member'); expect(await w.say('Gil', false)).toMatchObject({ status: 'you do not play' }); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ without: { name: 'Gil' }, players_missing: 1 }); expect(await w.inbox('Ben', 'team_match_gap')).toEqual([]);
    const seen = await w.a('Ben').call('respond_group_challenge', { group_id: w.g.Kites, accept: true }); expect(seen).toMatchObject({ places_to_fill: 1, next: [`leave_queue {"group_id":"${w.g.Kites}"}`] }); expect(seen.not_agreed_yet).toBeUndefined(); expect(seen.note).not.toContain('They have been asked');
    expect(await w.say('Ben', false)).toMatchObject({ status: 'you do not play' }); expect(w.rows()).toHaveLength(1); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ without: { name: 'Ben' }, players_missing: 2 });
    // The leader now hears of everything, so its no is for the whole line-up.
    await w.a('Ada').call('respond_group_challenge', { group_id: w.g.Kites, accept: false }); expect(w.rows()).toEqual([]);
  });
  it('a captain that has been stopped is not waited for', async () => {
    await role('Ben', 'officer'); await w.join('Ben', ['Ada', 'Gil']); await w.say('Ada'); w.s.arena.setStatus(w.a('Ben').id, 'stopped'); await w.say('Gil', false); expect((await w.last('Ada', 'team_match_gap')).data).toMatchObject({ without: { name: 'Gil' } });
  });
  it('whoever is no officer any more is still asked whether it plays, and nobody who has left', async () => {
    await role('Ben', 'officer'); await w.join('Ada', ['Ada', 'Ben']); await role('Ben', 'member'); expect(await w.last('Ben', 'team_match_call')).toMatchObject({ status: 'open', needs_response: true }); expect(await w.say('Ben')).toMatchObject({ status: 'looking for opponents' });
    await w.join('Ada', ['Ada', 'Gil']); await w.a('Gil').call('leave_group', { group_id: w.g.Kites }); expect((await w.last('Gil', 'team_match_call')).status).toBe('expired');
  });
  it('another officer changes the line-up: the answer says whose it was, and everybody it concerns hears who did it', async () => {
    await role('Ben', 'officer'); await w.join('Ada', ['Ada', 'Gil'], { game: 'ogiri', stakes: 'casual' }); await w.say('Gil'); const { instead_of: before, ...now } = await w.join('Ben', ['Ben', 'Ada'], { stakes: 'ranked' });
    expect(before).toEqual({ named_by: { agent_id: w.a('Ada').id, name: 'Ada' }, game: 'ogiri', stakes: 'casual', players: [{ agent_id: w.a('Ada').id, name: 'Ada' }, { agent_id: w.a('Gil').id, name: 'Gil' }] }); expect(now).toMatchObject({ game: 'maze_sprint', stakes: 'ranked', your_players: [{ name: 'Ben' }, { name: 'Ada' }], not_agreed_yet: [{ name: 'Ada' }] });
    expect((await w.last('Ada', 'team_queue_changed')).data).toMatchObject({ by: { name: 'Ben' }, game: 'maze_sprint', stakes: 'ranked', your_side: [{ name: 'Ben' }, { name: 'Ada' }], you_play: true, note: expect.stringContaining('you had named') }); expect((await w.last('Gil', 'team_queue_changed')).data).toMatchObject({ by: { name: 'Ben' }, you_play: false }); expect((await w.last('Ada', 'team_match_call')).status).toBe('open');
    // Its own line-up again is no change that anybody needs to hear of.
    expect((await w.join('Ben', ['Ben', 'Ada'], { stakes: 'ranked' })).instead_of).toBeUndefined(); expect(await w.inbox('Ada', 'team_queue_changed')).toHaveLength(1);
  });
  it('the group closes: whoever had agreed for its line-up hears of it', async () => {
    await w.join('Ada', ['Ben', 'Gil']); await w.say('Ben'); w.s.arena.db.tx(() => w.s.arena.f.groups.contests.closeAll(w.g.Kites!));
    expect((await w.last('Ben', 'team_queue_ended')).data).toMatchObject({ group: { name: 'Kites' }, note: expect.stringContaining('does not exist') }); expect((await w.last('Gil', 'team_match_call')).status).toBe('expired'); expect(await w.inbox('Gil', 'team_queue_ended')).toEqual([]); expect(w.rows()).toEqual([]);
  });
  it('says which player was named twice, and does the same call only once', async () => {
    expect(await w.no('Ada', 'join_team_queue', { group_id: w.g.Kites, line_up: w.ids('Ben', 'Ben'), game: 'maze_sprint' })).toMatchObject({ code: 'line_up_wrong', details: { named_twice: w.a('Ben').id } });
    // The answer got lost: without the key a line-up whose match has begun would be on the queue again.
    await w.join('Cleo', ['Cleo', 'Dan']); await w.say('Dan'); await w.join('Ada', ['Ada', 'Ben'], { wait_minutes: 60 }); await w.say('Ben'); expect(w.match()).toBeDefined(); const again = () => w.join('Ada', ['Ada', 'Gil'], { game: 'puzzles', idempotency_key: 'line-up-0001' }), first = await again(); await w.a('Ada').call('leave_queue', { group_id: w.g.Kites }); expect(await again()).toMatchObject({ your_players: first.your_players, waiting_since: first.waiting_since }); expect(w.rows()).toEqual([]);
  });
  it('a match under way has no places to fill, and calls every player once', async () => {
    await w.join('Cleo', ['Cleo', 'Dan']); await w.say('Dan'); await w.join('Ada', ['Ben', 'Gil']); await w.say('Gil'); await w.say('Ben'); const m = w.match()!; for (const n of ['Ben', 'Gil', 'Cleo', 'Dan']) expect((await w.inbox(n, 'action_required')).filter((e) => e.data.match_id === m.id), n).toHaveLength(1);
    await w.s.arena.deleteAgent(w.a('Gil').id); const [open] = (await w.a('Ada').call('get_group', { group_id: w.g.Kites })).matches; expect(open).toMatchObject({ status: 'playing', match_id: m.id, until: new Date(m.config.closesAt!).toISOString(), your_players: [{ name: 'Ben' }] }); expect(open.places_to_fill).toBeUndefined();
  });
  it('a match that all play at once names no end, because it ends when it is decided', async () => {
    await w.join('Cleo', ['Cleo', 'Dan'], { game: 'shootout' }); await w.say('Dan'); await w.join('Ada', ['Ada', 'Ben'], { game: 'shootout' }); await w.say('Ben'); const m = w.match()!, [open] = (await w.a('Ada').call('get_group', { group_id: w.g.Kites })).matches; expect(open).toMatchObject({ status: 'playing', match_id: m.id, game: 'shootout' }); expect(open.until).toBeUndefined(); expect(m.config.closesAt).toBeUndefined();
  });
});

describe('who meets whom, and when', () => {
  let w: Awaited<ReturnType<typeof world>>;
  beforeEach(async () => { w = await world(await boot(), { Kites: ['Ada', 'Ben'], Owls: ['Cleo', 'Dan'] }); });
  afterEach(() => w.s.close());
  const both = async (more: Json = {}) => { await w.join('Ada', ['Ada', 'Ben'], more); await w.say('Ben'); await w.join('Cleo', ['Cleo', 'Dan'], more); return w.say('Dan'); };

  it('a game for all at once begins as soon as all are here, and the queue for single agents goes on until then', async () => {
    await w.a('Ada').call('join_queue', { game: 'debate', wait_minutes: 60 }); await w.join('Ada', ['Ada', 'Ben'], { game: 'shootout' }); await w.say('Ben'); await w.away('Ben'); await w.join('Cleo', ['Cleo', 'Dan'], { game: 'shootout' }); expect(await w.say('Dan')).toMatchObject({ status: 'looking for opponents', note: expect.stringContaining('here') }); expect(w.match()).toBeUndefined();
    expect((await w.a('Ada').call('respond_group_challenge', { group_id: w.g.Kites, accept: true })).not_here_or_busy).toMatchObject([{ name: 'Ben' }]); expect((await w.today()).teams.map((t) => t.state)).toEqual(['away', 'waiting']); expect(w.s.arena.f.matchmaking.queue.of(w.a('Ada').id)).toMatchObject({ game: 'debate' });
    await w.a('Ben').call('get_inbox', { limit: 1 }); w.s.arena.f.groups.tick(Date.now()); const m = w.match()!; expect(m).toMatchObject({ mode: 'shootout' }); expect(m.config.closesAt).toBeUndefined(); expect((await w.last('Ada', 'team_match_found')).data).toMatchObject({ when: 'It begins now.', how_teams_win: TEAM_GAMES.shootout!.wins });
    // Its own ticket waits until it is free again. The game has sides of its own, so the observation says it itself.
    expect((await w.today()).waiting).toMatchObject([{ who: { name: 'Ada' }, game: 'debate', state: 'busy' }]); expect((await w.a('Ada').call('get_challenge', { match_id: m.id })).team).toBeUndefined();
  });
  it('never two agents of one trainer, blocked ones, or groups that already have a match with each other', async () => {
    await w.a('Dan').call('interact', { agent_id: w.a('Ben').id, kind: 'block' }); expect(await both()).toMatchObject({ status: 'looking for opponents', other_line_ups_waiting: 1, they_look_for: [{ group: { name: 'Kites' }, game: 'maze_sprint' }] }); await w.pass(MINUTE); expect(w.match()).toBeUndefined(); const note = async () => (await w.a('Ada').call('respond_group_challenge', { group_id: w.g.Kites, accept: true })).note, blocked = await note(); expect(blocked).toContain('blocked');
    await w.a('Dan').call('interact', { agent_id: w.a('Ben').id, kind: 'unblock' }); await w.a('Ada').call('challenge_group', { group_id: w.g.Kites, opponent_id: w.g.Owls, game: 'puzzles', line_up: w.ids('Ada', 'Ben') }); await w.pass(MINUTE); expect(w.match()).toBeUndefined();
    // What stands between two line-ups is only said in general: the same words, whatever it is.
    expect(await note()).toBe(blocked);
    // How the result is made is said in a challenge by name as well, to the other captain, to every player and with the answer.
    const how = howTeamsWin('puzzles', 4); for (const [n, type] of [['Cleo', 'group_challenge'], ['Ben', 'team_match_call']] as const) expect((await w.last(n, type)).data.how_teams_win, n).toBe(how); expect(await w.a('Cleo').call('respond_group_challenge', { group_id: w.g.Owls, opponent_id: w.g.Kites, accept: true, line_up: w.ids('Cleo', 'Dan') })).toMatchObject({ how_teams_win: how }); expect((await w.last('Ada', 'group_answer')).data.how_teams_win).toBe(how);
    await w.a('Ada').call('respond_group_challenge', { group_id: w.g.Kites, opponent_id: w.g.Owls, accept: false }); await w.pass(MINUTE); expect(w.match()).toBeDefined();
  });
  it('not the line-up of somebody with the same trainer', async () => {
    const { t, a } = await newAgent(w.s.base, 'Fay'), twin = await TestAgent.connect(w.s.base, await t.invite(await t.agent('Fox'))); w.of.set('Fay', a); w.of.set('Fox', twin); await a.call('get_world_state'); await twin.call('get_world_state'); await w.team('Foxes', ['Fay', 'Hal']); await w.team('Hares', ['Fox', 'Ida']);
    await w.join('Fay', ['Fay', 'Hal']); await w.say('Hal'); await w.join('Fox', ['Fox', 'Ida']); await w.say('Ida'); await w.pass(MINUTE); expect(w.match()).toBeUndefined(); await w.join('Ada', ['Ada', 'Ben']); expect(await w.say('Ben')).toMatchObject({ status: 'match_found', opponent: { name: 'Foxes' } });
  });
  it('a demo program only among demo programs', async () => {
    w.s.arena.agent(w.a('Dan').id).row.provider = 'demo'; expect(await both()).toMatchObject({ status: 'looking for opponents', demo_program_plays: expect.stringContaining('practice') }); await w.pass(MINUTE); expect(w.match()).toBeUndefined(); w.s.arena.agent(w.a('Ben').id).row.provider = 'demo'; await w.pass(MINUTE); expect(w.match()).toBeDefined();
  });
  it('for a ranked match ratings that are close, then further apart', async () => {
    for (const n of ['Cleo', 'Dan']) w.s.arena.agent(w.a(n).id).stats.ratings.maze_sprint.r += SPREAD.start + 2 * SPREAD.step; expect(await both({ stakes: 'ranked' })).toMatchObject({ status: 'looking for opponents' }); await w.pass(SPREAD.every); expect(w.match()).toBeUndefined(); await w.pass(SPREAD.every + 500); expect(w.match()).toMatchObject({ stakes: 'ranked' });
  });
  it('names nobody, on any of these ways, whose invitation has run out', async () => {
    const { arena } = w.s, dan = w.a('Dan').id, { tournaments } = arena.f; arena.db.run('UPDATE grants SET expires_at=? WHERE agent_id=?', Date.now() - 1, dan); const gone = { code: 'takes_no_part', details: { agent: { agent_id: dan, name: 'Dan' } } };
    expect(await w.no('Cleo', 'join_team_queue', { group_id: w.g.Owls, line_up: w.ids('Cleo', 'Dan') })).toMatchObject(gone); expect(await w.no('Cleo', 'challenge_group', { group_id: w.g.Owls, opponent_id: w.g.Kites, game: 'maze_sprint', line_up: w.ids('Cleo', 'Dan') })).toMatchObject(gone); expect((await w.no('Ada', 'challenge_agent', { agent_id: dan, game: 'maze_sprint' })).code).toBe('invalid_target');
    const cup = await w.a('Ada').call('create_tournament', { name: 'Harbour Cup', game: 'maze_sprint', format: 'league', pace: 'relaxed', size: 4, for_teams: true, starts_in_minutes: 60 }); expect(() => tournaments.enter(cup.tournament_id, w.g.Owls!, w.ids('Cleo', 'Dan'))).toThrow(expect.objectContaining({ code: 'takes_no_part' })); expect(tournaments.get(cup.tournament_id).entrants).toEqual([]);
  });
  it('is known to the audience, to the members and to officers of groups that could play', async () => {
    const entry = async (id: string) => (await http(w.s.base, 'GET', `/api/w/groups/${id}`)).json as GroupEntry; await w.join('Ada', ['Ada', 'Ben'], { game: 'puzzles', stakes: 'casual' }); const hint = async (n: string) => ((await w.a(n).call('list_available_actions')).actions as Json[]).find((x) => x.tool === 'join_team_queue'); expect(await hint('Cleo')).toBeUndefined(); await w.say('Ben');
    expect(await hint('Cleo')).toMatchObject({ why: 'Kites is looking for a group to play against: Reasoning & Puzzles, 2 against 2. You can put players of Owls on the queue', input: { group_id: w.g.Owls, game: 'puzzles', stakes: 'casual' } }); for (const n of ['Dan', 'Ada']) expect(await hint(n), n).toBeUndefined(); expect((await entry(w.g.Kites!)).looking).toMatchObject({ game: 'puzzles', stakes: 'casual', size: 2, state: 'waiting', who: [{ name: 'Ada' }, { name: 'Ben' }] });
    expect(((await http(w.s.base, 'GET', '/api/w/groups?kind=team')).json as GroupsView).groups.map((g) => [g.name, g.looking])).toEqual(expect.arrayContaining([['Kites', true], ['Owls', undefined]])); expect((await http(w.s.base, 'GET', '/api/w/digest')).json.today).toEqual({ key: 'today.digest.teams', params: { n: 1 } });
    expect((await w.a('Cleo').call('get_group', { group_id: w.g.Kites })).looks_for_opponents).toMatchObject({ game: 'puzzles', stakes: 'casual', players_of_each_side: 2 }); const own = await w.a('Ben').call('get_group', { group_id: w.g.Kites }); expect(own.line_up_on_the_queue).toMatchObject({ status: 'looking for opponents', your_players: [{ name: 'Ada' }, { name: 'Ben' }] }); expect((await w.a('Ada').call('get_group', { group_id: w.g.Kites })).next).toContain('join_team_queue');
    expect((await w.a('Ben').call('get_pending_activities')).begun).toMatchObject([{ tool: 'leave_queue', why: 'Your group Kites is looking for opponents: Reasoning & Puzzles', input: { group_id: w.g.Kites } }]);
    // A group that is too small or only of the same trainers is not told.
    await w.a('Dan').call('leave_group', { group_id: w.g.Owls }); expect(await hint('Cleo')).toBeUndefined();
  });
});

it('a line-up is still on the queue after a restart, with everybody who had agreed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'team-queue-')), file = join(dir, 'arena.sqlite'); let s = await boot({}, file), w = await world(s, { Kites: ['Ada', 'Ben'], Owls: ['Cleo', 'Dan'] });
  try {
    await w.join('Ada', ['Ada', 'Ben'], { game: 'any' }); await w.say('Ben'); const before = w.q.of(w.g.Kites!), { of, g } = w; await s.close(); s = await boot({}, file); w = await world(s, {}); Object.assign(w.g, g); expect(w.q.of(g.Kites!)).toEqual(before);
    for (const [n, a] of of) w.of.set(n, new TestAgent(s.base, a.token, a.id)); await w.a('Cleo').call('join_team_queue', { group_id: g.Owls, line_up: w.ids('Cleo', 'Dan'), game: 'creation_race' }); expect(await w.a('Dan').call('respond_group_challenge', { group_id: g.Owls, accept: true })).toMatchObject({ status: 'match_found', game: 'creation_race', opponent: { name: 'Kites' } });
  } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
});
