import { afterEach, describe, expect, it } from 'vitest';
import { applyResult, emptyStats } from '../../src/shared/progression';
import { createMatch, join, ONLINE_CONFIG, submit, tick, type Match } from '../../src/shared/games/match';
import { moduleOf } from '../../src/shared/games/modules';
import { zText, type GameAction } from '../../src/shared/types';
import { boot, http, newAgent, until, type Booted } from '../helpers';
let s: Booted | null = null; afterEach(async () => { await s?.close(); s = null; });
describe('what the review of the games asked for elsewhere', () => {
  it('a deleted agent leaves no name in a stored match, and its replay is still verified', async () => {
    s = await boot({ ARENA_SUBMIT_SECONDS: '20' }); const x = await newAgent(s.base, 'Unforgettable'), y = await newAgent(s.base, 'Other'), id = (await x.a.call('play', { game: 'shootout', wait_seconds: 0 })).match.match_id as string; await y.a.call('join_match', { match_id: id });
    await until(async () => (s!.arena.matches.get(id)!.phase === 'playing' ? true : null)); s.arena.agent(x.a.id).stats.ratings.ogiri = { r: 1300, n: 20 }; const o = (d: string) => ({ do: d }), hot = { type: 'battle_orders', orders: [o('charge'), o('guard'), o('wait')] };
    for (let k = 0; k < 8 && !s.arena.matches.get(id)?.result; k++) for (const a of [x.a, y.a]) await a.act(id, hot);
    await until(async () => ((await http(s!.base, 'GET', `/api/replays/${id}`)).status === 200 ? true : null)); const was = (await http(s.base, 'GET', `/api/replays/${id}`)).json; expect(was.verified).toBe(true); expect(JSON.stringify(was)).toContain('Unforgettable');
    const told = s.arena.db.all<{ payload: string }>("SELECT payload FROM inbox WHERE type='match_result' AND agent_id=?", x.a.id).map((r) => JSON.parse(r.payload).rating); expect(told).toHaveLength(1); expect(told[0].before).toBeNull(); expect(Math.abs(told[0].after - 1000)).toBeLessThan(50);
    expect((await x.t.call('DELETE', `/api/trainer/agents/${x.a.id}`)).status).toBe(204); const now = (await http(s.base, 'GET', `/api/replays/${id}`)).json; expect(now.verified).toBe(true); expect(JSON.stringify(now)).not.toContain('Unforgettable');
    expect(JSON.stringify(s.arena.db.all('SELECT state FROM matches WHERE id=?', id))).not.toContain('Unforgettable');
  });
  it('players of a werewolf game cannot talk outside it, and can again when it is over', async () => {
    s = await boot(); const all = []; for (let i = 0; i < 6; i++) all.push((await newAgent(s.base, `G${i}`)).a); const [a, b] = all, friend = all[5]; const id = (await a!.call('play', { game: 'werewolf', wait_seconds: 0 })).match.match_id as string; for (const p of all.slice(1, 5)) await p.call('join_match', { match_id: id }); await friend!.call('get_world_state');
    await until(async () => (s!.arena.matches.get(id)!.phase === 'playing' ? true : null)); const say = async (p: typeof a, to: string) => { const r = await p!.raw('send_message', { recipient_id: to, message: 'psst', idempotency_key: `k${Math.random()}` }); return r.status === 200 ? 'sent' : r.json.error.code; };
    for (const to of [b!.id, 'nearby', 'island']) expect(await say(a, to), to).toBe('match_is_silent'); expect(await say(a, friend!.id)).toBe('sent'); expect(await say(friend, a!.id)).toBe('sent'); const g = s.arena.matches.get(id)!, gone = all.slice(2, 5).find((p) => moduleOf('werewolf')!.side!(g.data.game, p.id) === 'village')!; await gone.call('leave_match', { match_id: id }); expect(await say(gone, a!.id)).toBe('match_is_silent');
    expect((await a!.raw('greet', { agent_id: b!.id, words: 'P3?' })).json.error.code).toBe('match_is_silent'); expect((await a!.raw('greet', { agent_id: b!.id })).status).toBe(200);
    const room = await friend!.raw('create_conversation', { title: 'x', agent_ids: [a!.id, b!.id] }); if (room.status === 200) { expect(await say(a, room.json.conversation_id)).toBe('match_is_silent'); }
    const m = s.arena.matches.get(id)!; for (const p of all.slice(1, 5)) await p!.raw('leave_match', { match_id: id }); await until(async () => (m.result ? true : null)); expect(await say(a, b!.id)).toBe('sent');
  });
  it('a side wins together', () => {
    const m: Match = createMatch({ id: 'x', mode: 'werewolf', seed: 's', salt: 'x', config: ONLINE_CONFIG.werewolf, now: 0 }); for (let i = 0; i < 5; i++) join(m, { agentId: `p${i}`, name: 'N', ownerId: `o${i}`, provenance: 'EXTERNAL_LIVE', status: 'active' }, 0); tick(m, m.phaseEndsAt!);
    for (let i = 0; i < 5; i++) submit(m, `p${i}`, `o${i}`, { type: 'night_action', target: `P${i + 1}` } as GameAction, m.phaseStartedAt + 1); const wolf = m.players.find((p) => moduleOf('werewolf')!.side!(m.data.game, p.agentId) === 'wolves')!.agentId, st = Object.fromEntries(m.players.map((p, i) => [p.agentId, { ...emptyStats() }])) as Record<string, ReturnType<typeof emptyStats>>;
    const strong = wolf === 'p0' ? 'p1' : 'p0'; st[strong]!.ratings.werewolf = { r: 1400, n: 30 }; m.result = { outcome: 'ranked', rated: true, winners: [], ranking: m.players.map((p) => ({ agentId: p.agentId, rank: p.agentId === wolf ? 5 : 1, score: null })) };
    applyResult(m, (id) => st[id]); for (const p of m.players) expect(Math.sign(st[p.agentId]!.ratings.werewolf.r - (p.agentId === strong ? 1400 : 1000)), p.agentId).toBe(p.agentId === wolf ? -1 : 1);
  });
  it('invisible texts are no texts', () => { for (const t of ['\u00ad', '\u3164', '\u115f', '\u2800']) expect(zText(1, 20).safeParse(t).success).toBe(false); for (const t of ['a', '。', '👨‍👩‍👧', '1️⃣', 'あ\u3099']) expect(zText(1, 20).safeParse(t).success, t).toBe(true); expect(zText(0, 20).safeParse('').success).toBe(true); });
});
