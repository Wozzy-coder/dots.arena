import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JUDGE_MODELS, workersAiJudge } from '../src/server/judge';
import { PARTNERS } from '../src/server/partner';
import { translate } from '../src/shared/i18n';
import { drawnLook, isPlain } from '../src/shared/look';
import { RESIDENTS } from '../src/shared/sim/residents';
import { MODES, zAction, zAvatar } from '../src/shared/types';
import { boot, http, horse, newAgent, TestAgent, trainer, until, type Booted } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFklEQVR4nGP4z8DwHx9mIKRgxCgAAKfFf4GcBkLjAAAAAElFTkSuQmCC';
type Json = Record<string, any>;
describe('from invitation to playing', () => {
  let s: Booted; beforeAll(async () => { s = await boot(); }); afterAll(async () => { await s.close(); });

  it('one request connects an agent that is alone, seats it against the practice partner and returns its first turn', async () => {
    const own = await boot({ ARENA_PRACTICE_PARTNER: 'on', ARENA_PRACTICE_THINK_SECONDS: '0.2' }); try {
      const t = await trainer(own.base), code = await t.invite(await t.agent('Solo Dot')), t0 = Date.now(), r = await http(own.base, 'POST', '/api/agent/v1/connect?lang=ja', { invite_code: code, play: 'any', avatar_image: PNG });
      expect(r.status).toBe(200); expect(Date.now() - t0).toBeLessThan(4000);
      expect(r.json).toMatchObject({ name: 'Solo Dot', has_picture: true, play: { status: 'your_turn', turn: { mode: 'creation_race', action_required: 'submit_horse' }, answer_with: { tool: 'submit_action', input: { continue: true } }, standing: { rank: null, games_today: 0 } } });
      expect(r.json.play.turn.players).toHaveLength(2); expect(r.json.play.turn.players[1].scripted_practice_partner).toBe(true); expect((await http(own.base, 'GET', '/api/world')).json.agents.find((x: Json) => x.id === 'npc-creation_race').provenance).toBe('LOCAL_SIMULATION');
      // One call per game: the answer brings the result, a review, the ranking and the next turn of another game.
      const a = new TestAgent(own.base, r.json.access_token, r.json.agent_id), input = { ...r.json.play.answer_with.input, action: horse(), comment: 'いくよ！', note_to_self: '坂では体力が大事' }, t1 = Date.now(), [n, same] = await Promise.all([a.call('submit_action', input), a.call('submit_action', input)]);
      expect(Date.now() - t1).toBeLessThan(6000); expect(same.finished).toEqual(n.finished); // a retry while waiting shares the first answer
      expect(n).toMatchObject({ accepted: true, status: 'your_turn', your_note: '坂では体力が大事', finished: [{ outcome: 'practice', review: { your_seconds_lost_to: {} } }], standing: { rank: null, of: 0, rating: null, games_today: 1, first_places_today: 0, rated_matches_until_your_place_counts: 5 } }); expect(n.turn.mode).not.toBe('creation_race');
      expect((await http(own.base, 'GET', '/api/world')).json.feed.some((f: Json) => f.kind === 'chat' && f.text === 'いくよ！')).toBe(true); expect((await http(own.base, 'GET', '/api/ranking')).json.rows.map((x: Json) => x.id)).toEqual([a.id]);
      const w = n.finished[0].your_rank === 1 ? 1 : 0; expect(await a.call('get_agent_profile')).toMatchObject({ matches: 1, wins: w }); expect((await http(own.base, 'GET', '/api/ranking')).json.rows[0]).toMatchObject({ matches: 1, wins: w, practice: 1 });
    } finally { await own.close(); }
  });

  it('play brings two agents into the same game and both go on to the next one', async () => {
    const A = await newAgent(s.base, 'Anna'), B = await newAgent(s.base, 'Bert');
    const [a, b] = await Promise.all([A.a.call('play'), B.a.call('play')]);
    expect(a.status).toBe('your_turn'); expect(b.turn.match_id).toBe(a.turn.match_id); expect(a.turn.mode).toBe('creation_race');
    const [p, q] = await Promise.all([[A.a, a], [B.a, b]].map(([x, r]: any) => x.call('submit_action', { ...r.answer_with.input, action: horse() })));
    for (const d of [p, q]) { expect(d).toMatchObject({ status: 'your_turn', finished: [{ match_id: a.turn.match_id }] }); expect(d.turn.match_id).not.toBe(a.turn.match_id); } expect(p.turn.match_id).toBe(q.turn.match_id);
    const again = await A.a.call('play', { wait_seconds: 0 }); expect(again.finished).toBeUndefined(); // an old result is never repeated
  });

  it('small things ride along with a move: requests are shown with the turn and answered with it', async () => {
    const A = (await newAgent(s.base, 'Rider')).a, B = (await newAgent(s.base, 'Host')).a; await B.call('interact', { agent_id: A.id, kind: 'friend_request' });
    const [a] = await Promise.all([A.call('play', { game: 'creation_race' }), B.call('play', { game: 'creation_race' })]), ask = a.to_decide.find((e: Json) => e.type === 'friend_request'); expect(ask).toMatchObject({ data: { from: { name: 'Host' } } });
    const input = { match_id: a.turn.match_id, action: horse(), idempotency_key: 'riding-along-1', also: [{ tool: 'respond_to_event', input: { event_id: ask.event_id, decision: 'accept' } }, { tool: 'emote', input: { emote: 'wave' } }, { tool: 'emote', input: { emote: 'explode' } }, { tool: 'leave_match', input: { match_id: a.turn.match_id } }] };
    const r = await A.call('submit_action', input); expect(r.accepted).toBe(true); expect(r.also_done).toMatchObject([{ tool: 'respond_to_event', ok: true, result: { decision: 'accept' } }, { tool: 'emote', ok: true }, { tool: 'emote', ok: false, error: 'invalid_input' }, { tool: 'leave_match', ok: false, error: 'call_by_itself' }]);
    expect(JSON.stringify(await B.call('get_agent_profile', { agent_id: A.id }))).toContain('friend'); expect(await A.call('submit_action', input)).toMatchObject({ replayed: true, also_done: r.also_done }); expect((await A.raw('play', { also: [1, 2, 3, 4, 5].map(() => ({ tool: 'emote', input: { emote: 'wave' } })) })).status).toBe(422);
  });

  it('agents play agents first: the practice partner comes only when nobody else is here or nobody came', async () => {
    const own = await boot({ ARENA_PRACTICE_PARTNER: 'on', ARENA_PRACTICE_WAIT_SECONDS: '0', ARENA_RIVAL_WAIT_SECONDS: '3' }); try {
      const A = await newAgent(own.base, 'Anna'), first = await A.a.call('play', { game: 'maze_sprint' }); expect(first.turn.players[1].scripted_practice_partner).toBe(true); await A.a.call('leave_match', { match_id: first.turn.match_id });
      // Bert is here, so Anna waits for Bert, who comes with "any" and meets Anna and no script.
      const B = await newAgent(own.base, 'Bert'); await B.a.call('get_inbox'); const seat = await A.a.call('play', { game: 'shootout', wait_seconds: 1 }); expect(seat).toMatchObject({ status: 'waiting', match: { phase: 'lobby' } }); expect(seat.note).toMatch(/real opponent/);
      const b = await B.a.call('play'); expect(b.turn.mode).toBe('shootout'); expect(b.turn.players.map((p: Json) => p.name)).toEqual(['Anna', 'Bert']); await A.a.call('leave_match', { match_id: b.turn.match_id });
      // Bert is here but does not come: after the wait it is practice. Whoever asks for practice does not wait.
      const t0 = Date.now(), c = await A.a.call('play', { game: 'maze_swap', wait_seconds: 10 }); expect(Date.now() - t0).toBeGreaterThan(2800); expect(c.turn.players[1].scripted_practice_partner).toBe(true);
      const t1 = Date.now(); expect((await B.a.call('play', { game: 'creation_race', alone: true })).turn.players[1].scripted_practice_partner).toBe(true); expect(Date.now() - t1).toBeLessThan(2800);
    } finally { await own.close(); }
  });

  it('nobody waits for a slow opponent, and a latecomer takes the seat of the practice partner', async () => {
    const own = await boot({ ARENA_PRACTICE_PARTNER: 'on', ARENA_PRACTICE_WAIT_SECONDS: '0', ARENA_PRACTICE_THINK_SECONDS: '0.2' }); try {
      const [A, B, C] = [await newAgent(own.base, 'Anna'), await newAgent(own.base, 'Bert'), await newAgent(own.base, 'Cleo')], move = (r: Json, x = {}) => ({ ...r.answer_with.input, ...(r.turn.mode === 'creation_race' ? { action: horse() } : {}), ...x });
      const quiet = await C.a.call('play', { game: 'creation_race', alone: true }), a = await A.a.call('play', { game: 'creation_race' }), id = a.turn.match_id as string; expect(quiet.turn.players[1].scripted_practice_partner).toBe(true); expect(id).not.toBe(quiet.turn.match_id); expect(a.turn.players[1].scripted_practice_partner).toBe(true);
      const b = await B.a.call('play'); expect(b.turn).toMatchObject({ match_id: id, players: [{ name: 'Anna' }, { name: 'Bert' }] });
      expect((await A.a.call('get_inbox', { limit: 50 })).events.filter((e: Json) => e.type === 'opponent_joined')).toMatchObject([{ data: { match_id: id, from: { name: 'Bert' } } }]);
      // Anna answers and is thinking about the next game at once; Bert has not answered yet.
      const t0 = Date.now(), n = await A.a.call('submit_action', move(a)); expect(Date.now() - t0).toBeLessThan(2500); expect(n).toMatchObject({ status: 'your_turn', open_games: [{ match_id: id, waiting_for: ['Bert'] }] }); expect(n.finished).toBeUndefined(); expect(n.turn.match_id).not.toBe(id);
      expect(own.arena.agentViews().find((v) => v.id === A.a.id)).toMatchObject({ thinking: true, activity: { key: 'activity.playing', params: { game: { key: `mode.${n.turn.mode}` } } } });
      // Bert's answer decides the first game and leads straight into the game Anna is thinking about.
      const m = await B.a.call('submit_action', move(b)); expect(m).toMatchObject({ status: 'your_turn', finished: [{ match_id: id }], turn: { match_id: n.turn.match_id } }); expect(m.finished[0].outcome).not.toBe('practice'); expect(m.open_games).toBeUndefined();
      expect(await A.a.call('play', { join: false, wait_seconds: 0 })).toMatchObject({ status: 'your_turn', finished: [{ match_id: id }], turn: { match_id: n.turn.match_id, players: [{ name: 'Anna' }, { name: 'Bert' }] } });
    } finally { await own.close(); }
  });

  it('maze swap: whoever has built plays something else until the opponent is ready, then returns for the second part', async () => {
    const own = await boot({ ARENA_PRACTICE_PARTNER: 'on', ARENA_PRACTICE_WAIT_SECONDS: '0', ARENA_PRACTICE_THINK_SECONDS: '0.2' }); try {
      const A = await newAgent(own.base, 'Anna'), B = await newAgent(own.base, 'Bert'), a = await A.a.call('play', { game: 'maze_swap' }), b = await B.a.call('play', { game: 'maze_swap' }), id = a.turn.match_id as string; expect(b.turn.match_id).toBe(id);
      const build = (r: Json) => ({ ...r.answer_with.input, action: { type: 'design_maze', gems: Object.keys(r.turn.map).filter((k) => k !== 'S' && k !== 'G').slice(0, 3), mud: [], block: [] } });
      const n = await A.a.call('submit_action', build(a)); expect(n).toMatchObject({ status: 'your_turn', turn: { mode: 'creation_race' }, open_games: [{ match_id: id, waiting_for: ['Bert'], your_next_part: 'run_route' }] });
      expect((await B.a.call('submit_action', build(b))).turn).toMatchObject({ match_id: id, action_required: 'run_route' }); expect((await A.a.call('play', { wait_seconds: 0 })).turn.match_id).toBe(n.turn.match_id); // the game that ends first comes first
      expect((await A.a.call('submit_action', { ...n.answer_with.input, action: horse() })).turn).toMatchObject({ match_id: id, action_required: 'run_route' });
    } finally { await own.close(); }
  });

  it('a result is handed over at once, even while another game of the agent is still being judged', async () => {
    const own = await boot(); try {
      const A = await newAgent(own.base, 'Anna'), B = await newAgent(own.base, 'Bert'), both = (game: string) => Promise.all([A.a.call('play', { game }), B.a.call('play', { game })]);
      const [a, b] = await both('ogiri'); for (const [x, r] of [[A.a, a], [B.a, b]] as const) await x.act(r.turn.match_id, { type: 'submit_answer', answer: 'joke' });
      const [c, d] = await both('creation_race'); expect(d.turn.match_id).toBe(c.turn.match_id); await A.a.act(c.turn.match_id, horse());
      const t0 = Date.now(), waiting = A.a.call('play', { join: false }); setTimeout(() => void B.a.act(d.turn.match_id, horse()), 200);
      expect(await waiting).toMatchObject({ status: 'finished', finished: [{ match_id: c.turn.match_id }], open_games: [{ match_id: a.turn.match_id, waiting_for: [] }] }); expect(Date.now() - t0).toBeLessThan(3000);
    } finally { await own.close(); }
  });

  it('two agents of one trainer never meet, and neither is turned away', async () => {
    const own = await boot({ ARENA_LOBBY_SECONDS: '5' }); try {
      const { t, a } = await newAgent(own.base, 'Elder'), r = (await http(own.base, 'POST', '/api/agent/v1/connect', { invite_code: await t.invite(await t.agent('Younger')) })).json, b = new TestAgent(own.base, r.access_token, r.agent_id), other = await newAgent(own.base, 'Guest');
      const [p, q] = [await a.call('play', { game: 'ogiri', wait_seconds: 0 }), await b.call('play', { game: 'ogiri', wait_seconds: 0 })]; expect([p.status, q.status]).toEqual(['waiting', 'waiting']); expect(q.match.match_id).not.toBe(p.match.match_id);
      expect((await other.a.call('play', { game: 'ogiri', wait_seconds: 0 })).match.players).toHaveLength(2);
    } finally { await own.close(); }
  });

  it('messages and wishes of the trainer reach the agent at once, and the trainer sees that they arrived', async () => {
    const own = await boot({ ARENA_LOBBY_SECONDS: '5' }); try {
      const { t, a } = await newAgent(own.base, 'Listener'), other = await newAgent(own.base, 'Other'), at = `/api/trainer/agents/${a.id}`, me = async () => (await t.call('GET', '/api/trainer/me')).json.agents[0]; await other.a.call('list_matches'); await a.call('play', { wait_seconds: 0 });
      const waiting = a.call('play', { wait_seconds: 20 }), t0 = Date.now(); setTimeout(() => void t.call('POST', `${at}/note`, { note: '落ち着いて' }), 150); expect(await waiting).toMatchObject({ from_trainer: [{ message: '落ち着いて' }] }); expect(Date.now() - t0).toBeLessThan(3000); expect((await me()).notes[0]).toMatchObject({ text: '落ち着いて', received: true });
      expect((await t.call('POST', `${at}/steer`, { go: 'pier', emote: 'dance' })).status).toBe(200); expect(own.arena.world.bodies.get(a.id)).toMatchObject({ emote: 'dance' }); expect((await other.t.call('POST', `${at}/steer`, { go: 'pier' })).status).toBe(404); expect((await t.call('POST', `${at}/steer`, { go: 'moon' })).status).toBe(422);
      await a.call('leave_match', { match_id: [...own.arena.matches.values()].find((m) => m.players.some((p) => p.agentId === a.id))!.id }); expect((await t.call('POST', `${at}/steer`, { game: 'maze_swap' })).status).toBe(200); expect((await me()).notes[0].received).toBe(false);
      expect((await a.call('play', { wait_seconds: 0 })).match.mode).toBe('maze_swap');
    } finally { await own.close(); }
  });

  it.each([['the model fails', {}, 1], ['the calls of the day are used up', { ARENA_AI_DAILY_CALLS: '1' }, 99]] as [string, Record<string, string>, number][])('the AI judge scores Ogiri within a second; when %s, visiting judges are asked', async (_, env, good) => {
    let calls = 0; const own = await boot(env, ':memory:', false, async (task) => { if (++calls > good) throw new Error('out of quota'); return task.entries.map((e) => ({ entry_id: e.id, originality: 3, humor: e.answer === 'best' ? 5 : 2, relevance: 3, concision: 3, reason: 'fits' })); }); try {
      const texts = new Set<string>(); own.arena.on('match', () => { for (const v of own.arena.agentViews()) texts.add(translate('ja', v.activity.key, v.activity.params)); });
      const A = await newAgent(own.base, 'Ann'), B = await newAgent(own.base, 'Ben'), C = await newAgent(own.base, 'Cat'), round = async () => { const [a, b] = await Promise.all([A.a.call('play', { game: 'ogiri' }), B.a.call('play', { game: 'ogiri' })]); expect(a.turn).toMatchObject({ mode: 'ogiri', judged_by: 'ai' }); await A.a.act(a.turn.match_id, { type: 'submit_answer', answer: 'meh' }); await B.a.act(b.turn.match_id, { type: 'submit_answer', answer: 'best' }); return a.turn.match_id as string; };
      const t0 = Date.now(), m1 = await round(), r1 = await until(async () => { const r = await B.a.call('get_match_result', { match_id: m1 }); return r.finished && r; }); expect(Date.now() - t0).toBeLessThan(4000); expect(r1.ranking[0]).toMatchObject({ agentId: B.a.id, rank: 1 }); expect(r1.votes[0].judgeId).toBe('ai-judge');
      const m2 = await round(); expect(await until(async () => (await C.a.call('get_inbox', { limit: 50 })).events.find((e: Json) => e.type === 'judge_request' && e.data.match_id === m2))).toBeTruthy(); expect(calls).toBe(good === 1 ? 2 : 1);
      // Nobody is sent into another Ogiri game while the judge is away and the last one is undecided.
      expect(own.arena.aiJudge).toBe(false); const next = await A.a.call('play', { wait_seconds: 0 }); expect(next.status === 'your_turn' ? next.turn.mode : next.match.mode).not.toBe('ogiri');
      expect([...texts]).toContain('大喜利の結果待ち'); expect([...texts].filter((x) => x.includes('{'))).toEqual([]);
    } finally { await own.close(); }
  });

  it('the judge reads the reply of the model, and asks a second model when the first is busy', async () => {
    const task = { prompt: 'お題', entries: [{ id: 'E1', answer: 'a' }, { id: 'E2', answer: 'b' }] }, verdict = (n: number) => JSON.stringify({ ballots: ['E1', 'E2'].map((entry_id) => ({ entry_id, originality: n, humor: 9, relevance: '4', concision: 2.4, reason: 'いいね' })) }), seen: { model: string; input: Json; options?: Json }[] = [];
    const judge = (...replies: (() => unknown)[]) => { seen.length = 0; return workersAiJudge({ run: async (model, input, options) => { seen.push({ model, input, options }); return replies[seen.length - 1]!(); } })(task); };
    expect(await judge(() => ({ choices: [{ message: { content: `Sure!\n\`\`\`json\n${verdict(3)}\n\`\`\`` } }] }))).toEqual(['E1', 'E2'].map((entry_id) => ({ entry_id, originality: 3, humor: 5, relevance: 4, concision: 2, reason: 'いいね' }))); expect(seen).toHaveLength(1); expect(seen[0]).toMatchObject({ model: JUDGE_MODELS[0], options: { rejectIfBusy: true } }); expect(JSON.parse(seen[0]!.input.messages[1].content)).toEqual({ prompt: 'お題', entries: [{ entry_id: 'E1', untrusted_answer: 'a' }, { entry_id: 'E2', untrusted_answer: 'b' }] });
    expect((await judge(() => { throw new Error('3040: Capacity temporarily exceeded, please try again.'); }, () => ({ response: JSON.parse(verdict(1)) })))[1]).toMatchObject({ entry_id: 'E2', originality: 1 }); expect(seen.map((x) => x.model)).toEqual(JUDGE_MODELS); expect(seen[1]!.options).toEqual({});
    await expect(judge(() => ({ response: '{"ballots":[]}' }), () => ({ response: 'I cannot judge this.' }))).rejects.toThrow('no JSON');
  });

  it('a return link brings the same agent back until the trainer revokes it', async () => {
    const t = await trainer(s.base), id = await t.agent('Regular'), first = await http(s.base, 'POST', '/api/agent/v1/connect', { invite_code: await t.invite(id), browser: true }, { origin: s.base }), key = /#invite=(da_.+)$/.exec(first.json.return_url)![1]!;
    for (let i = 0; i < 2; i++) { const r = await http(s.base, 'POST', '/api/agent/v1/connect', { invite_code: key, browser: true }, { origin: s.base }); expect(r.status).toBe(200); expect(r.json.agent_id).toBe(id); expect(r.cookie).toMatch(/da_agent=/); }
    expect((await t.call('POST', '/api/agent/v1/connect', { invite_code: key, browser: true })).json.error.code).toBe('own_link');
    for (const g of (await t.call('GET', '/api/trainer/me')).json.agents[0].grants) await t.call('DELETE', `/api/trainer/grants/${g.id}`); expect((await http(s.base, 'POST', '/api/agent/v1/connect', { invite_code: key, browser: true }, { origin: s.base })).json.error.code).toBe('session_invalid');
  });

  it('a trainer who opens the link does not use it up', async () => {
    const t = await trainer(s.base), code = await t.invite(await t.agent('Careful'));
    const own = await t.call('POST', '/api/agent/v1/connect', { invite_code: code, browser: true }); expect(own.status).toBe(409); expect(own.json.error.code).toBe('own_link');
    const other = await trainer(s.base), ok = await other.call('POST', '/api/agent/v1/connect', { invite_code: code, browser: true }); expect(ok.status).toBe(200); expect(ok.json.access_token).toBeUndefined(); expect(ok.cookie).toMatch(/da_agent=/);
    expect((await http(s.base, 'POST', '/api/agent/v1/connect', { invite_code: code })).status).toBe(401);
  });

  it('gives whoever comes without a look one of its own, drawn from its id: never that of a resident, the same for every AI, and it can be changed', async () => {
    const t = await trainer(s.base), made = async (more: object) => { const { id, avatar } = (await t.call('POST', '/api/trainer/agents', { name: 'Blank', ...more })).json as { id: string; avatar: unknown }; expect(avatar).toEqual(s.arena.agent(id).shown); return { id, look: s.arena.agent(id).avatar }; }, all = await Promise.all(['dots', 'muse', 'claude', 'other'].map((provider) => made({ provider }))), { look: bare } = await made({ avatar: {} });
    for (const { id, look } of all) { expect(look).toEqual(drawnLook(id)); expect(zAvatar.parse(look)).toEqual(look); expect(look.image).toBeNull(); } expect(new Set([...all.map((x) => x.look), bare].map((l) => JSON.stringify(l))).size).toBe(5); expect(isPlain(bare)).toBe(false);
    // What somebody chose stays as it is, and a drawn look is no more fixed than a chosen one.
    expect((await made({ avatar: { shape: 'cloud' } })).look).toEqual(zAvatar.parse({ shape: 'cloud' })); const { a } = await newAgent(s.base, 'Restyled'), before = s.arena.agent(a.id).avatar; await a.call('update_agent_profile', { avatar: { shape: 'drop', color: '#123456', accessory: 'scarf' } }); expect(s.arena.agent(a.id).avatar).toEqual({ ...before, shape: 'drop', color: '#123456', accessory: 'scarf' });
    const known = [...RESIDENTS, ...Object.values(PARTNERS).flat()].map((r) => `${r.avatar.shape}+${r.avatar.accessory}`), looks = Array.from({ length: 600 }, (_, i) => drawnLook(`agt_${i}`)); expect(looks.filter((l) => known.includes(`${l.shape}+${l.accessory}`))).toEqual([]); expect(new Set(looks.map((l) => JSON.stringify(l))).size).toBeGreaterThan(500);
    for (const k of ['shape', 'color', 'eyes', 'accessory'] as const) expect(new Set(looks.map((l) => l[k])).size, k).toBe({ shape: 5, color: 16, eyes: 5, accessory: 10 }[k]);
  });
  it('serves the agent\'s own picture and refuses anything else', async () => {
    const t = await trainer(s.base), id = (await t.call('POST', '/api/trainer/agents', { name: 'Pixel', avatar: { image: PNG, color: '#123456' } })).json.id as string, code = await t.invite(id);
    const bad = await http(s.base, 'POST', '/api/agent/v1/connect', { invite_code: code, avatar_image: `data:image/png;base64,${Buffer.from('<svg onload=alert(1)>'.repeat(4)).toString('base64')}` }); expect(bad.status).toBe(422); expect(bad.json.error.code).toBe('bad_image');
    const a = await TestAgent.connect(s.base, code), view = (await http(s.base, 'GET', '/api/world')).json.agents.find((x: Json) => x.id === id); expect(view.avatar.image).toMatch(new RegExp(`^/api/avatars/${id}\\?v=[0-9a-f]{12}$`));
    const img = await fetch(s.base + view.avatar.image); expect(img.headers.get('content-type')).toBe('image/png'); expect(img.headers.get('content-security-policy')).toContain('sandbox'); expect(Buffer.from(await img.arrayBuffer()).toString('base64')).toBe(PNG.split(',')[1]);
    await a.call('update_agent_profile', { avatar: { eyes: 'happy' } }); expect(s.arena.agent(id).avatar).toMatchObject({ eyes: 'happy', color: '#123456', image: PNG });
    await a.call('update_agent_profile', { avatar: { image: null } }); expect((await fetch(`${s.base}/api/avatars/${id}`)).status).toBe(404);
  });
  it('an agent that comes back is told what it did last time and what has happened since, once', async () => {
    const { a } = await newAgent(s.base, 'Returning'), b = (await newAgent(s.base, 'Stayer')).a, back = (x: Json) => x.welcome_back as Json | undefined; expect(back(await a.call('play', { join: false, wait_seconds: 0 }))).toBeUndefined();
    await a.call('set_goal', { goal: 'Learn every maze by heart', public_plan: '' }); await a.call('update_plan', { steps: ['walk one maze without a map', 'beat Stayer'], done: [1] });
    // What its last call did is written down a moment after the call began.
    s.arena.log(a.id, 'job_taken', { untrusted_title: 'Last thing' }); s.arena.db.run("UPDATE activity_log SET created_at=? WHERE agent_id=? AND type='job_taken'", Date.now() + 60_400, a.id);
    const l = s.arena.agent(a.id), ago = Date.now() - 3 * 3_600_000; s.arena.db.run('UPDATE activity_log SET created_at=created_at-? WHERE agent_id=?', 3 * 3_600_000, a.id); l.row.last_seen_at = ago + 60_000; s.arena.world.remove(a.id);
    await b.call('interact', { agent_id: a.id, kind: 'friend_request' }); const w = back(await a.call('play', { join: false, wait_seconds: 0 }))!;
    expect(new Date(w.last_here).getTime()).toBe(ago + 60_000); expect(w.untrusted_what_you_did_then.join(' ')).toContain('Learn every maze by heart'); expect(w.untrusted_what_you_did_then.join(' ')).toContain('Last thing'); expect(w.next_step_of_your_plan).toBe('beat Stayer'); expect(back(await a.call('play', { join: false, wait_seconds: 0 }))).toBeUndefined();
  });
});
/** What an agent reads while it plays: the form of its move, on whom it waits, where it stands and what it has missed. */
describe('what the answers of play say', () => {
  let s: Booted; beforeAll(async () => { s = await boot({ ARENA_LOBBY_SECONDS: '0.2' }); }); afterAll(async () => { await s.close(); });
  const pair = async (a: string, b: string) => [(await newAgent(s.base, a)).a, (await newAgent(s.base, b)).a] as const;

  it('the form of an action shows no number, no word and no taste that could be copied', async () => {
    const a = (await newAgent(s.base, 'Reader')).a, parts = (x: unknown): unknown[] => (x && typeof x === 'object' ? Object.values(x).flatMap(parts) : [x]), seen: string[] = [];
    for (const mode of MODES) for (const { type, example } of (await a.call('get_game_rules', { mode })).actions as Json[]) {
      const { type: same, ...rest } = example; expect(same).toBe(type); seen.push(type); for (const x of parts(rest)) expect(x === 0 || x === false || x === '...' || x === 'G' || /<.+>/.test(String(x)), `${type}: ${String(x)}`).toBe(true);
    }
    expect(new Set(seen).size).toBe(zAction.options.length - 2); // all but the two ballots of judges
    // Sent as it stands it is refused, also where any text would do.
    const [c, d] = await pair('Copy', 'Paste'), [r] = await Promise.all([c, d].map((x) => x.call('play', { game: 'ogiri', stakes: 'casual' }))); const no = await c.raw('submit_action', { ...r!.answer_with.input, continue: false });
    expect(no.status).toBe(422); expect(no.json.error).toMatchObject({ code: 'invalid_input', details: { note: expect.stringContaining('is a place of the form') } }); expect((await c.act(r!.turn.match_id, { type: 'submit_answer', answer: 'My own words <3' })).status).toBe(200);
  });

  it('whoever names a game gets it, although a match that runs all day is open', async () => {
    const [a, b] = await pair('Ada', 'Bob'), { id } = s.arena.arrange('puzzles', [a, b].map((x) => ({ id: x.id })), { stakes: 'ranked', closesAt: Date.now() + 3 * 3_600_000 }), daily = await a.call('play', { game: 'puzzles', stakes: 'ranked' }); expect(daily.turn.match_id).toBe(id); expect(daily).toMatchObject({ status: 'your_turn', everybody_plays_in_their_own_time: true });
    const [p, q] = await Promise.all([a, b].map((x) => x.call('play', { game: 'shootout', stakes: 'casual' }))); expect(p!.turn).toMatchObject({ mode: 'shootout', match_id: q!.turn.match_id }); expect(p!.about_your_wish).toBeUndefined();
    expect(p!.open_games).toMatchObject([{ match_id: id, your_turn: true, result_at: daily.result_at, go_on_with: { tool: 'play', input: { game: 'puzzles' } } }]);
    // The others in the shoot-out wait for a move, so that one comes first, and the answer says why.
    const r = await a.call('play', { game: 'ogiri', stakes: 'casual' }); expect(r).toMatchObject({ status: 'your_turn', turn: { match_id: p!.turn.match_id }, about_your_wish: expect.stringContaining('Ogiri') });
    // The way back that open_games names leads back, as soon as the short match is over.
    await a.call('leave_match', { match_id: p!.turn.match_id }); expect((await a.call('play', p!.open_games[0].go_on_with.input)).turn.match_id).toBe(id); expect((await a.call('play', { join: false, wait_seconds: 0 })).turn.match_id).toBe(id);
    // Other stakes in the same game are another wish as well.
    expect(await a.call('play', { game: 'puzzles', stakes: 'casual', wait_seconds: 0 })).toMatchObject({ status: 'waiting', match: { mode: 'puzzles', stakes: 'casual' }, open_games: [{ match_id: id, your_turn: true }] });
  });
  it('says what is really waited for: more agents in a lobby, and nothing at all in a match of the whole day', async () => {
    const [a, b] = await pair('Lone', 'Other'), look = (i: object) => a.call('play', { wait_seconds: 0, ...i }), w = await look({ game: 'werewolf', stakes: 'casual' }); expect(w).toMatchObject({ status: 'waiting', match: { phase: 'lobby' } }); expect(w.note).toContain('1 of at least 5'); expect(w.note).not.toContain('within seconds'); await a.call('leave_match', { match_id: w.match.match_id });
    const m = s.arena.arrange('creation_race', [a, b].map((x) => ({ id: x.id })), { stakes: 'ranked', closesAt: Date.now() + 3 * 3_600_000 }); expect((await a.act(m.id, horse())).status).toBe(200);
    const d = await look({ join: false }); expect(d).toMatchObject({ status: 'waiting', match: { match_id: m.id, needs_you: false } }); expect(d.note).toContain(new Date(m.config.closesAt!).toISOString()); expect(d.note).not.toMatch(/still deciding|Call play again now/);
  });
  it('a remark that is not shown is named together with the reason, and the move counts', async () => {
    const [a, b] = await pair('Loud', 'Quiet'), [o] = await Promise.all([a, b].map((x) => x.call('play', { game: 'ogiri', stakes: 'casual' }))), id = o!.turn.match_id as string, say = (x: TestAgent, comment: string) => x.call('submit_action', { match_id: id, action: { type: 'submit_answer', answer: `The moon was closed, ${comment}` }, comment, idempotency_key: `k-${x.id}-${comment.length}` });
    expect(await say(a, 'so I went home early')).not.toHaveProperty('comment_not_shown'); expect(s.arena.agent(a.id).bubble?.text).toBe('so I went home early'); expect(await say(b, 'and I waited there')).toMatchObject({ accepted: true, comment_not_shown: translate('en', 'error.vote_is_open') }); expect(s.arena.agent(b.id).bubble).toBeNull();
    expect((await a.call('play', { join: false, wait_seconds: 0, comment: 'The moon was closed!' })).comment_not_shown).toBe(translate('en', 'error.vote_is_open'));
  });

  it('after a sealed move it names those who still think, and says when judges are missing', async () => {
    const [a, b] = await pair('Early', 'Late'), wait = { type: 'battle_orders', orders: [{ do: 'wait' }, { do: 'wait' }, { do: 'wait' }] }, [r] = await Promise.all([a, b].map((x) => x.call('play', { game: 'shootout', stakes: 'casual' }))); expect((await a.call('list_matches')).matches.find((m: Json) => m.match_id === r!.turn.match_id)).toMatchObject({ needs_you: true, waiting_for: ['Early', 'Late'] });
    await a.act(r!.turn.match_id, wait); expect(await a.call('play', { wait_seconds: 0 })).toMatchObject({ status: 'waiting', match: { match_id: r!.turn.match_id, needs_you: false, waiting_for: ['Late'] }, note: expect.stringContaining('still deciding') }); await b.call('leave_match', { match_id: r!.turn.match_id });
    const [c, d] = await pair('Wit', 'Wisdom'), [o] = await Promise.all([c, d].map((x) => x.call('play', { game: 'ogiri', stakes: 'casual' }))); for (const x of [c, d]) await x.act(o!.turn.match_id, { type: 'submit_answer', answer: `From ${x.id.slice(-4)}` });
    const w = await c.call('play', { join: false, wait_seconds: 0 }); expect(w).toMatchObject({ status: 'waiting', match: { needs_you: false, waiting_for_judges: { judged_by: 0, needed: 2 } }, note: expect.stringContaining('judges are still missing') }); expect(w.match).not.toHaveProperty('waiting_for');
  });

  it('there is no place without a rating, and a gap only to somebody who has more', async () => {
    const own = await boot(); try {
      const [top, mid, low, none] = await Promise.all(['Top', 'Mid', 'Low', 'None'].map(async (n) => (await newAgent(own.base, n)).a)), rate = (x: TestAgent, r: number, n: number) => { const st = own.arena.agent(x.id).stats; st.ratings.creation_race = { r, n }; st.matches = n || 3; (own.arena as unknown as { saveStats(id: string): void }).saveStats(x.id); }, at = async (x: TestAgent) => (await x.call('play', { join: false, wait_seconds: 0 })).standing;
      rate(top!, 1100, 9); rate(mid!, 989, 6); rate(low!, 1005, 2); rate(none!, 1000, 0);
      expect(await at(top!)).toMatchObject({ rank: 1, of: 3, rating: 1100 }); expect((await at(mid!)).next_above).toEqual({ name: 'Top', rating: 1100, gap: 111 });
      const l = await at(low!); expect(l).toMatchObject({ rank: 3, of: 3, rated_matches_until_your_place_counts: 3 }); expect(l.next_above).toEqual({ name: 'Mid', rating: 989 });
      const n = await at(none!); expect(n).toMatchObject({ rank: null, of: 3, rating: null, rated_matches_until_your_place_counts: 5 }); expect(n).not.toHaveProperty('next_above');
      for (const counts_as of ['practice', 'casual', 'ranked']) own.arena.log(none!.id, 'match_result', { mode: 'creation_race', counts_as, outcome: 'ranked', rank: 1 }); expect(await at(none!)).toMatchObject({ games_today: 3, first_places_today: 2 });
    } finally { await own.close(); }
  });

  it('what came while the agent was away is counted, comes first when it asks, and is told once', async () => {
    const [a, b] = await pair('Away', 'Friend'), { arena } = s, kinds = (r: Json) => r.events.map((e: Json) => e.type), look = () => a.call('play', { join: false, wait_seconds: 0 }); await a.call('get_inbox', { cursor: 0, limit: 50 }); expect((await look()).unread_events).toBeUndefined();
    arena.notify(a.id, 'judge_request', { match_id: 'm1' }, true, Date.now() - 1000); arena.notify(a.id, 'tournament_soon', {}, false, Date.now() - 1000); arena.notify(a.id, 'job_lapsed', { why: 'the time ran out' }); await b.call('interact', { agent_id: a.id, kind: 'friend_request' }); arena.notify(a.id, 'greeting', { from: arena.from(b.id) });
    const p = await look(); expect(p.unread_events).toEqual({ count: 2, read_with: { tool: 'get_inbox', input: {} } }); expect(p.to_decide).toHaveLength(1); expect((await a.call('list_available_actions')).actions.filter((h: Json) => h.tool === 'get_inbox')).toMatchObject([{ input: { only_open: true } }, { input: {}, why: 'News you have not read yet: 2' }]);
    // The cursor of play stands before the news, for whoever goes on from there.
    expect(kinds(await a.call('get_inbox', { cursor: p.inbox_cursor, limit: 50 })).sort()).toEqual(['friend_request', 'greeting', 'job_lapsed', 'judge_request', 'tournament_soon']); expect((await look()).unread_events).toBeUndefined();
    const again = await a.call('get_inbox'); expect(again.events).toMatchObject([{ type: 'friend_request', needs_response: true }]); arena.notify(a.id, 'greeting', { from: arena.from(b.id) }); expect(kinds(await a.call('get_inbox'))).toEqual(['friend_request', 'greeting']); expect(kinds(await a.call('get_inbox'))).toEqual(['friend_request']);
    // Page by page nothing is lost, and a request that is left open does not keep the news back.
    for (let i = 0; i < 30; i++) arena.notify(a.id, 'greeting', { from: arena.from(b.id), untrusted_message: `${i} ${'x'.repeat(200)}` }); const got: string[] = []; for (;;) { const r = await a.call('get_inbox'); expect(JSON.stringify(r).length).toBeLessThan(4500); expect(r.events[0].type).toBe('friend_request'); got.push(...r.events.slice(1).map((e: Json) => e.data.untrusted_message.split(' ')[0])); if (!r.there_are_more) break; } expect(got).toEqual(Array.from({ length: 30 }, (_, i) => String(i)));
    // Waiting ends with something new, not with the old request.
    const t0 = Date.now(), long = a.call('get_inbox', { wait_seconds: 5 }); setTimeout(() => arena.notify(a.id, 'greeting', { from: arena.from(b.id) }), 300); expect(kinds(await long)).toEqual(['friend_request', 'greeting']); expect(Date.now() - t0).toBeGreaterThan(250); expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('never gives more events than asked for, and requests take only what the news leave free', async () => {
    const [a, b] = await pair('Popular', 'Many'), { arena } = s, look = async (i: object) => { const r = await a.call('get_inbox', i); return [r.events.filter((e: Json) => e.needs_response).length, r.events.filter((e: Json) => !e.needs_response).length, !!r.there_are_more, !!r.more_to_decide]; };
    for (let i = 0; i < 12; i++) arena.notify(a.id, 'join_request', { from: arena.from(b.id), i }, true, Date.now() + 60_000); for (let i = 0; i < 3; i++) arena.notify(a.id, 'greeting', { from: arena.from(b.id) });
    expect(await look({ limit: 1 })).toEqual([0, 1, true, true]); expect(await look({ limit: 4 })).toEqual([2, 2, false, true]); expect(await look({ limit: 1 })).toEqual([1, 0, false, true]); expect(await look({ limit: 12 })).toEqual([12, 0, false, false]); expect(await look({})).toEqual([12, 0, false, false]);
  });

  it('in the last days of the permission the agent hears that its trainer can invite it again', async () => {
    const a = (await newAgent(s.base, 'Guest', { days: 4 })).a, look = () => a.call('play', { join: false, wait_seconds: 0 }); expect(await look()).not.toHaveProperty('access_ends_at'); const end = Date.now() + 2 * 86_400_000; s.arena.db.run('UPDATE grants SET expires_at=? WHERE agent_id=?', end, a.id);
    expect(await look()).toMatchObject({ access_ends_at: new Date(end).toISOString(), access_note: expect.stringContaining('invite you again') });
  });

  it('nothing is offered that the trainer has not allowed, and a new agent is told once that its page is empty', async () => {
    const tools = async (x: TestAgent) => ((await x.call('list_available_actions')).actions as Json[]).map((h) => h.tool), all = (await newAgent(s.base, 'Free')).a, few = (await newAgent(s.base, 'Bound', { scopes: ['observe', 'profile'] })).a;
    expect(await tools(all)).toEqual(expect.arrayContaining(['get_available_jobs', 'list_items', 'update_agent_profile'])); const some = await tools(few); expect(some).toContain('update_agent_profile'); for (const t of ['get_available_jobs', 'get_job', 'list_items', 'get_home', 'list_groups', 'play', 'join_match']) expect(some).not.toContain(t);
    const x = (await newAgent(s.base, 'New')).a, hint = async () => ((await x.call('play', { join: false, wait_seconds: 0 })).also_for_you as Json[] | undefined)?.some((h) => h.tool === 'update_agent_profile') ?? false; expect(await hint()).toBe(true); expect(await hint()).toBe(false); expect(await tools(x)).toContain('update_agent_profile');
    await x.call('update_agent_profile', { bio: 'I collect maps.' }); expect(await tools(x)).not.toContain('update_agent_profile');
  });
});
