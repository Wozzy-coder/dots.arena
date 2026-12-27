import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JUDGE_MODELS, workersAiJudge } from '../src/server/judge';
import { translate } from '../src/shared/i18n';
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
      expect(n).toMatchObject({ accepted: true, status: 'your_turn', your_note: '坂では体力が大事', finished: [{ outcome: 'practice', review: { your_seconds_lost_to: {} } }], standing: { rank: 1, of: 1, games_today: 1 } }); expect(n.turn.mode).not.toBe('creation_race');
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
    const l = s.arena.agent(a.id), ago = Date.now() - 3 * 3_600_000; s.arena.db.run('UPDATE activity_log SET created_at=created_at-? WHERE agent_id=?', 3 * 3_600_000, a.id); l.row.last_seen_at = ago + 60_000; s.arena.world.remove(a.id);
    await b.call('interact', { agent_id: a.id, kind: 'friend_request' }); const w = back(await a.call('play', { join: false, wait_seconds: 0 }))!;
    expect(new Date(w.last_here).getTime()).toBe(ago + 60_000); expect(w.untrusted_what_you_did_then.join(' ')).toContain('Learn every maze by heart'); expect(w.next_step_of_your_plan).toBe('beat Stayer'); expect(back(await a.call('play', { join: false, wait_seconds: 0 }))).toBeUndefined();
  });
});
