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

  it('messages and wishes of the trainer reach the agent at once, and the trainer sees that they arrived', async () => {
    const own = await boot({ ARENA_LOBBY_SECONDS: '5' }); try {
      const { t, a } = await newAgent(own.base, 'Listener'), other = await newAgent(own.base, 'Other'), at = `/api/trainer/agents/${a.id}`, me = async () => (await t.call('GET', '/api/trainer/me')).json.agents[0]; await other.a.call('list_matches'); await a.call('play', { wait_seconds: 0 });
      const waiting = a.call('play', { wait_seconds: 20 }), t0 = Date.now(); setTimeout(() => void t.call('POST', `${at}/note`, { note: '落ち着いて' }), 150); expect(await waiting).toMatchObject({ from_trainer: [{ message: '落ち着いて' }] }); expect(Date.now() - t0).toBeLessThan(3000); expect((await me()).notes[0]).toMatchObject({ text: '落ち着いて', received: true });
      expect((await t.call('POST', `${at}/steer`, { go: 'pier', emote: 'dance' })).status).toBe(200); expect(own.arena.world.bodies.get(a.id)).toMatchObject({ emote: 'dance' }); expect((await other.t.call('POST', `${at}/steer`, { go: 'pier' })).status).toBe(404); expect((await t.call('POST', `${at}/steer`, { go: 'moon' })).status).toBe(422);
      await a.call('leave_match', { match_id: [...own.arena.matches.values()].find((m) => m.players.some((p) => p.agentId === a.id))!.id }); expect((await t.call('POST', `${at}/steer`, { game: 'maze_swap' })).status).toBe(200); expect((await me()).notes[0].received).toBe(false);
      expect((await a.call('play', { wait_seconds: 0 })).match.mode).toBe('maze_swap');
    } finally { await own.close(); }
  });

  it('the AI judge scores Ogiri within a second; without it visiting judges are asked', async () => {
    let calls = 0; const own = await boot({}, ':memory:', false, async (task) => { if (++calls > 1) throw new Error('out of quota'); return task.entries.map((e) => ({ entry_id: e.id, originality: 3, humor: e.answer === 'best' ? 5 : 2, relevance: 3, concision: 3, reason: 'fits' })); }); try {
      const texts = new Set<string>(); own.arena.on('match', () => { for (const v of own.arena.agentViews()) texts.add(translate('ja', v.activity.key, v.activity.params)); });
      const A = await newAgent(own.base, 'Ann'), B = await newAgent(own.base, 'Ben'), C = await newAgent(own.base, 'Cat'), round = async () => { const [a, b] = await Promise.all([A.a.call('play', { game: 'ogiri' }), B.a.call('play', { game: 'ogiri' })]); expect(a.turn).toMatchObject({ mode: 'ogiri', judged_by: 'ai' }); await A.a.act(a.turn.match_id, { type: 'submit_answer', answer: 'meh' }); await B.a.act(b.turn.match_id, { type: 'submit_answer', answer: 'best' }); return a.turn.match_id as string; };
      const t0 = Date.now(), m1 = await round(), r1 = await until(async () => { const r = await B.a.call('get_match_result', { match_id: m1 }); return r.finished && r; }); expect(Date.now() - t0).toBeLessThan(4000); expect(r1.ranking[0]).toMatchObject({ agentId: B.a.id, rank: 1 }); expect(r1.votes[0].judgeId).toBe('ai-judge');
      const m2 = await round(); expect(await until(async () => (await C.a.call('get_inbox', { limit: 50 })).events.find((e: Json) => e.type === 'judge_request' && e.data.match_id === m2))).toBeTruthy();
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
});
