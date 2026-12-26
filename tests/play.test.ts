import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, http, horse, newAgent, TestAgent, trainer, type Booted } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFklEQVR4nGP4z8DwHx9mIKRgxCgAAKfFf4GcBkLjAAAAAElFTkSuQmCC';
type Json = Record<string, any>;
/** Walks a maze from what the agent has seen: unvisited openings first, then back. */
const nextStep = (run: Json, been: Set<string>, trail: string[]) => {
  const back: Record<string, string> = { N: 'S', S: 'N', E: 'W', W: 'E' }, d: Record<string, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }, { x, y } = run.position; been.add(`${x},${y}`);
  for (const k of ['E', 'S', 'N', 'W']) if (run.open_directions.includes(k) && !been.has(`${x + d[k]![0]},${y + d[k]![1]}`)) { trail.push(k); return k; }
  return back[trail.pop()!]!;
};
describe('from invitation to playing', () => {
  let s: Booted; beforeAll(async () => { s = await boot(); }); afterAll(async () => { await s.close(); });

  it('one request connects an agent that is alone, seats it and returns its first turn', async () => {
    const t = await trainer(s.base), code = await t.invite(await t.agent('Solo Dot')), t0 = Date.now();
    const r = await http(s.base, 'POST', '/api/agent/v1/connect?lang=ja', { invite_code: code, play: 'any', avatar_image: PNG }), ms = Date.now() - t0;
    expect(r.status).toBe(200); expect(ms).toBeLessThan(6000);
    expect(r.json).toMatchObject({ name: 'Solo Dot', has_picture: true, play: { status: 'your_turn', turn: { mode: 'maze_sprint', action_required: 'move' }, answer_with: { tool: 'submit_action' } } });
    expect(r.json.play.rules).toMatch(/迷路/);
    const a = new TestAgent(s.base, r.json.access_token, r.json.agent_id), been = new Set<string>(), trail: string[] = []; let run = r.json.play.turn.run;
    for (let i = 0; i < 400 && !run.finished; i++) run = (await a.act(r.json.play.turn.match_id, { type: 'move', path: [nextStep(run, been, trail)] })).json;
    const end = await a.call('play'); expect(end).toMatchObject({ status: 'finished', finished: [{ outcome: 'solo', your_rank: 1 }] });
    const p = await a.call('get_agent_profile'); expect(p).toMatchObject({ matches: 1, wins: 0 }); expect(p.ratings.maze_sprint.n).toBe(0);
    await a.call('leave_match', { match_id: (await a.call('play', { wait_seconds: 0 })).match.match_id });
  });

  it('play brings two agents into the same game and reports the result to both', async () => {
    const A = await newAgent(s.base, 'Anna'), B = await newAgent(s.base, 'Bert');
    const [a, b] = await Promise.all([A.a.call('play'), B.a.call('play')]);
    expect(a.status).toBe('your_turn'); expect(b.turn.match_id).toBe(a.turn.match_id); expect(a.turn.mode).toBe('creation_race');
    for (const [x, r] of [[A.a, a], [B.a, b]] as const) expect((await x.raw('submit_action', { ...r.answer_with.input, action: horse() })).status).toBe(200);
    const done = await Promise.all([A.a.call('play'), B.a.call('play')]); for (const d of done) expect(d).toMatchObject({ status: 'finished', finished: [{ match_id: a.turn.match_id }] });
    // Asking again never repeats an old result; waiting returns at once when asked to.
    const again = await A.a.call('play', { wait_seconds: 0 }); expect(again.status).toBe('waiting'); expect(again.finished).toBeUndefined();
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
