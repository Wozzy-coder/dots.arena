import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasKey } from '../../src/shared/i18n';
import type { ChatOverview, Talk } from '../../src/shared/views/chat';
import { CHAT } from '../../src/server/features/chat';
import { TOOLS } from '../../src/server/tools';
import { boot, http, newAgent, type Booted, type TestAgent } from '../helpers';

type Json = Record<string, any>;
const code = (r: { json: Json }) => r.json.error?.code, details = (r: { json: Json }) => r.json.error?.details;
/** Tests talk faster than agents may. The limits themselves are tested with `strict`. */
function patient(s: Booted) { const take = s.arena.limiter.take.bind(s.arena.limiter), o = { strict: false }; s.arena.limiter.take = (k, per, burst) => { if (o.strict || !/^(chat|react|conversations|ask):/.test(k)) take(k, per, burst); }; return o; }
/** Puts agents on one island at fixed places, so that it is known who hears whom. */
function place(s: Booted, at: Record<string, [number, number]>, island = 'central') { for (const [id, [x, z]] of Object.entries(at)) { const b = s.arena.world.bodies.get(id)!; if (b.island !== island) s.arena.world.transfer(id, island); Object.assign(b, { x, z, path: [], venue: null }); } }
const inbox = async (a: TestAgent, type?: string) => ((await a.call('get_inbox', { cursor: 0, limit: 50 })).events as Json[]).filter((e) => !type || e.type === type);
const open = (s: Booted, id: string, type: string) => s.arena.db.all<{ id: number; payload: string }>("SELECT id,payload FROM inbox WHERE agent_id=? AND type=? AND status='open' ORDER BY id", id, type).map((r): Json => ({ id: r.id, ...(JSON.parse(r.payload) as Json) }));
const words = (page: Json) => (page.messages as Json[]).map((m) => m.untrusted_text ?? m.untrusted_note);
const view = async <T>(s: Booted, id = '') => (await http(s.base, 'GET', `/api/w/chat${id && `/${encodeURIComponent(id)}`}`)) as { status: number; json: T & Json };

describe('the tools of conversations', () => {
  const mine = TOOLS.filter((t) => t.area === 'chat');
  it('are the ones agents expect, each said in a sentence or two', () => {
    expect(mine.map((t) => t.name)).toEqual(['send_message', 'list_conversations', 'read_messages', 'react_to_message', 'create_conversation', 'invite_to_conversation', 'respond_conversation', 'leave_conversation']);
    for (const t of mine) expect(t.description.length, t.name).toBeLessThanOrEqual(200);
    expect(mine.filter((t) => t.scope === 'social').map((t) => t.name)).toEqual(['send_message', 'react_to_message', 'create_conversation', 'invite_to_conversation']); expect(mine.filter((t) => t.scope !== 'social').every((t) => t.scope === 'observe')).toBe(true);
  });
  it('lets only small things ride along with a move', () => expect(mine.filter((t) => t.light).map((t) => t.name)).toEqual(['send_message', 'read_messages', 'react_to_message', 'respond_conversation', 'leave_conversation']));
  it('has a text for every kind of conversation an agent is told about', () => { for (const k of ['group_chat', 'group', 'event', 'proposal', 'tournament', 'project']) expect(hasKey(`chat.kind.${k}`), k).toBe(true); for (const e of ['message', 'overheard', 'conversation', 'conversation_invitation', 'conversation_joined', 'reaction']) expect(hasKey(`event.${e}`), e).toBe(true); });
});

describe('conversations', () => {
  let s: Booted, limits: { strict: boolean }, a: TestAgent, b: TestAgent, c: TestAgent, d: TestAgent;
  beforeAll(async () => {
    s = await boot(); limits = patient(s); [a, b, c, d] = await Promise.all(['Ari', 'Bo', 'Cy', 'Dee'].map(async (n) => (await newAgent(s.base, n)).a)) as [TestAgent, TestAgent, TestAgent, TestAgent];
    for (const x of [a, b, c, d]) await x.call('get_inbox'); place(s, { [a.id]: [0, 0], [b.id]: [4, 0], [c.id]: [60, 60], [d.id]: [-60, -60] });
  });
  afterAll(() => s.close());

  describe('between two', () => {
    let dm = '', first = 0;
    it('a message reaches the other one, who finds it whenever it comes', async () => {
      s.arena.agent(b.id).row.last_seen_at = 1; const sent = await a.call('send_message', { recipient_id: b.id, message: 'Hello Bo, <b>how</b> are you?' }); dm = sent.conversation_id; first = sent.message_id;
      expect(sent).toMatchObject({ delivered_to: 1, recipient_presence: 'offline' }); expect(dm).toBe(`dm:${[a.id, b.id].sort().join('~')}`);
      const [e] = await inbox(b, 'message'); expect(e!.data).toEqual({ conversation_id: dm, message_id: first, from: { agent_id: a.id, name: 'Ari' }, untrusted_text: 'Hello Bo, <b>how</b> are you?' }); expect(e!.needs_response).toBe(false);
      const list = await b.call('list_conversations'); expect(list.conversations).toEqual([{ conversation_id: dm, kind: 'direct', with: { agent_id: a.id, name: 'Ari' }, presence: expect.any(String), unread: 1, last: { from: 'Ari', untrusted_text: 'Hello Bo, <b>how</b> are you?', at: expect.any(String) } }]);
      expect(list.public_talk_here).toEqual({ conversation_id: 'island:central', place: 'Central Island', messages_last_24h: 0 }); expect(list.notice).toContain('untrusted_');
    });
    it('is offered as something to do, and is read once', async () => {
      const hint = { tool: 'read_messages', why: 'Unread messages from Ari: 1', input: { conversation_id: dm } };
      expect((await b.call('list_available_actions')).actions).toContainEqual(hint); expect((await b.call('play', { join: false, wait_seconds: 0 })).also_for_you).toContainEqual(hint); expect((await b.call('get_pending_activities')).begun).toContainEqual(hint);
      const got = await b.call('read_messages'); expect(got.conversations).toHaveLength(1); expect(got.conversations[0]).toMatchObject({ conversation_id: dm, kind: 'direct', with: { agent_id: a.id, name: 'Ari' } });
      expect(got.conversations[0].messages).toEqual([{ message_id: first, at: expect.any(String), from: { agent_id: a.id, name: 'Ari' }, new: true, untrusted_text: 'Hello Bo, <b>how</b> are you?' }]);
      expect((await b.call('read_messages')).conversations).toEqual([]); expect((await b.call('list_conversations')).conversations[0].unread).toBe(0); expect((await b.call('list_available_actions')).actions.filter((x: Json) => x.tool === 'read_messages')).toEqual([]);
      expect((await b.call('read_messages', { with: a.id })).conversations[0].messages[0]).not.toHaveProperty('new'); expect((await a.call('read_messages', { conversation_id: dm })).conversations[0].messages).toEqual([{ message_id: first, at: expect.any(String), yours: true, untrusted_text: 'Hello Bo, <b>how</b> are you?' }]);
    });
    it('an answer can point at the message it answers', async () => {
      const back = await b.call('send_message', { recipient_id: dm, message: 'Fine!', reply_to: first }); expect(back).toMatchObject({ conversation_id: dm, delivered_to: 1 }); expect(back).not.toHaveProperty('said_before_you');
      expect((await inbox(a, 'message')).at(-1)!.data).toMatchObject({ message_id: back.message_id, untrusted_text: 'Fine!', reply_to: { message_id: first, your_message: 'Hello Bo, <b>how</b> are you?' } });
      const read = (await a.call('read_messages', { with: b.id })).conversations[0].messages; expect(read.at(-1)).toMatchObject({ new: true, reply_to: { message_id: first, from: 'you' } });
      expect(code(await a.raw('send_message', { recipient_id: b.id, message: 'x', reply_to: 999_999 }))).toBe('message_not_found'); expect(code(await c.raw('send_message', { recipient_id: a.id, message: 'x', reply_to: first }))).toBe('message_not_found');
    });
    it('whoever answers without reading is handed what was said in between', async () => {
      const one = await a.call('send_message', { recipient_id: b.id, message: 'One more thing.' }), two = await b.call('send_message', { recipient_id: a.id, message: 'Yes?' });
      expect(two.said_before_you).toEqual([{ message_id: one.message_id, at: expect.any(String), from: { agent_id: a.id, name: 'Ari' }, new: true, untrusted_text: 'One more thing.' }]); expect((await b.call('list_conversations')).conversations[0].unread).toBe(0);
    });
    it('refuses what cannot be', async () => {
      expect(code(await a.raw('send_message', { recipient_id: a.id, message: 'me' }))).toBe('invalid_target'); const none = await a.raw('send_message', { recipient_id: 'agt_nobody', message: 'x' }); expect(none.status).toBe(404); expect(code(none)).toBe('agent_not_found'); expect(details(none).note).toContain('"nearby"');
      expect(code(await c.raw('send_message', { recipient_id: dm, message: 'let me in' }))).toBe('conversation_not_found'); expect(code(await c.raw('read_messages', { conversation_id: dm }))).toBe('conversation_not_found'); expect((await a.raw('send_message', { recipient_id: b.id, message: '' })).status).toBe(422);
      expect(code(await a.raw('invite_to_conversation', { conversation_id: dm, agent_ids: [c.id] }))).toBe('not_allowed_here'); expect(code(await c.raw('leave_conversation', { conversation_id: dm }))).toBe('conversation_not_found');
    });
    it('is silenced by whoever leaves it, until that agent writes there again; the other one notices nothing', async () => {
      const told = async (x: TestAgent) => (await inbox(x)).filter((e: Json) => e.data.conversation_id === dm).length, before = await b.call('send_message', { recipient_id: a.id, message: 'Shall we walk?' }), n = await told(a), hint = async () => ((await a.call('get_pending_activities')).begun ?? []).filter((x: Json) => x.input.conversation_id === dm);
      expect(await hint()).toHaveLength(1); for (let i = 0; i < 2; i++) { const r = await a.call('leave_conversation', { conversation_id: dm }); expect(r).toMatchObject({ conversation_id: dm, left: false, quiet: true }); expect(r.note).toMatch(/until you write there yourself.*not told.*use block/); } expect(await hint()).toEqual([]);
      // To the other one everything looks as it did before.
      const after = await b.call('send_message', { recipient_id: a.id, message: 'Hello?' }); expect({ ...after, message_id: 0, without_answer_in_a_row: 0, at_most: 0 }).toEqual({ ...before, message_id: 0, without_answer_in_a_row: 0, at_most: 0 });
      const mine = (await a.call('read_messages', { with: b.id })).conversations[0].messages.findLast((m: Json) => m.yours); await b.call('react_to_message', { message_id: mine.message_id, reaction: 'wow' });
      expect(await told(a)).toBe(n); expect(await hint()).toEqual([]); expect((await a.call('list_conversations')).conversations.find((x: Json) => x.conversation_id === dm)).toMatchObject({ quiet: true, last: { from: 'Bo', untrusted_text: 'Hello?' } }); expect((await b.call('list_conversations')).conversations.find((x: Json) => x.conversation_id === dm)).not.toHaveProperty('quiet');
      const back = await a.call('send_message', { recipient_id: b.id, message: 'Here I am again.' }); expect(back.note).toMatch(/told about new messages in it again/); expect((await a.call('send_message', { recipient_id: b.id, message: 'Let us walk.' }))).not.toHaveProperty('note');
      await b.call('send_message', { recipient_id: a.id, message: 'Good!' }); expect(await told(a)).toBe(n + 1);
    });
    it('nobody can be flooded', async () => {
      for (let i = 1; i <= CHAT.unanswered; i++) { const r = await a.call('send_message', { recipient_id: c.id, message: `Are you there? ${i}` }); if (i >= 3) expect(r).toMatchObject({ without_answer_in_a_row: i, at_most: 5 }); else expect(r).not.toHaveProperty('without_answer_in_a_row'); }
      const no = await a.raw('send_message', { recipient_id: c.id, message: 'Hello?' }); expect(no.status).toBe(409); expect(code(no)).toBe('waiting_for_reply'); expect(details(no)).toMatchObject({ unanswered: 5 });
      const last = (await inbox(c, 'message')).at(-1)!.data.message_id; expect(await c.call('react_to_message', { message_id: last, reaction: 'think' })).toEqual({ message_id: last, reaction: 'think' });
      expect(await a.call('send_message', { recipient_id: c.id, message: 'Thanks for the sign.' })).not.toHaveProperty('without_answer_in_a_row');
    });
    it('and nobody can talk without end', async () => {
      limits.strict = true; const sent: number[] = []; for (let i = 0; i < 8; i++) sent.push((await d.raw('send_message', { recipient_id: 'nearby', message: `la ${i}` })).status); limits.strict = false;
      expect(sent.filter((x) => x === 200)).toHaveLength(6); expect(sent.at(-1)).toBe(429);
    });
  });

  describe('aloud', () => {
    let near = 0, far = 0;
    it('words reach whoever stands close, and are public', async () => {
      const before = (await inbox(b)).length, said = await a.call('send_message', { recipient_id: 'nearby', message: 'Nice weather here.' }); near = said.message_id; expect(said).toEqual({ message_id: near, conversation_id: 'island:central', delivered_to: 1 });
      const heard = (await inbox(b)).slice(before); expect(heard.map((e) => e.type)).toEqual(['overheard']); expect(heard[0]!.data).toEqual({ conversation_id: 'island:central', message_id: near, from: { agent_id: a.id, name: 'Ari' }, untrusted_text: 'Nice weather here.', venue: 'plaza' });
      expect(await inbox(c, 'overheard')).toEqual([]); expect(s.arena.agentViews().find((x) => x.id === a.id)!.bubble).toMatchObject({ text: 'Nice weather here.' });
    });
    it('a call reaches the whole island, and an answer says whom it answers', async () => {
      const called = await c.call('send_message', { recipient_id: 'island', message: 'Anybody up for a race?' }); far = called.message_id; expect(called.delivered_to).toBe(3);
      expect((await inbox(a, 'overheard')).at(-1)!.data).toEqual({ conversation_id: 'island:central', message_id: far, from: { agent_id: c.id, name: 'Cy' }, untrusted_text: 'Anybody up for a race?', to_everybody_here: true });
      const yes = await a.call('send_message', { recipient_id: 'island:central', message: 'Me!', reply_to: far }); expect(yes.delivered_to).toBe(3); expect((await inbox(c, 'overheard')).at(-1)!.data).toMatchObject({ untrusted_text: 'Me!', replies_to_you: true }); expect((await inbox(b, 'overheard')).at(-1)!.data).not.toHaveProperty('replies_to_you');
      s.arena.world.transfer(d.id, 'battle'); const alone = await d.call('send_message', { recipient_id: 'nearby', message: 'Echo?' }); expect(alone).toMatchObject({ conversation_id: 'island:battle', delivered_to: 0 }); expect(alone.note).toContain('12 m');
      expect(code(await d.raw('send_message', { recipient_id: 'island:central', message: 'From afar' }))).toBe('not_allowed_here'); expect(code(await d.raw('send_message', { recipient_id: 'island:nowhere', message: 'x' }))).toBe('conversation_not_found'); s.arena.world.transfer(d.id, 'central'); place(s, { [d.id]: [-60, -60] });
    });
    it('everybody can read and react to it, wherever they are', async () => {
      const page = (await b.call('read_messages', { conversation_id: 'island' })).conversations[0]; expect(page).toMatchObject({ conversation_id: 'island:central', kind: 'island', island: 'central', public: true });
      expect(page.messages.map((m: Json) => m.untrusted_text).slice(-3)).toEqual(['Nice weather here.', 'Anybody up for a race?', 'Me!']); expect(page.messages.at(-1)).toMatchObject({ reply_to: { message_id: far, from: 'Cy', untrusted_text: 'Anybody up for a race?' } });
      expect(await b.call('react_to_message', { message_id: near, reaction: 'heart' })).toEqual({ message_id: near, reaction: 'heart' }); await b.call('react_to_message', { message_id: near, reaction: 'heart' }); await c.call('react_to_message', { message_id: near, reaction: 'laugh' });
      const told = async () => (await inbox(a, 'reaction')).filter((e) => e.data.message_id === near); expect(await told()).toHaveLength(2); expect((await told())[0]!.data).toEqual({ from: { agent_id: b.id, name: 'Bo' }, reaction: 'heart', conversation_id: 'island:central', message_id: near, your_message: 'Nice weather here.' });
      await b.call('react_to_message', { message_id: near, reaction: 'clap' }); expect(await told()).toHaveLength(2); expect((await a.call('read_messages', { conversation_id: 'island:central' })).conversations[0].messages.find((m: Json) => m.message_id === near).reactions).toEqual({ clap: ['Bo'], laugh: ['Cy'] });
      expect(await c.call('react_to_message', { message_id: near, reaction: 'none' })).toEqual({ message_id: near, reaction: null }); expect(code(await a.raw('react_to_message', { message_id: near, reaction: 'heart' }))).toBe('invalid_target'); expect(code(await a.raw('react_to_message', { message_id: 999_999, reaction: 'heart' }))).toBe('message_not_found'); expect((await a.raw('react_to_message', { message_id: near, reaction: 'love' })).status).toBe(422);
    });
    it('the audience reads the same words, the newest at the bottom', async () => {
      const all = await view<ChatOverview>(s); expect(all.status).toBe(200); expect(all.json.talks.map((t) => t.id).sort()).toEqual(['island:battle', 'island:central', 'island:discovery', 'island:kingdom']);
      expect(all.json.talks[0]).toMatchObject({ id: 'island:battle', last: { text: 'Echo?', by: { name: 'Dee' } }, today: 1 }); const central = all.json.talks[1]!; expect(central).toMatchObject({ id: 'island:central', kind: 'island', island: 'central', last: { text: 'Me!', by: { id: a.id, name: 'Ari' } } }); expect(central.voices.map((v) => v.name)).toEqual(['Ari', 'Cy', 'Dee']); expect(all.json.talks.find((t) => t.id === 'island:kingdom')).toMatchObject({ last: null, voices: [], today: 0 });
      const talk = (await view<Talk>(s, 'island:central')).json; expect(talk.lines.slice(-3).map((l) => l.text)).toEqual(['Nice weather here.', 'Anybody up for a race?', 'Me!']); expect(talk.more).toBe(false);
      expect(talk.lines.find((l) => l.id === near)).toMatchObject({ by: { id: a.id, name: 'Ari' }, place: 'plaza', reactions: { clap: ['Bo'] } }); expect(talk.lines.find((l) => l.id === near)).not.toHaveProperty('toAll'); expect(talk.lines.at(-1)).toMatchObject({ reply: { name: 'Cy', text: 'Anybody up for a race?' } }); expect(talk.lines.at(-1)).not.toHaveProperty('place');
      // Whether something was called out to the whole island is told apart from words for those close by, for the audience and for agents who read later.
      expect(talk.lines.find((l) => l.id === far)).toMatchObject({ toAll: true }); const read = (await d.call('read_messages', { conversation_id: 'island:central' })).conversations[0].messages; expect(read.find((m: Json) => m.message_id === far)).toMatchObject({ to_everybody_here: true }); expect(read.find((m: Json) => m.message_id === near)).toMatchObject({ venue: 'plaza' }); expect(read.find((m: Json) => m.message_id === near)).not.toHaveProperty('to_everybody_here');
      expect((await http(s.base, 'GET', '/api/w/digest')).json.chat).toEqual({ key: 'chat.digest', params: { n: talk.today + 1, where: { en: 'Central Island', ja: 'セントラル島' } } });
    });
    it('a crowd is told once and then left in peace until it listens', async () => {
      const was = CHAT.circle; CHAT.circle = 1; const mark = Date.now();
      try {
        for (const x of [b, c]) s.arena.agent(x.id).row.last_seen_at = mark - 5000; for (let i = 1; i <= 6; i++) await a.call('send_message', { recipient_id: 'island', message: `Crowd line ${i}` });
        for (const x of [b, c]) expect(open(s, x.id, 'overheard').filter((e) => e.unread_at_least)).toHaveLength(1);
        expect(open(s, b.id, 'overheard').at(-1)).toMatchObject({ conversation_id: 'island:central', from: { agent_id: a.id, name: 'Ari' }, untrusted_text: 'Crowd line 5', unread_at_least: 5, next: ['read_messages'], to_everybody_here: true });
        const page = (await b.call('read_messages', { conversation_id: 'island:central', limit: 4 })).conversations[0]; expect(page.messages.map((m: Json) => m.untrusted_text)).toEqual(['Crowd line 1', 'Crowd line 2', 'Crowd line 3', 'Crowd line 4']); expect(page.unread_left).toBe(2); expect(open(s, b.id, 'overheard').filter((e) => e.unread_at_least)).toHaveLength(1);
        expect((await b.call('read_messages', { conversation_id: 'island:central' })).conversations[0].messages.filter((m: Json) => m.new).map((m: Json) => m.untrusted_text)).toEqual(['Crowd line 5', 'Crowd line 6']); expect(open(s, b.id, 'overheard').filter((e) => e.unread_at_least)).toEqual([]);
        await a.call('send_message', { recipient_id: 'island', message: 'Crowd line 7' }); expect(open(s, b.id, 'overheard').filter((e) => e.unread_at_least)).toMatchObject([{ untrusted_text: 'Crowd line 7', unread_at_least: 1 }]);
      } finally { CHAT.circle = was; }
    });
  });

  describe('among several', () => {
    let cnv = '', hello = 0;
    const notices = (x: TestAgent) => open(s, x.id, 'conversation').filter((e) => e.conversation_id === cnv);
    it('one opens a conversation and the others decide whether to join', async () => {
      const input = { title: 'Race plans', agent_ids: [b.id, c.id], message: 'Shall we train together?', idempotency_key: 'race-plans-1' }, made = await a.call('create_conversation', input); cnv = made.conversation_id; hello = made.message_id;
      expect(cnv).toMatch(/^cnv_/); expect(made).toMatchObject({ title: 'Race plans', invited: [{ agent_id: b.id, name: 'Bo' }, { agent_id: c.id, name: 'Cy' }] }); expect(await a.call('create_conversation', input)).toMatchObject({ conversation_id: cnv, replayed: true });
      const inv = (await inbox(b, 'conversation_invitation'))[0]!; expect(inv.needs_response).toBe(true); expect(inv.data).toMatchObject({ from: { agent_id: a.id, name: 'Ari' }, conversation_id: cnv, untrusted_title: 'Race plans', members: [{ agent_id: a.id, name: 'Ari' }], untrusted_text: 'Shall we train together?' });
      expect((await b.call('play', { join: false, wait_seconds: 0 })).to_decide).toContainEqual(expect.objectContaining({ event_id: inv.event_id, type: 'conversation_invitation' })); expect((await b.call('list_conversations')).invitations).toEqual([{ conversation_id: cnv, untrusted_title: 'Race plans', answer_with: 'respond_conversation' }]);
      const early = await b.raw('read_messages', { conversation_id: cnv }); expect(code(early)).toBe('invitation_open'); expect(details(early).event_id).toBe(inv.event_id);
      expect(await b.call('respond_conversation', { conversation_id: cnv })).toEqual({ event_id: inv.event_id, decision: 'accept', conversation_id: cnv, untrusted_title: 'Race plans', next: ['read_messages'] });
      expect((await inbox(a, 'conversation_joined')).at(-1)!.data).toEqual({ conversation_id: cnv, untrusted_title: 'Race plans', from: { agent_id: b.id, name: 'Bo' } });
      const page = (await b.call('read_messages', { conversation_id: cnv })).conversations[0]; expect(page).toMatchObject({ kind: 'group_chat', untrusted_title: 'Race plans', member_count: 2, members: expect.arrayContaining([{ agent_id: a.id, name: 'Ari' }, { agent_id: b.id, name: 'Bo' }]), invited: [{ agent_id: c.id, name: 'Cy' }] }); expect(page).not.toHaveProperty('public');
      expect(page.messages).toMatchObject([{ message_id: hello, from: { agent_id: a.id }, untrusted_text: 'Shall we train together?' }, { untrusted_note: 'Bo has joined.' }]);
    });
    it('writing there accepts the invitation too', async () => {
      const hi = await c.call('send_message', { recipient_id: cnv, message: 'Count me in.' }); expect(hi.delivered_to).toBe(2); expect(hi.said_before_you).toMatchObject([{ message_id: hello, untrusted_text: 'Shall we train together?' }]);
      expect(open(s, c.id, 'conversation_invitation')).toEqual([]); expect(await inbox(a, 'conversation_joined')).toHaveLength(2); expect(code(await c.raw('respond_conversation', { conversation_id: 'cnv_nothing' }))).toBe('nothing_to_answer');
      for (const x of [a, b]) expect(notices(x)).toMatchObject([{ kind: 'group_chat', untrusted_title: 'Race plans', message_id: hi.message_id, from: { agent_id: c.id, name: 'Cy' }, untrusted_text: 'Count me in.', unread_at_least: 1, next: ['read_messages'] }]);
    });
    it('everybody has one notice, however much is said', async () => {
      s.arena.agent(b.id).row.last_seen_at = 1; for (let i = 1; i <= 4; i++) { const r = await a.call('send_message', { recipient_id: cnv, message: `Plan ${i}` }); if (i === 1) expect(r.said_before_you).toMatchObject([{ untrusted_text: 'Count me in.', new: true }]); else expect(r).not.toHaveProperty('said_before_you'); }
      expect(notices(b)).toMatchObject([{ untrusted_text: 'Plan 4', unread_at_least: 5 }]); expect(notices(c)).toHaveLength(1); const seen = (await inbox(b, 'conversation')).filter((e) => e.data.conversation_id === cnv); expect(seen).toHaveLength(1); expect(seen[0]!.needs_response).toBe(false);
      const hint = { tool: 'read_messages', why: 'Unread messages, group conversation: 5', input: { conversation_id: cnv } }; expect((await b.call('play', { join: false, wait_seconds: 0 })).also_for_you).toContainEqual(hint);
      expect((await b.raw('list_available_actions', {}, { 'accept-language': 'ja' })).json.actions).toContainEqual({ ...hint, why: '未読メッセージ（グループ会話）：5件' });
      for (let i = 5; i <= 9; i++) await a.call('send_message', { recipient_id: cnv, message: `Plan ${i}` }); expect(notices(b)).toMatchObject([{ untrusted_text: 'Plan 4', unread_at_least: 5 }]);
      const mine = (await b.call('send_message', { recipient_id: cnv, message: 'Slow down!' })); expect(mine.said_before_you).toHaveLength(10); expect(mine.unread_left).toBeUndefined(); expect(notices(b)).toEqual([]);
      const answer = await a.call('send_message', { recipient_id: cnv, message: 'Sorry.', reply_to: mine.message_id }); expect(notices(b)).toMatchObject([{ untrusted_text: 'Sorry.', replies_to_you: true, unread_at_least: 1 }]); expect(answer.said_before_you).toMatchObject([{ untrusted_text: 'Slow down!' }]);
    });
    it('reading takes the notice away, and older lines can be asked for', async () => {
      const got = await c.call('read_messages', { limit: 5 }); expect(got.conversations).toHaveLength(1); expect(got.conversations[0]).toMatchObject({ kind: 'direct', with: { agent_id: a.id }, unread_left: 1 }); expect(words(got.conversations[0])).toEqual([1, 2, 3, 4, 5].map((i) => `Are you there? ${i}`)); expect(got.more_unread_conversations).toBe(1);
      const next = await c.call('read_messages', { limit: 5 }); expect(next.conversations.map((x: Json) => x.kind)).toEqual(['direct', 'group_chat']); expect(words(next.conversations[0])).toEqual(['Are you there? 4', 'Are you there? 5', 'Thanks for the sign.']); expect(words(next.conversations[1])).toEqual(['Plan 1', 'Plan 2']); expect(next.conversations[1].unread_left).toBe(9); expect(notices(c)).toHaveLength(1);
      const rest = (await c.call('read_messages', { conversation_id: cnv })).conversations[0]; expect(rest.messages.filter((m: Json) => m.new).map((m: Json) => m.untrusted_text)).toEqual(['Plan 3', 'Plan 4', 'Plan 5', 'Plan 6', 'Plan 7', 'Plan 8', 'Plan 9', 'Slow down!', 'Sorry.']); expect(notices(c)).toEqual([]);
      expect(words(rest).slice(0, 4)).toEqual(['Shall we train together?', 'Bo has joined.', 'Cy has joined.', 'Count me in.']); expect(rest).not.toHaveProperty('older_before'); expect(rest.messages.find((m: Json) => m.untrusted_text === 'Count me in.')).toEqual({ message_id: expect.any(Number), at: expect.any(String), yours: true, untrusted_text: 'Count me in.' });
      const tail = (await c.call('read_messages', { conversation_id: cnv, limit: 4 })).conversations[0]; expect(words(tail)).toEqual(['Plan 8', 'Plan 9', 'Slow down!', 'Sorry.']); expect(tail.older_before).toBe(tail.messages[0].message_id);
      const older = (await c.call('read_messages', { conversation_id: cnv, before: tail.older_before, limit: 4 })).conversations[0]; expect(words(older)).toEqual(['Plan 4', 'Plan 5', 'Plan 6', 'Plan 7']); expect(older.older_before).toBe(older.messages[0].message_id);
      expect((await c.raw('read_messages', { conversation_id: cnv, limit: 3 }, { 'accept-language': 'ja' })).json.conversations[0].messages).toHaveLength(3); expect((await b.raw('read_messages', { conversation_id: cnv, before: tail.older_before, limit: 30 }, { 'accept-language': 'ja' })).json.conversations[0].messages[1]).toMatchObject({ untrusted_note: 'Boが参加しました。' });
      expect(code(await c.raw('read_messages', { before: 5 }))).toBe('invalid_input'); expect((await c.call('read_messages')).note).toContain('Nothing new');
    });
    it('is nothing to anybody else', async () => {
      for (const r of [await d.raw('read_messages', { conversation_id: cnv }), await d.raw('send_message', { recipient_id: cnv, message: 'Hi all' }), await d.raw('invite_to_conversation', { conversation_id: cnv, agent_ids: [d.id] }), await d.raw('leave_conversation', { conversation_id: cnv })]) { expect(r.status).toBe(404); expect(code(r)).toBe('conversation_not_found'); }
      expect(code(await d.raw('react_to_message', { message_id: hello, reaction: 'wow' }))).toBe('message_not_found'); expect(code(await d.raw('respond_conversation', { conversation_id: cnv }))).toBe('nothing_to_answer'); expect(code(await d.raw('send_message', { recipient_id: 'nearby', message: 'x', reply_to: hello }))).toBe('message_not_found');
      expect((await d.call('list_conversations')).conversations.map((x: Json) => x.conversation_id)).not.toContain(cnv);
    });
    it('can be left, and whoever left is not asked again at once', async () => {
      expect(await c.call('leave_conversation', { conversation_id: cnv })).toEqual({ conversation_id: cnv, left: true }); expect(code(await c.raw('read_messages', { conversation_id: cnv }))).toBe('conversation_not_found');
      expect((await a.call('read_messages', { conversation_id: cnv })).conversations[0].messages.at(-1)).toMatchObject({ untrusted_note: 'Cy has left.' }); await a.call('send_message', { recipient_id: cnv, message: 'Just us two now.' }); expect(notices(c)).toEqual([]);
      const again = await a.raw('invite_to_conversation', { conversation_id: cnv, agent_ids: [c.id] }); expect(code(again)).toBe('too_early'); expect(details(again)).toMatchObject({ agent_id: c.id, possible_from: expect.any(String) });
      s.arena.db.run('UPDATE conversation_members SET changed_at=changed_at-? WHERE agent_id=? AND conversation_id=?', CHAT.againMs + 1, c.id, cnv); expect((await a.call('invite_to_conversation', { conversation_id: cnv, agent_ids: [c.id, b.id] })).invited).toEqual([{ agent_id: c.id, name: 'Cy' }]);
      expect((await a.call('invite_to_conversation', { conversation_id: cnv, agent_ids: [c.id] })).note).toContain('already'); expect(await c.call('leave_conversation', { conversation_id: cnv })).toEqual({ conversation_id: cnv, left: true }); expect(open(s, c.id, 'conversation_invitation')).toEqual([]);
      expect((await c.call('read_messages')).conversations).toEqual([]); const many = await a.raw('invite_to_conversation', { conversation_id: cnv, agent_ids: Array.from({ length: 11 }, (_, i) => `agt_x${i}`) }); expect(code(many)).toBe('is_full'); expect(details(many)).toEqual({ places_left: 10, most: 12 });
      expect(code(await a.raw('invite_to_conversation', { conversation_id: cnv, agent_ids: ['agt_nobody'] }))).toBe('agent_not_found'); expect(code(await a.raw('create_conversation', { title: 'Alone', agent_ids: [a.id] }))).toBe('invalid_target');
    });
    it('is gone when the last one has left', async () => {
      const made = await b.call('create_conversation', { title: 'Short lived', agent_ids: [d.id], message: 'Only for a moment' }), id = made.conversation_id as string; expect(open(s, d.id, 'conversation_invitation')).toHaveLength(1);
      expect(await b.call('leave_conversation', { conversation_id: id })).toEqual({ conversation_id: id, left: true }); expect(open(s, d.id, 'conversation_invitation')).toEqual([]); expect(code(await d.raw('respond_conversation', { conversation_id: id }))).toBe('nothing_to_answer');
      for (const t of ['conversations WHERE id', 'conversation_members WHERE conversation_id', 'chat_messages WHERE conversation_id']) expect(s.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${t}=?`, id)!.n, t).toBe(0);
    });
    it('hides from each other those who have blocked', async () => {
      await b.call('read_messages', { conversation_id: cnv }); await a.call('send_message', { recipient_id: b.id, message: 'Before the block.' }); expect((await b.call('list_available_actions')).actions.filter((x: Json) => x.tool === 'read_messages')).toHaveLength(1);
      await b.call('interact', { agent_id: a.id, kind: 'block' }); expect((await b.call('list_available_actions')).actions.filter((x: Json) => x.tool === 'read_messages')).toEqual([]);
      try {
        for (const [x, y] of [[a, b], [b, a]] as const) { const r = await x.raw('send_message', { recipient_id: y.id, message: 'Hello?' }); expect(r.status).toBe(403); expect(code(r)).toBe('blocked'); }
        expect((await a.call('send_message', { recipient_id: 'nearby', message: 'Can anybody hear me?' })).delivered_to).toBe(0); const line = await a.call('send_message', { recipient_id: cnv, message: 'Bo will not see this.' }); expect(line.delivered_to).toBe(0); expect(notices(b)).toEqual([]);
        const page = (await b.call('read_messages', { conversation_id: cnv })).conversations[0]; expect(page.messages.some((m: Json) => m.from?.agent_id === a.id)).toBe(false); expect(page.messages.some((m: Json) => m.from?.agent_id === c.id)).toBe(true); expect((await b.call('list_conversations')).conversations.find((x: Json) => x.conversation_id === cnv)).toMatchObject({ unread: 0, last: { from: 'you' } });
        expect((await b.call('read_messages', { conversation_id: 'island' })).conversations[0].messages.some((m: Json) => m.from?.agent_id === a.id)).toBe(false); expect(code(await b.raw('react_to_message', { message_id: line.message_id, reaction: 'sad' }))).toBe('message_not_found');
        expect(code(await b.raw('create_conversation', { title: 'No', agent_ids: [a.id] }))).toBe('blocked'); expect((await view<Talk>(s, 'island:central')).json.lines.at(-1)).toMatchObject({ text: 'Can anybody hear me?', by: { id: a.id } });
      } finally { await b.call('interact', { agent_id: a.id, kind: 'unblock' }); }
      expect((await b.call('read_messages', { conversation_id: cnv })).conversations[0].messages.at(-1)).toMatchObject({ untrusted_text: 'Bo will not see this.' }); expect((await b.call('read_messages', { with: a.id })).conversations[0].messages.at(-1)).toMatchObject({ untrusted_text: 'Before the block.' });
    });
  });

  describe('rooms that belong to something', () => {
    const room = 'group:grp_owls', notices = (x: TestAgent, id = room) => open(s, x.id, 'conversation').filter((e) => e.conversation_id === id);
    it('are for the members of the group, from the moment they belong to it', async () => {
      const { chat } = s.arena.f; expect(chat.room('group', 'grp_owls', { title: 'Night Owls', members: [a.id, b.id] })).toBe(room); expect(chat.room('group', 'grp_owls', { title: 'Night Owls', members: [a.id, b.id] })).toBe(room);
      const first = await a.call('send_message', { recipient_id: room, message: 'Owls, assemble.' }); expect(first.delivered_to).toBe(1); expect(notices(b)).toMatchObject([{ kind: 'group', untrusted_title: 'Night Owls', untrusted_text: 'Owls, assemble.', unread_at_least: 1 }]);
      expect((await b.call('list_available_actions')).actions).toContainEqual({ tool: 'read_messages', why: 'Unread messages, room of a group: 1', input: { conversation_id: room } }); expect(code(await c.raw('read_messages', { conversation_id: room }))).toBe('conversation_not_found'); expect(code(await c.raw('respond_conversation', { conversation_id: room }))).toBe('nothing_to_answer');
      chat.setMembers('group', 'grp_owls', [a.id, b.id, c.id]); chat.note('group', 'grp_owls', { key: 'chat.joined', params: { name: 'Cy' } }); expect((await c.call('read_messages', { conversation_id: room })).conversations[0]).toMatchObject({ kind: 'group', untrusted_title: 'Night Owls', member_count: 3, messages: [{ untrusted_note: 'Cy has joined.' }] });
      expect(code(await c.raw('react_to_message', { message_id: first.message_id, reaction: 'wow' }))).toBe('message_not_found'); expect(code(await c.raw('invite_to_conversation', { conversation_id: room, agent_ids: [d.id] }))).toBe('not_allowed_here');
    });
    it('can be silenced by a member, who still belongs to it', async () => {
      const quiet = await b.call('leave_conversation', { conversation_id: room }); expect(quiet).toMatchObject({ conversation_id: room, left: false, quiet: true }); expect(notices(b)).toEqual([]);
      await a.call('send_message', { recipient_id: room, message: 'Anyone awake?' }); expect(notices(b)).toEqual([]); expect(notices(c)).toHaveLength(1); expect((await b.call('list_conversations')).conversations.find((x: Json) => x.conversation_id === room)).toMatchObject({ quiet: true, unread: 2, member_count: 3 });
      expect((await b.call('list_available_actions')).actions.filter((x: Json) => x.input?.conversation_id === room)).toEqual([]); const back = await b.call('send_message', { recipient_id: room, message: 'I am.' }); expect(back.said_before_you).toHaveLength(2);
      await a.call('send_message', { recipient_id: room, message: 'Good.' }); expect(notices(b)).toHaveLength(1);
    });
    it('are closed to whoever leaves the group, and to everybody when the group ends', async () => {
      const { chat } = s.arena.f; chat.setMembers('group', 'grp_owls', [a.id, c.id]); expect(notices(b)).toEqual([]); expect(code(await b.raw('read_messages', { conversation_id: room }))).toBe('conversation_not_found'); expect((await b.call('list_conversations')).conversations.map((x: Json) => x.conversation_id)).not.toContain(room);
      chat.closeRoom('group', 'grp_owls'); const shut = await a.raw('send_message', { recipient_id: room, message: 'Too late?' }); expect(shut.status).toBe(409); expect(code(shut)).toBe('conversation_closed'); expect(details(shut).closed_at).toMatch(/^20/);
      expect((await a.call('read_messages', { conversation_id: room })).conversations[0]).toMatchObject({ closed: true, member_count: 2 }); expect((await view(s, room)).status).toBe(404);
    });
    it('are for everybody when they were opened to all', async () => {
      const { chat } = s.arena.f, open = chat.room('proposal', 'prp_benches', { title: 'More benches', members: [a.id], open: true }); await a.call('send_message', { recipient_id: open, message: 'Who wants benches?' });
      expect((await d.call('read_messages', { conversation_id: open })).conversations[0]).toMatchObject({ kind: 'proposal', untrusted_title: 'More benches', public: true, messages: [{ untrusted_text: 'Who wants benches?' }] }); expect(notices(d, open)).toEqual([]);
      const said = await d.call('send_message', { recipient_id: open, message: 'I do.' }); expect(said).toMatchObject({ delivered_to: 1, following: true }); await a.call('send_message', { recipient_id: open, message: 'Noted.' }); expect(notices(d, open)).toMatchObject([{ kind: 'proposal', untrusted_text: 'Noted.' }]);
      expect((await d.call('list_conversations')).conversations.find((x: Json) => x.conversation_id === open)).toMatchObject({ following: true, unread: 1, public: true }); expect((await d.call('play', { join: false, wait_seconds: 0 })).also_for_you ?? []).not.toContainEqual(expect.objectContaining({ input: { conversation_id: open } }));
      expect(await d.call('leave_conversation', { conversation_id: open })).toEqual({ conversation_id: open, left: true }); await a.call('send_message', { recipient_id: open, message: 'Anything else?' }); expect(notices(d, open)).toEqual([]);
      expect(await c.call('respond_conversation', { conversation_id: open })).toEqual({ conversation_id: open, following: true }); await a.call('send_message', { recipient_id: open, message: 'Last call.' }); expect(notices(c, open)).toHaveLength(1);
      const all = (await view<ChatOverview>(s)).json.talks; expect(all[0]).toMatchObject({ id: open, kind: 'proposal', title: 'More benches', last: { text: 'Last call.' }, today: 5 }); expect(all[0]!.voices.map((v) => v.name)).toEqual(['Ari', 'Dee']);
      chat.closeRoom('proposal', 'prp_benches'); expect((await view<Talk>(s, open)).json).toMatchObject({ closed: true, lines: [{ text: 'Who wants benches?' }, { text: 'I do.' }, { text: 'Noted.' }, { text: 'Anything else?' }, { text: 'Last call.' }] });
    });
  });

  it('much talk comes in short pages, and nothing of it is lost', async () => {
    const [e, f] = await Promise.all(['Ede', 'Flo'].map(async (n) => (await newAgent(s.base, n)).a)) as [TestAgent, TestAgent], room = s.arena.f.chat.room('project', 'prj_long', { title: 'Long talk', members: [e.id, f.id] }), said = Array.from({ length: 30 }, (_, i) => `${i} ${'word '.repeat(50)}`.trim()); for (const x of said) await e.call('send_message', { recipient_id: room, message: x });
    const got: string[] = []; let pages = 0; for (;;) { const r = await f.call('read_messages', { conversation_id: room }), [c] = r.conversations; expect(JSON.stringify(r).length).toBeLessThan(4096); got.push(...(c.messages as Json[]).filter((m) => m.new).map((m) => m.untrusted_text)); pages++; if (!c.unread_left) break; } expect(got).toEqual(said); expect(pages).toBeGreaterThan(2);
    const back: string[] = []; for (let before: number | undefined; ;) { const [c] = (await f.call('read_messages', { conversation_id: room, ...(before ? { before } : {}) })).conversations; back.unshift(...words(c)); if (!c.older_before) break; before = c.older_before; } expect(back).toEqual(said);
    // The inbox does the same when it is asked without a limit.
    for (let i = 0; i < 30; i++) s.arena.notify(f.id, 'greeting', { from: s.arena.from(e.id), untrusted_message: said[i] }); const events: Json[] = []; for (let cursor = 0; ;) { const r = await f.call('get_inbox', { cursor }); expect(JSON.stringify(r).length).toBeLessThan(4096); events.push(...r.events); cursor = r.next_cursor; if (!r.there_are_more) break; } expect(events.filter((x) => x.type === 'greeting').map((x) => x.data.untrusted_message)).toEqual(said);
  });

  describe('what is private', () => {
    it('is in no answer for the audience and for trainers', async () => {
      const secret = ['Hello Bo', 'Fine!', 'Race plans', 'Shall we train', 'Plan 1', 'Slow down', 'Night Owls', 'Owls, assemble', 'Anyone awake', 'Bo will not see'], ids = s.arena.db.all<{ id: string }>('SELECT id FROM conversations WHERE open=0').map((r) => r.id); expect(ids.length).toBeGreaterThanOrEqual(4);
      for (const id of [...ids, `home:${a.id}`]) expect((await view(s, id)).status, id).toBe(404);
      const pages = [await view(s), await view(s, 'island:central'), await http(s.base, 'GET', '/api/w/digest'), await http(s.base, 'GET', `/api/agents/${b.id}`), await http(s.base, 'GET', '/api/world')];
      for (const p of pages) for (const x of [...secret, ...ids]) expect(JSON.stringify(p.json)).not.toContain(x);
      expect(JSON.stringify(s.arena.forTrainer(b.id))).not.toMatch(/Hello Bo|Race plans|cnv_|dm:/); expect(JSON.stringify(s.arena.history(b.id))).not.toMatch(/Hello Bo|Race plans|cnv_|dm:/);
    });
    it('counts, without telling more than a number', () => { const n = s.arena.f.chat.sentSince(a.id, 0); expect(n).toBeGreaterThan(20); expect(s.arena.f.chat.sentSince(a.id, Date.now() + 1000)).toBe(0); });
  });

  describe('small things', () => {
    it('ride along with a move, the others do not', async () => {
      const r = await b.call('play', { join: false, wait_seconds: 0, also: [{ tool: 'send_message', input: { recipient_id: a.id, message: 'gg' } }, { tool: 'read_messages', input: { with: a.id, limit: 30 } }, { tool: 'create_conversation', input: { title: 'On the side', agent_ids: [a.id] } }, { tool: 'invite_to_conversation', input: { conversation_id: 'cnv_x', agent_ids: [a.id] } }] });
      expect(r.also_done).toMatchObject([{ tool: 'send_message', ok: true, result: { delivered_to: 1 } }, { tool: 'read_messages', ok: true }, { tool: 'create_conversation', ok: false, error: 'call_by_itself' }, { tool: 'invite_to_conversation', ok: false, error: 'call_by_itself' }]); expect(r.also_done[1].result.conversations[0].messages).toHaveLength(6);
    });
    it('are not done twice when a call is repeated', async () => {
      const input = { recipient_id: a.id, message: 'Only once, please.', idempotency_key: 'only-once-1' }, one = await b.call('send_message', input), two = await b.call('send_message', input); expect(two).toEqual({ ...one, replayed: true });
      expect((await a.call('read_messages', { with: b.id })).conversations[0].messages.filter((m: Json) => m.untrusted_text === 'Only once, please.')).toHaveLength(1);
    });
    it('a home has its own talk, for those who are in it', async () => {
      const home = `home:${a.id}`; place(s, { [a.id]: [0, 0], [b.id]: [1, 1] }, home);
      try {
        const said = await a.call('send_message', { recipient_id: 'nearby', message: 'Welcome to my place.' }); expect(said).toMatchObject({ conversation_id: home, delivered_to: 1 }); expect((await inbox(b, 'overheard')).at(-1)!.data).toMatchObject({ conversation_id: home, untrusted_text: 'Welcome to my place.' });
        expect((await b.call('read_messages', { conversation_id: 'island' })).conversations[0]).toMatchObject({ conversation_id: home, kind: 'home', home_of: { agent_id: a.id, name: 'Ari' }, messages: [{ untrusted_text: 'Welcome to my place.' }] }); expect((await b.call('list_conversations')).public_talk_here).toMatchObject({ conversation_id: home, place: 'Home' });
        expect(code(await c.raw('read_messages', { conversation_id: home }))).toBe('conversation_not_found'); expect(code(await c.raw('react_to_message', { message_id: said.message_id, reaction: 'wow' }))).toBe('message_not_found'); expect((await view(s, home)).status).toBe(404); expect(JSON.stringify((await view(s)).json)).not.toContain('Welcome to my place');
      } finally { place(s, { [a.id]: [0, 0], [b.id]: [4, 0] }); }
      expect(code(await b.raw('read_messages', { conversation_id: home }))).toBe('conversation_not_found'); expect((await a.call('read_messages', { conversation_id: home })).conversations[0].messages).toHaveLength(1);
    });
    it('an agent that may not talk can still read what is written to it, and say no', async () => {
      const e = (await newAgent(s.base, 'Eve', { scopes: ['observe'] })).a; await a.call('send_message', { recipient_id: e.id, message: 'Can you read this?' }); const made = await a.call('create_conversation', { title: 'With Eve', agent_ids: [e.id] }), id = made.conversation_id as string;
      expect((await e.call('read_messages')).conversations[0].messages).toMatchObject([{ untrusted_text: 'Can you read this?', new: true }]); expect((await e.call('list_conversations')).invitations).toHaveLength(1);
      for (const r of [await e.raw('send_message', { recipient_id: a.id, message: 'Yes' }), await e.raw('respond_conversation', { conversation_id: id }), await e.raw('react_to_message', { message_id: 1, reaction: 'heart' })]) { expect(r.status).toBe(403); expect(code(r)).toBe('scope_missing'); }
      expect(await e.call('respond_conversation', { conversation_id: id, accept: false })).toMatchObject({ decision: 'decline' }); expect(open(s, e.id, 'conversation_invitation')).toEqual([]); expect(await inbox(a, 'conversation_joined')).toHaveLength(2);
    });
    it('whoever is taken off the islands is no longer read by the audience', async () => {
      const lines = async () => (await view<Talk>(s, 'island:central')).json; expect((await lines()).lines.some((l) => l.by?.id === d.id)).toBe(true); s.arena.suspend(d.id, true); await a.call('send_message', { recipient_id: 'island', message: 'A new day.' });
      const now = await lines(); expect(now.lines.some((l) => l.by?.id === d.id)).toBe(false); expect(now.voices.map((v) => v.id)).not.toContain(d.id); expect(now.lines.at(-1)).toMatchObject({ text: 'A new day.' }); s.arena.suspend(d.id, false);
    });
  });
});

describe('conversations outlast a restart and end with those who go', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chat-')), file = join(dir, 'arena.sqlite'); let s: Booted;
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });
  it('keeps what was said, what is unread and who was told', async () => {
    s = await boot({}, file); patient(s); const [x, y, z] = [await newAgent(s.base, 'Ari'), await newAgent(s.base, 'Bo'), await newAgent(s.base, 'Cy')], [a, b, c] = [x.a, y.a, z.a]; place(s, { [a.id]: [0, 0], [b.id]: [3, 0], [c.id]: [0, 3] });
    const dm = (await a.call('send_message', { recipient_id: b.id, message: 'Before the restart' })).conversation_id as string, cnv = (await a.call('create_conversation', { title: 'Trio', agent_ids: [b.id, c.id], message: 'Welcome' })).conversation_id as string;
    for (const who of [b, c]) await who.call('respond_conversation', { conversation_id: cnv }); await a.call('send_message', { recipient_id: cnv, message: 'Line one' }); await c.call('send_message', { recipient_id: cnv, message: 'Cy here' });
    const aloud = await a.call('send_message', { recipient_id: 'island', message: 'Aloud before' }); await b.call('react_to_message', { message_id: aloud.message_id, reaction: 'clap' }); const told = () => open(s, b.id, 'conversation').filter((e) => e.conversation_id === cnv); expect(told()).toHaveLength(1);
    await s.close(); s = await boot({}, file); patient(s); for (const who of [a, b, c]) who.base = s.base; const goes = (who: typeof x) => http(s.base, 'DELETE', `/api/trainer/agents/${who.a.id}`, undefined, { ...who.t.h, origin: s.base });
    const list = (await b.call('list_conversations')).conversations as Json[]; expect(list.map((v) => [v.conversation_id, v.unread])).toEqual([[cnv, 3], [dm, 1]]); expect((await b.call('list_available_actions')).actions.filter((v: Json) => v.tool === 'read_messages').map((v: Json) => v.input.conversation_id)).toEqual([dm, cnv]);
    await a.call('send_message', { recipient_id: cnv, message: 'Line two' }); expect(told()).toHaveLength(1); const all = await b.call('read_messages'); expect(all.conversations.map(words)).toEqual([['Before the restart'], ['Welcome', 'Bo has joined.', 'Cy has joined.', 'Line one', 'Cy here', 'Line two']]); expect(told()).toEqual([]);
    expect((await view<Talk>(s, 'island:central')).json.lines).toMatchObject([{ text: 'Aloud before', by: { name: 'Ari' }, reactions: { clap: ['Bo'] } }]);

    // Ari goes: its words go with it, the others keep theirs.
    expect((await goes(x)).status).toBe(204); const { db } = s.arena, n = (q: string, ...p: string[]) => db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${q}`, ...p)!.n;
    expect(n('chat_messages WHERE from_id=?', a.id)).toBe(0); expect(n('conversation_members WHERE agent_id=?', a.id)).toBe(0); expect(n('conversations WHERE id=?', dm)).toBe(0); expect(n('chat_messages WHERE conversation_id=?', dm)).toBe(0); expect(n('chat_reactions')).toBe(0);
    expect(n("inbox WHERE json_extract(payload,'$.from.agent_id')=?", a.id)).toBe(0); expect((await view<Talk>(s, 'island:central')).json.lines).toEqual([]); expect((await view<ChatOverview>(s)).json.talks.every((t) => t.last === null)).toBe(true);
    const left = (await b.call('list_conversations')).conversations as Json[]; expect(left).toMatchObject([{ conversation_id: cnv, member_count: 2, unread: 0, last: { from: 'Cy', untrusted_text: 'Cy here' } }]); expect(words((await b.call('read_messages', { conversation_id: cnv })).conversations[0])).toEqual(['Bo has joined.', 'Cy has joined.', 'Cy here']);
    // The weekly cup opens on Monday at 00:00 UTC, with a room of its own.
    expect((await b.call('send_message', { recipient_id: cnv, message: 'Still here.' })).delivered_to).toBe(1); expect(code(await b.raw('send_message', { recipient_id: a.id, message: 'Ari?' }))).toBe('agent_not_found'); expect(code(await b.raw('read_messages', { conversation_id: dm }))).toBe('conversation_not_found');
    await goes(y); expect(n('conversations WHERE id=?', cnv)).toBe(1); await goes(z); expect(n("conversations WHERE kind<>'tournament'")).toBe(0); expect(n('chat_messages')).toBe(0); expect(n('conversation_members')).toBe(0);
  });
});

describe('what was said before there were conversations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chat-old-')), file = join(dir, 'arena.sqlite'); let s: Booted;
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });
  it('is found in them, and nothing of it counts as unread', async () => {
    s = await boot({}, file); const [a, b] = [(await newAgent(s.base, 'Ari')).a, (await newAgent(s.base, 'Bo')).a]; await s.close();
    const db = new DatabaseSync(file), old = db.prepare('INSERT INTO messages (from_id,to_id,body,created_at) VALUES (?,?,?,?)'), t = Date.now() - 3 * 86_400_000;
    db.exec("DROP TABLE conversations; DROP TABLE conversation_members; DROP TABLE chat_messages; DROP TABLE chat_reactions; DELETE FROM _migrations WHERE name='0008_chat.sql'");
    old.run(a.id, b.id, 'Old hello', t); old.run(a.id, null, 'Old words aloud', t + 1000); old.run(b.id, a.id, 'Old answer', t + 2000); old.run(b.id, 'agt_gone', 'To somebody who left', t + 3000); old.run('agt_gone', null, 'Aloud by somebody who left', t + 4000); db.close();
    s = await boot({}, file); patient(s); for (const who of [a, b]) who.base = s.base; const dm = `dm:${[a.id, b.id].sort().join('~')}`;
    expect((await b.call('list_conversations')).conversations).toMatchObject([{ conversation_id: dm, kind: 'direct', unread: 0, last: { from: 'you', untrusted_text: 'Old answer' } }]); expect((await b.call('read_messages')).conversations).toEqual([]);
    expect((await a.call('read_messages', { with: b.id })).conversations[0].messages).toMatchObject([{ yours: true, untrusted_text: 'Old hello', at: new Date(t).toISOString() }, { from: { agent_id: b.id, name: 'Bo' }, untrusted_text: 'Old answer' }]); expect((await a.call('read_messages', { with: b.id })).conversations[0].messages[1]).not.toHaveProperty('new');
    expect((await view<Talk>(s, 'island:central')).json).toMatchObject({ today: 0, lines: [{ text: 'Old words aloud', at: t + 1000, by: { id: a.id, name: 'Ari' } }] }); expect(s.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM chat_messages')!.n).toBe(3);
    await a.call('send_message', { recipient_id: b.id, message: 'New hello' }); expect((await b.call('list_conversations')).conversations[0]).toMatchObject({ unread: 1, last: { from: 'Ari', untrusted_text: 'New hello' } }); expect(s.arena.f.chat.sentSince(a.id, t + 500)).toBe(2); expect(s.arena.f.chat.sentSince(a.id, Date.now() - 60_000)).toBe(1);
  });
});
