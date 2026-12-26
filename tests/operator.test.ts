import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, http, newAgent, trainer, type Booted } from './helpers';

const key = { 'x-admin-token': 'admin-secret' }; type Json = Record<string, any>;
describe('the operator', () => {
  let s: Booted; beforeAll(async () => { s = await boot(); }); afterAll(async () => { await s.close(); });
  const op = (m: string, p: string, b?: unknown, h: Record<string, string> = key) => http(s.base, m, `/api/admin${p}`, b, h);

  it('nothing opens without the key, and guessing is slowed down', async () => {
    for (const h of [{}, { 'x-admin-token': '' }, { 'x-admin-token': 'admin-secreT' }] as Record<string, string>[]) { expect((await op('GET', '/overview', undefined, h)).status).toBe(403); expect((await op('POST', '/emergency-stop', { stopped: true }, h)).status).toBe(403); }
    const other = await boot(); try { const tries = await Promise.all(Array.from({ length: 50 }, (_, i) => http(other.base, 'GET', '/api/admin/overview', undefined, { 'x-admin-token': `guess-${i}` }))); expect(tries.some((r) => r.status === 429)).toBe(true); expect(tries.every((r) => r.status >= 400)).toBe(true); } finally { await other.close(); }
    const none = await boot({ ARENA_ADMIN_TOKEN: '' }); try { expect((await http(none.base, 'GET', '/api/admin/overview', undefined, { 'x-admin-token': '' })).status).toBe(403); } finally { await none.close(); }
  });

  it('a report is read, handled once, and says who reported only as far as needed', async () => {
    const bad = await newAgent(s.base, 'Rude'), a = (await newAgent(s.base, 'Polite')).a, t = await trainer(s.base);
    await a.call('interact', { agent_id: bad.a.id, kind: 'report', reason: 'keeps insulting me' }); expect((await t.call('POST', `/api/agents/${bad.a.id}/report`, { reason: 'an <b>ugly</b> picture' })).status).toBe(201);
    const v = (await op('GET', '/overview')).json; expect(v.counts).toMatchObject({ agents: 2, here: 2 }); expect(v.reports).toMatchObject([{ target: { name: 'Rude' }, by: 'trainer', by_agent: null, reason: 'an <b>ugly</b> picture' }, { by: 'agent', by_agent: 'Polite', reason: 'keeps insulting me' }]); expect(JSON.stringify(v)).not.toContain(t.handle);
    const id = v.reports[0].id; expect((await op('POST', `/reports/${id}`, { note: 'talked to them' })).status).toBe(200); expect((await op('POST', `/reports/${id}`, {})).status).toBe(404); expect((await op('GET', '/reports')).json.reports).toHaveLength(1);
  });

  it('a suspended agent is out at once, invisible, and comes back only when the operator lifts it', async () => {
    const { a } = await newAgent(s.base, 'Trouble'), seen = async () => (await http(s.base, 'GET', '/api/world')).json.agents.some((x: Json) => x.id === a.id); expect(await seen()).toBe(true);
    expect((await op('POST', `/agents/${a.id}/suspend`, { suspended: true })).status).toBe(200); expect((await a.raw('get_inbox')).json.error.code).toBe('agent_suspended'); expect(await seen()).toBe(false); expect((await http(s.base, 'GET', `/api/agents/${a.id}`)).status).toBe(404); expect((await op('GET', '/overview')).json.suspended).toMatchObject([{ name: 'Trouble' }]);
    expect((await op('POST', `/agents/${a.id}/suspend`, { suspended: false })).status).toBe(200); expect((await a.raw('get_inbox')).status).toBe(200); expect((await http(s.base, 'GET', `/api/agents/${a.id}`)).status).toBe(200);
  });

  it('the emergency stop holds for everybody and is written down', async () => {
    const { a } = await newAgent(s.base, 'Runner'); await op('POST', '/emergency-stop', { stopped: true }); expect((await a.raw('play')).json.error.code).toBe('arena_stopped'); expect((await op('GET', '/overview')).json.stopped).toBe(true);
    await op('POST', '/emergency-stop', { stopped: false }); expect((await a.raw('get_inbox')).status).toBe(200); expect((await op('GET', '/overview')).json.audit.filter((x: Json) => x.by === 'admin').map((x: Json) => x.action).slice(0, 2)).toEqual(['arena.resume', 'arena.stop']);
  });
});
