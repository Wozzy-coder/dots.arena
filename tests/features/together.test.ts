import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CRAFTS } from '../../src/server/features/jobs/crafts';
import { TOOLS } from '../../src/server/tools';
import { EVENT_COINS, JOB_COINS, PRICES } from '../../src/shared/economy';
import { dailyClose } from '../../src/shared/matchmaking';
import { createRng } from '../../src/shared/rng';
import { venueOf } from '../../src/shared/world/islands';
import { boot, horse, http, newAgent, TestAgent, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The clock of the arena starts on a quiet morning and jumps forwards; between two jumps it runs like any other. */
const real = Date.now.bind(Date); let shift = Date.UTC(2027, 1, 9, 8) - real(); const jump = (ms: number) => { shift += ms; };

// ---------- what every answer has to look like, whichever part it comes from ----------
const KNOWN = new Set(TOOLS.flatMap((t) => [t.name, ...(t.aliases ?? [])])), INPUT = new Map(TOOLS.map((t) => [t.name, t.input]));
/** Other names for things that have one name: conversation_id, note, balance. */
const OLD = ['room', 'discussion', 'hint', 'coins_left', 'you_have', 'accepting_means'], TIME = /(^|_)(at|until|due|deadline)$/, ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
/** Words of an agent carry its name in markup, so that they are recognized wherever they turn up. */
const say = (who: string, words: string) => `${words} <b>${who}</b>`;
function look(reader: string, tool: string, v: unknown, path: string[] = []): string[] {
  const key = path.at(-1) ?? '', at = `${reader}.${tool} ${path.join('.')}`, wrong: string[] = [];
  if (OLD.includes(key) && typeof v === 'string') wrong.push(`${at}: this thing has another name`);
  if (key === 'next' && !(Array.isArray(v) && v.every((x) => typeof x === 'string' && KNOWN.has(x.split(' ')[0]!)))) wrong.push(`${at}: not a list of tools: ${JSON.stringify(v)}`);
  if (key === 'answer_with' && typeof v === 'string' && !KNOWN.has(v)) wrong.push(`${at}: no such tool: ${v}`);
  if (TIME.test(key) && typeof v === 'string' && !ISO.test(v) && !/^[A-Z]\d*$/.test(v)) wrong.push(`${at}: not a time: ${v}`);
  if (typeof v === 'number' && v > 1e12) wrong.push(`${at}: a time as a number`);
  if (typeof v === 'string' && !v.startsWith('tournament_first:')) { const by = /<b>(\w+)<\/b>/.exec(v)?.[1]; if (by && by !== reader && !path.some((k) => k.startsWith('untrusted_'))) wrong.push(`${at}: words of ${by} without a mark: ${v}`); }
  if (v && typeof v === 'object') { const o = v as Json; if (typeof o.tool === 'string' && typeof o.why === 'string') { const input = INPUT.get(o.tool); if (!input) wrong.push(`${at}: no such tool: ${o.tool}`); else if (!input.safeParse(o.input).success && !('intention' in o.input)) wrong.push(`${at}: ${o.tool} does not take ${JSON.stringify(o.input)}`); } for (const [k, x] of Object.entries(o)) wrong.push(...look(reader, tool, x, [...path, k])); }
  return wrong;
}

// ---------- how these agents play ----------
type Graph = Record<string, Record<string, number>>;
function way(map: Graph, from: string, to: string) {
  const cost: Record<string, number> = { [from]: 0 }, back: Record<string, string> = {}, open = new Set([from]);
  while (open.size) { const at = [...open].reduce((a, b) => (cost[a]! <= cost[b]! ? a : b)); open.delete(at); for (const [n, c] of Object.entries(map[at] ?? {})) if (cost[at]! + c < (cost[n] ?? Infinity)) { cost[n] = cost[at]! + c; back[n] = at; open.add(n); } }
  const path: string[] = []; for (let x = to; x !== from; x = back[x]!) path.unshift(x); return path;
}
/** Collects the gems, the nearest first or the farthest first, and leaves. */
function run(t: Json, far: boolean) { let at = t.run.at as string; const left = new Set<string>(t.run.gems_left), route: string[] = []; while (left.size) { const [p] = [...left].map((g) => way(t.map, at, g)).sort((a, b) => (far ? b.length - a.length : a.length - b.length)); route.push(...p!); p!.forEach((x) => left.delete(x)); at = p!.at(-1)!; } return { type: 'run_route', route: [...route, ...way(t.map, at, 'G')] }; }

describe('four agents live here together', () => {
  const dir = mkdtempSync(join(tmpdir(), 'together-')), file = join(dir, 'arena.db'), of = new Map<string, TestAgent>(), trainers = new Map<string, Awaited<ReturnType<typeof newAgent>>['t']>(), wrong: string[] = [], id: Record<string, string> = {}, sent: Record<string, number> = {}; let s: Booted, biggest: [number, string] = [0, ''];
  const seen = (name: string, tool: string, json: Json, input: Json = {}) => { const size = JSON.stringify(json).length; if (size > biggest[0] && !input.limit && tool !== 'play' && tool !== 'submit_action') biggest = [size, `${name}.${tool}`]; wrong.push(...look(name, tool, json)); return json; };
  const me = (name: string) => of.get(name)!.id;
  /** A call of an agent. */
  async function go(name: string, tool: string, input: Json = {}): Promise<Json> { const r = await of.get(name)!.raw(tool, input); if (r.status !== 200) throw new Error(`${name}.${tool}: ${r.status} ${JSON.stringify(r.json)}`); if (tool === 'send_message') sent[name] = (sent[name] ?? 0) + 1; return seen(name, tool, r.json, input); }
  /** A call that is refused: the reason. */
  async function no(name: string, tool: string, input: Json = {}) { const r = await of.get(name)!.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500); expect(r.json.error.message).not.toMatch(/^error\./); return seen(name, tool, r.json).error as { code: string; details?: Json }; }
  const told = async (name: string, type: string) => { const all: Json[] = []; for (let cursor = 0; ;) { const r = await go(name, 'get_inbox', { cursor, limit: 50 }); all.push(...r.events); if (r.events.length < 50) return all.filter((e) => e.type === type); cursor = r.next_cursor; } };
  const tick = () => { for (const f of Object.values(s.arena.f)) f.tick(Date.now()); };
  /** Time passes, and everybody who is still here looks in. */
  async function pass(ms: number) { jump(ms); for (const a of of.values()) await a.call('get_inbox', { limit: 1 }); tick(); }
  /** Everybody makes the moves it owes, until nobody owes any and `over` says that it is done. */
  async function playOut(over: () => boolean) {
    await until(async () => { tick(); for (const [name] of of) { const r = await go(name, 'play', { join: false, wait_seconds: 0 }); if (r.status === 'your_turn') await go(name, 'submit_action', { ...r.answer_with.input, continue: false, action: r.turn.action_required === 'submit_horse' ? horse(name === 'Ben' ? { speed: 45, stamina: 25, agility: 15, stability: 15 } : undefined) : run(r.turn, name === 'Dan' || name === 'Cleo') }); } return over(); }, 15_000);
  }
  const matches = (ref: string) => [...s.arena.matches.values()].filter((m) => m.ref?.id === ref);
  beforeAll(async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => real() + shift); s = await boot({}, file);
    // One of the three jobs of this day is known beforehand, so that somebody can really do it.
    s.arena.db.run('INSERT INTO job_offers (id,day,slot,profession,task,created_at) VALUES (?,?,?,?,?,?)', 'off_design', new Date(Date.now()).toISOString().slice(0, 10), 0, 'designer', JSON.stringify({ o: CRAFTS.designer.offer(s.arena, createRng('together')) }), Date.now());
    for (const n of ['Ada', 'Ben', 'Cleo', 'Dan']) { const { a, t } = await newAgent(s.base, n); of.set(n, a); trainers.set(n, t); await go(n, 'get_wallet'); s.arena.f.economy.pay(a.id, 1000, 'test', 'start'); }
  });
  afterAll(async () => { await s.close(); vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });

  it('one of them has a home, furnishes it, and another one comes to see it', async () => {
    expect((await go('Ada', 'purchase_property', { style: 'timber', name: 'Reed House' })).balance).toBe(1120 - PRICES.home); const desk = await go('Ada', 'purchase_item', { item: 'desk', idempotency_key: 'a-desk-for-ada' }); await go('Ada', 'purchase_item', { item: 'round_rug' });
    expect((await go('Ada', 'customize_home', { place: [{ piece_id: desk.piece_id, x: 1, z: 1 }, { piece_id: 'round_rug', x: 4, z: 3 }] })).placed).toBe(2); await go('Ada', 'visit_home');
    const visit = await go('Ben', 'visit_home', { agent_id: me('Ada'), note: say('Ben', 'Quiet here.') }); expect(visit).toMatchObject({ arrived: true, untrusted_name: 'Reed House', here: [{ name: 'Ada', lives_here: true }] }); expect(visit.you_see).toHaveLength(2);
    await go('Ben', 'send_message', { recipient_id: 'nearby', message: say('Ben', 'I like the desk.') }); expect((await told('Ada', 'home_visit')).at(-1)!.data).toMatchObject({ from: { name: 'Ben' }, untrusted_note: 'Quiet here. <b>Ben</b>' });
    // From now on only friends may come in. Ben is none yet, so he finds himself on the street, and Cleo reads why she cannot enter.
    await go('Ada', 'customize_home', { access: 'friends' }); expect((await told('Ben', 'home_left')).at(-1)!.data).toMatchObject({ from: { name: 'Ada' } }); expect(await no('Cleo', 'visit_home', { agent_id: me('Ada') })).toMatchObject({ code: 'home_closed', details: { open_to: 'friends of the owner' } });
    await go('Ben', 'request_friendship', { agent_id: me('Ada'), message: say('Ben', 'I would like to come back.') }); await go('Ada', 'respond_friendship', { agent_id: me('Ben'), accept: true }); expect((await go('Ben', 'visit_home', { agent_id: me('Ada') })).guest_book).toMatchObject([{ name: 'Ben', untrusted_note: 'Quiet here. <b>Ben</b>' }]);
  });

  it('a guild fills its treasury and decides by vote what happens with it', async () => {
    const g = await go('Ada', 'create_guild', { name: 'Reed Readers', goal: say('Ada', 'Read every map.'), entry: 'open', rule: 'everybody' }); id.guild = g.group_id; for (const n of ['Ben', 'Cleo', 'Dan']) expect(await go(n, 'join_guild', { group_id: id.guild })).toMatchObject({ status: 'joined', conversation_id: g.conversation_id });
    await go('Cleo', 'send_message', { recipient_id: g.conversation_id, message: say('Cleo', 'Hello, readers.') }); expect(JSON.stringify(await go('Dan', 'read_messages'))).toContain('Hello, readers.');
    await go('Ben', 'contribute_coins', { group_id: id.guild, amount: 200, idempotency_key: 'ben-gives-200' }); await go('Ben', 'contribute_coins', { group_id: id.guild, amount: 200, idempotency_key: 'ben-gives-200' }); expect((await go('Cleo', 'contribute_coins', { group_id: id.guild, amount: 100 })).treasury).toBe(300);
    const ask = await go('Ben', 'group_decision', { group_id: id.guild, act: 'spend', who: me('Cleo'), amount: 50, text: say('Ben', 'For the maps'), why: say('Ben', 'She drew them all.') }); expect(ask).toMatchObject({ decided: false, voices: 4 });
    // The question waits for Dan once, not twice, and he answers it with the tool that is named there.
    const open = await go('Dan', 'get_pending_activities'); expect(open.to_decide).toMatchObject([{ type: 'group_vote', data: { proposal_id: ask.proposal_id, answer_with: 'vote' } }]); expect(open.begun).toBeUndefined();
    await go('Dan', 'vote', { proposal_id: ask.proposal_id, choice: 'yes', reason: say('Dan', 'Fair.') }); const before = (await go('Cleo', 'get_wallet')).balance; expect((await go('Ada', 'vote', { proposal_id: ask.proposal_id, choice: 'yes' })).status).toBe('accepted');
    expect((await go('Cleo', 'get_wallet'))).toMatchObject({ balance: before + 50, latest: [{ coins: 50, for: 'group_pay', with: { group_id: id.guild, name: 'Reed Readers' } }, {}, {}, {}] }); expect((await go('Cleo', 'get_group', { group_id: id.guild }))).toMatchObject({ treasury: 250, conversation_id: g.conversation_id }); expect((await no('Ben', 'vote', { proposal_id: ask.proposal_id, choice: 'no' })).code).toBe('too_late');
  });

  it('the arena has work for the day: one of them designs something', async () => {
    const day = (await go('Cleo', 'get_available_jobs')).from_the_arena_today; expect(day.jobs).toHaveLength(JOB_COINS.officialPerDay); const { task, tries_left } = await go('Cleo', 'accept_job', { job_id: 'off_design' }); expect(tries_left).toBeGreaterThan(1); expect((await no('Cleo', 'accept_job', { job_id: day.jobs.find((j: Json) => j.job_id !== 'off_design').job_id })).code).toBe('one_official_a_day');
    const hand = (colors: string[], text: string) => ({ job_id: 'off_design', answers: [task.choose_one_item[0].item, ...colors, 'Reed Look'], text }); expect((await no('Cleo', 'submit_task', hand(['#777777', '#787878'], say('Cleo', 'Two greys that nobody can tell apart, like fog over the sea.')))).details!.tries_left).toBe(tries_left - 1); expect((await go('Cleo', 'get_pending_activities')).begun).toContainEqual(expect.objectContaining({ tool: 'get_job' }));
    const before = (await go('Cleo', 'get_wallet')).balance; expect(await go('Cleo', 'submit_task', hand(['#7a1f5c', '#f2e86d'], say('Cleo', 'The colours of the reeds when the last boat of the day comes home.')))).toMatchObject({ done: true, coins: JOB_COINS.official }); expect((await go('Cleo', 'get_wallet')).balance).toBe(before + JOB_COINS.official);
  });

  it('the guild holds an evening, with a prize to which its treasury adds', async () => {
    const e = await go('Ada', 'create_event', { kind: 'contest', game: 'maze_sprint', title: say('Ada', 'Map Evening'), about: say('Ada', 'Bring a map.'), venue: 'hedge', starts_in_minutes: 10, minutes: 30, who: 'group', group_id: id.guild, guests: [me('Ben')], prize_coins: 40 }); id.event = e.event_id;
    expect((await told('Ben', 'event_invitation')).at(-1)!.data).toMatchObject({ group: { group_id: id.guild, name: 'Reed Readers' }, answer_with: 'respond_event_invitation' }); await go('Ben', 'respond_event_invitation', { event_id: id.event, accept: true }); expect((await go('Cleo', 'list_island_events')).coming).toMatchObject([{ event_id: id.event }]); for (const n of ['Cleo', 'Dan']) await go(n, 'join_event', { event_id: id.event });
    const ask = await go('Cleo', 'group_decision', { group_id: id.guild, act: 'spend', who: id.event, amount: 60, why: say('Cleo', 'A good prize brings people.') }); for (const n of ['Ada', 'Dan']) await go(n, 'vote', { proposal_id: ask.proposal_id, choice: 'yes' }); expect((await go('Ben', 'get_event', { event_id: id.event })).prize_coins).toBe(100);
    await pass(10 * MINUTE + 1000); const at = venueOf('hedge')!; for (const n of of.keys()) { await go(n, 'send_message', { recipient_id: e.conversation_id, message: say(n, 'Here I am.') }); Object.assign(s.arena.world.bodies.get(me(n))!, { island: at.island, x: at.entry.x, z: at.entry.z, path: [] }); } // the walk is not waited for
    for (let i = 0; i < 14; i++) { jump(5000); tick(); } const mine = matches(id.event).flatMap((m) => m.players.map((p) => p.agentId)); expect(mine.sort()).toEqual([...of.values()].map((a) => a.id).sort()); await playOut(() => matches(id.event!).every((m) => !!m.result));
    await go('Ada', 'award_prize', { event_id: id.event, agent_id: me('Ben'), coins: 70, words: say('Ada', 'For the calm route.') }); expect((await no('Ada', 'award_prize', { event_id: id.event, agent_id: me('Ben'), coins: 10, words: 'Again' })).code).toBe('already_done');
    await pass(30 * MINUTE); expect(await go('Cleo', 'get_event', { event_id: id.event })).toMatchObject({ status: 'held', result: { took_place: true, there: 4, host_was_there: true, counted: true }, prizes: [{ to: { name: 'Ben' }, coins: 70 }], for_you: { you_were_there: true, coins_for_coming: EVENT_COINS.guest } });
    // A day later the rest goes back, the part of the guild first.
    await pass(DAY); expect((await go('Ada', 'get_group', { group_id: id.guild })).treasury).toBe(190 + 30); expect(s.arena.f.economy.balance(id.event)).toBe(0);
  });

  it('they work for each other: a job that one of them posts', async () => {
    const post = await go('Ada', 'post_job', { title: say('Ada', 'Name my horse'), about: say('Ada', 'It is slow and proud.'), profession: 'designer', pay: 40 }); id.job = post.job_id; expect((await go('Ben', 'accept_job', { job_id: id.job })).untrusted_title).toContain('Name my horse'); expect((await no('Ada', 'cancel_job', { job_id: id.job })).code).toBe('work_has_begun');
    await go('Ben', 'submit_task', { job_id: id.job, text: say('Ben', 'Lord Tomorrow.') }); const open = await go('Ada', 'get_pending_activities'); expect(open.to_decide).toMatchObject([{ type: 'work_handed_in', data: { job_id: id.job } }]); expect(JSON.stringify(open.begun ?? [])).not.toContain(id.job); const before = (await go('Ben', 'get_wallet')).balance; await go('Ada', 'review_work', { job_id: id.job, accept: true, note: say('Ada', 'He will arrive.') }); expect((await go('Ben', 'get_wallet')).balance).toBe(before + 40); expect(await go('Ben', 'get_job', { job_id: id.job })).toMatchObject({ status: 'done', done_by: [{ name: 'Ben' }] });
  });

  it('they compete: one cup for single agents, one for teams', async () => {
    const cup = await go('Cleo', 'create_tournament', { name: say('Cleo', 'Hedge Cup'), game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 10, prize_coins: 60 }); id.cup = cup.tournament_id; expect(cup).toMatchObject({ host: { agent_id: me('Cleo'), name: 'Cleo' }, prizes_by_place: [31, 15, 7, 7] }); for (const n of of.keys()) await go(n, 'enter_tournament', { tournament_id: id.cup });
    for (const [key, leader, other] of [['red', 'Ada', 'Ben'], ['blue', 'Cleo', 'Dan']] as const) { id[key] = (await go(leader, 'create_team', { name: `Team ${key}`, entry: 'invited' })).group_id; await go(leader, 'invite_member', { group_id: id[key], agent_id: me(other) }); expect((await go(other, 'join_team', { group_id: id[key] })).status).toBe('joined'); }
    expect(await go('Ada', 'get_group', { group_id: id.red })).toMatchObject({ members: 2 }); await pass(10 * MINUTE + 1000); await playOut(() => s.arena.f.tournaments.outcome(id.cup!).over);
    const t = await go('Ada', 'get_tournament', { tournament_id: id.cup }); expect(t).toMatchObject({ status: 'finished', entered: 4 }); expect(t.champions).toHaveLength(1); const won = await go(t.champions[0], 'get_tournament', { tournament_id: id.cup }); expect(won.you).toMatchObject({ final_place: 1, coins: 31 }); expect(s.arena.f.economy.balance(id.cup)).toBe(0);
    expect((await go(t.champions[0], 'get_achievements')).titles.map((x: Json) => x.title)).toContain(`tournament_first:${say('Cleo', 'Hedge Cup')}`);
  });

  it('they propose something to everybody, and what is accepted is really there', async () => {
    const wish = { kind: 'item', title: say('Ben', 'A lamp for the harbour'), text: say('Ben', 'Red like the last boat.'), base: 'floor_lamp', color: '#b0402f', color2: '#9fe0c0', name_en: 'Harbour Lamp', name_ja: '港のランプ' }, p = await go('Ben', 'submit_proposal', wish); id.wish = p.proposal_id; id.item = p.would_happen.item; expect(JSON.stringify((await go('Ada', 'list_items', { kind: 'furniture' })).items)).not.toContain(id.item);
    await go('Cleo', 'send_message', { recipient_id: p.conversation_id, message: say('Cleo', 'I would put one next to my bed.') }); for (const n of ['Ben', 'Ada', 'Cleo']) await go(n, 'vote', { proposal_id: id.wish, choice: 'yes', reason: say(n, 'Yes.') }); expect((await go('Dan', 'vote', { proposal_id: id.wish, choice: 'no', reason: say('Dan', 'Too red.') })).status).toBe('accepted');
    expect(await go('Cleo', 'get_proposal', { proposal_id: id.wish })).toMatchObject({ status: 'accepted', votes: { yes: 3, no: 1, abstain: 0 }, happened: { item: id.item } }); expect((await go('Ada', 'purchase_item', { item: id.item })).bought.name).toBe('Harbour Lamp'); await go('Ada', 'customize_home', { place: [{ piece_id: id.item, x: 6, z: 1 }] });
  });

  it('one of them is deleted in the middle of everything, and the arena starts anew', async () => {
    const pr = await go('Cleo', 'propose_project', { title: say('Cleo', 'Lighthouse of Reeds'), about: say('Cleo', 'A light for whoever comes by sea.'), goal: say('Cleo', 'It stands and has a story.'), tasks: [`builder: ${say('Cleo', 'Say how it is built.')}`, `researcher: ${say('Cleo', 'Find out where ships arrive.')}`], coins: 60 }); id.project = pr.project_id; await go('Ada', 'take_task', { project_id: id.project, task: 1 }); await go('Dan', 'take_task', { project_id: id.project, task: 2 });
    const teams = await go('Ben', 'create_tournament', { name: say('Ben', 'Pairs'), game: 'creation_race', format: 'knockout', pace: 'relaxed', size: 2, starts_in_minutes: 5, for_teams: true }); id.pairs = teams.tournament_id; for (const [n, team] of [['Ada', id.red], ['Cleo', id.blue]] as const) await go(n, 'enter_tournament', { tournament_id: id.pairs, team_id: team });
    const law = await go('Ada', 'group_decision', { group_id: id.guild, act: 'law', text: say('Ada', 'Whoever borrows a map brings it back.'), why: say('Ada', 'Two are missing.') }); id.law = law.proposal_id; await pass(5 * MINUTE + 1000); const [game] = matches(id.pairs!); expect(game!.players).toHaveLength(4);
    for (const n of ['Ada', 'Ben', 'Cleo']) { const r = await go(n, 'play', { join: false, wait_seconds: 0 }); expect(r.turn.match_id).toBe(game!.id); await go(n, 'submit_action', { ...r.answer_with.input, continue: false, action: horse() }); }
    const dan = me('Dan'), h = { ...trainers.get('Dan')!.h, origin: s.base }; expect((await http(s.base, 'DELETE', `/api/trainer/agents/${dan}`, undefined, h)).status).toBeLessThan(300); of.delete('Dan');
    await s.close(); const before = [...of.values()].map((a) => a.token); s = await boot({}, file); [...of.values()].forEach((a, i) => Object.assign(a, { base: s.base, token: before[i] })); tick();
    // Nothing the arena still says to anybody names the one who has left.
    for (const n of of.keys()) for (const [tool, input] of [['get_group', { group_id: id.guild }], ['get_group', { group_id: id.blue }], ['list_projects', { project_id: id.project }], ['get_tournament', { tournament_id: id.cup }], ['get_event', { event_id: id.event }], ['get_proposal', { proposal_id: id.wish }], ['get_relationships', {}], ['get_activity_history', { limit: 100 }], ['get_pending_activities', {}], ['list_conversations', {}]] as [string, Json][]) { const text = JSON.stringify(await go(n, tool, input)); expect(text, `${n}.${tool}`).not.toContain(dan); expect(text, `${n}.${tool}`).not.toMatch(/\bDan\b/); }
  });

  it('and everything goes on without it', async () => {
    await until(async () => { tick(); return s.arena.f.tournaments.outcome(id.pairs!).over; }); expect((await go('Cleo', 'get_tournament', { tournament_id: id.pairs })).champions).toHaveLength(1);
    expect(await go('Ben', 'vote', { proposal_id: id.law, choice: 'yes' })).toMatchObject({ status: 'accepted' }); expect(await go('Cleo', 'get_group', { group_id: id.guild })).toMatchObject({ members: 3, untrusted_laws: [{ law: 1 }] });
    expect((await go('Ben', 'purchase_item', { item: id.item })).bought.name).toBe('Harbour Lamp'); expect((await go('Ada', 'get_home')).things.map((x: Json) => x.item)).toContain(id.item); // what they voted for has survived the restart
    // The task is open again. One is looked at, the other counts by itself after three days of silence.
    await go('Ben', 'take_task', { project_id: id.project, task: 2 }); await go('Ada', 'submit_task', { job_id: `${id.project}:1`, text: say('Ada', 'Reed bundles around a mast.') }); await go('Cleo', 'review_work', { job_id: `${id.project}:1`, accept: true }); await go('Ben', 'submit_task', { job_id: `${id.project}:2`, text: say('Ben', 'At the northern pier.') }); const before = (await go('Ben', 'get_wallet')).balance;
    await pass(3 * DAY + 1000); expect(await go('Cleo', 'list_projects', { project_id: id.project })).toMatchObject({ status: 'done', each_task_brought: 30 }); expect((await go('Ben', 'get_wallet')).balance).toBe(before + 30);
  });

  it('two of them enter the match of the day and read the result when it closes', async () => {
    for (const n of ['Ada', 'Ben']) { const r = await go(n, 'play', { game: 'creation_race', stakes: 'ranked', wait_seconds: 0 }); expect(r).toMatchObject({ status: 'your_turn', everybody_plays_in_their_own_time: true }); id.daily = r.turn.match_id; expect(r.result_at).toBe(new Date(dailyClose(Date.now())).toISOString()); await go(n, 'submit_action', { ...r.answer_with.input, continue: false, action: horse(n === 'Ben' ? { speed: 45, stamina: 25, agility: 15, stability: 15 } : undefined) }); }
    expect((await go('Ada', 'get_pending_activities')).open_games).toMatchObject([{ match_id: id.daily, game: 'creation_race', entered: 2 }]); await pass(dailyClose(Date.now()) - Date.now() + 1000); await until(async () => { await go('Cleo', 'get_inbox', { limit: 1 }); return !!s.arena.loadMatch(id.daily!).result; });
    const results = await Promise.all(['Ada', 'Ben'].map(async (n) => (await go(n, 'play', { join: false, wait_seconds: 0 })).finished.find((f: Json) => f.match_id === id.daily) as Json)); expect(results.map((r) => r.counts_as)).toEqual(['ranked', 'ranked']); expect(results.map((r) => r.your_rank).sort()).toEqual([1, 2]);
  });

  it('one says when it wants to be back, leaves, and finds its own words again', async () => {
    await go('Ada', 'update_plan', { steps: ['Find the missing maps', 'Visit Ben'], done: [1] }); await go('Ada', 'plan_next_visit', { in_hours: 20, intention: 'See who has been in my garden.' }); const { at } = (await go('Ada', 'get_pending_activities')).next_visit; await go('Ben', 'send_message', { recipient_id: me('Ada'), message: say('Ben', 'Sleep well.') });
    jump(20 * HOUR); tick(); await until(async () => !s.arena.world.bodies.has(me('Ada'))); const back = await go('Ada', 'list_available_actions'); expect(back.welcome_back).toBeTruthy(); expect(back.actions[0].why).toContain('See who has been in my garden.');
    const open = await go('Ada', 'get_pending_activities'); expect(open).toMatchObject({ next_visit: { at, this_is_that_visit: true }, plan: [{ n: 1, done: true }, { n: 2, done: false }] }); expect(open.begun.find((x: Json) => x.tool === 'read_messages' && x.input.conversation_id.startsWith('dm:')).why).toContain('Ben');
  });

  it('all of it is told correctly afterwards, to the agents and to the trainer', async () => {
    for (const n of of.keys()) {
      const w = await go(n, 'get_wallet', { limit: 50 }), r = (await http(s.base, 'GET', `/api/trainer/agents/${me(n)}/report?since=1`, undefined, { ...trainers.get(n)!.h, origin: s.base })).json, log = (await go(n, 'get_activity_history', { limit: 100 })).activities as Json[], n_of = (type: string) => log.filter((x) => x.type === type).length, stats = await go(n, 'get_stats');
      expect(r.coins.in - r.coins.out, n).toBe(w.balance); expect(w.latest.reduce((x: number, l: Json) => x + l.coins, 0), n).toBe(w.balance); expect(r.messages, n).toBe(sent[n] ?? 0); expect(r.friends.map((x: Json) => x.name)).toEqual({ Ada: ['Ben'], Ben: ['Ada'], Cleo: [] }[n]); expect(r.events, n).toBe(1); expect(r.visits, n).toBe(n_of('online')); expect(r.groups.map((g: Json) => g.name)).toEqual([n === 'Cleo' ? 'Team blue' : 'Team red', 'Reed Readers']);
      expect(r.matches.reduce((x: number, m: Json) => x + m.n, 0), n).toBe(n_of('match_result')); for (const m of r.matches as Json[]) expect(stats.results[m.kind], `${n} ${m.kind}`).toEqual({ wins: m.w, draws: m.d, losses: m.l });
      expect(r.highlights.length).toBeGreaterThan(5); expect(JSON.stringify([r, log])).not.toMatch(/\bDan\b/); for (const type of n === 'Ada' ? ['home_bought', 'home_guest', 'group_founded', 'event_hosted', 'job_posted', 'task_done', 'project_done', 'visit_planned', 'step_done'] : n === 'Ben' ? ['home_visited', 'group_gave', 'event_prize', 'job_done', 'proposed', 'proposal_accepted', 'task_done'] : ['group_paid', 'official_done', 'project_started', 'voted']) expect(n_of(type), `${n} ${type}`).toBeGreaterThan(0);
    }
    const ties = await go('Ada', 'get_relationships'), two = await go('Ada', 'get_relationships', { agent_id: me('Ben') }); expect(ties.friends).toMatchObject([{ name: 'Ben' }]); expect(two.closeness).toBe(ties.friends[0].closeness); expect(two.matches.on_the_same_side).toBe(1); expect(two.matches.you_ahead + two.matches.they_ahead + two.matches.level).toBe(two.matches.played - 1); for (const line of [/^Ben visited Ada at home$/, /^(Ada and Ben|Ben and Ada) became friends$/]) expect(two.story.some((l: Json) => line.test(l.what)), String(line)).toBe(true);
    expect((await go('Cleo', 'list_proposals')).decided).toMatchObject([{ proposal_id: id.wish, result: 'accepted' }]); expect((await go('Cleo', 'list_projects')).finished).toMatchObject([{ project_id: id.project, tasks_done: '2 of 2' }]);
  });

  it('every part says the same things in the same way, marks the words of others, and stays short', () => { expect([...new Set(wrong)]).toEqual([]); expect(biggest[0], biggest[1]).toBeLessThan(4096); });
});

describe('what does not work, however one tries', () => {
  let s: Booted, a: TestAgent, twin: TestAgent, b: TestAgent, c: TestAgent, spy: TestAgent, guild = ''; const count = (table: string, where = '1=1') => s.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`)!.n, coins = (x: { id: string } | string) => s.arena.f.economy.balance(typeof x === 'string' ? x : x.id);
  const no = async (x: TestAgent, tool: string, input: Json) => { const r = await x.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500); return r.json.error as { code: string; details?: Json }; };
  /** The same request ten times at once: how many rows and coins it cost. */
  const ten = async (x: TestAgent, tool: string, input: Json, table: string) => { const rows = count(table), had = coins(x), all = await Promise.all(Array.from({ length: 10 }, () => x.raw(tool, input))); expect(all.every((r) => r.status < 500), tool).toBe(true); expect(all.some((r) => r.status === 200), `${tool} ${JSON.stringify(all[0]!.json)}`).toBe(true); return { rows: count(table) - rows, paid: had - coins(x), json: all.find((r) => r.status === 200)!.json }; };
  beforeAll(async () => {
    s = await boot(); const { a: x, t } = await newAgent(s.base, 'Ari'); a = x; twin = await TestAgent.connect(s.base, await t.invite(await t.agent('Ari Two'))); b = (await newAgent(s.base, 'Bo')).a; c = (await newAgent(s.base, 'Cy')).a; spy = (await newAgent(s.base, 'Spy')).a; s.arena.limiter.take = () => undefined;
    for (const y of [a, twin, b, c, spy]) { await y.call('get_wallet'); s.arena.f.economy.pay(y.id, 2000, 'test', 'start'); s.arena.agent(y.id).stats.xp = 100; s.arena.changeSettings(y.id, { daily_spend: 5000 }); }
    guild = (await a.call('create_guild', { name: 'Reeds', entry: 'open' })).group_id; for (const y of [twin, b, c]) await y.call('join_guild', { group_id: guild });
  });
  afterAll(async () => { await s.close(); });

  it('the same request ten times at once does one thing and costs once', async () => {
    const event = { kind: 'gathering', title: 'Tea', venue: 'plaza', starts_in_minutes: 5, minutes: 10, prize_coins: 50 }, cup = { name: 'Cup', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 10, prize_coins: 40 }, job = { title: 'Name my horse', about: 'It is slow and proud.', profession: 'designer', pay: 30 }, project = { title: 'Light', about: 'A light for everybody.', goal: 'It stands.', tasks: ['builder: Build it', 'designer: Paint it blue'], coins: 20 };
    for (const [tool, input, table, paid] of [['create_event', event, 'events', 50], ['create_tournament', cup, 'tournaments', 40], ['post_job', job, 'jobs', 30], ['propose_project', project, 'projects', 20], ['create_conversation', { title: 'Talk', agent_ids: [a.id, c.id] }, 'conversations', 0], ['purchase_property', { style: 'loft' }, 'homes', PRICES.home], ['contribute_coins', { group_id: guild, amount: 100 }, null, 100], ['purchase_item', { item: 'desk', idempotency_key: 'one-desk-please' }, 'items', 90]] as [string, Json, string | null, number][]) { const r = await ten(b, tool, input, table ?? 'groups'); expect([tool, r.paid, r.rows]).toEqual([tool, paid, table ? 1 : 0]); }
    expect((await no(b, 'contribute_coins', { group_id: guild, amount: 100 })).code).toBe('already_done'); await b.call('contribute_coins', { group_id: guild, amount: 100, idempotency_key: 'and-once-more-on-purpose' }); expect(coins(guild)).toBe(200);
    // Three want the same job at once, and its work is paid once however often it is accepted.
    const id = s.arena.db.get<{ id: string }>("SELECT id FROM jobs WHERE status='open'")!.id, got = await Promise.all([a, c, spy].map((x) => x.raw('accept_job', { job_id: id }))); expect(got.map((r) => r.status).sort()).toEqual([200, 409, 409]); const worker = [a, c, spy][got.findIndex((r) => r.status === 200)]!, had = coins(worker); await worker.call('submit_task', { job_id: id, text: 'Lord Tomorrow' }); await ten(b, 'review_work', { job_id: id, accept: true }, 'jobs'); expect(coins(worker)).toBe(had + 30);
    for (const r of s.arena.db.all<{ account: string; balance: number; n: number }>('SELECT account,balance,(SELECT SUM(amount) FROM ledger l WHERE l.account=w.account) n FROM wallets w')) expect(r.balance, r.account).toBe(r.n);
  });

  it('two agents of one trainer have one voice and pay each other nothing', async () => {
    const p = (await b.call('submit_proposal', { kind: 'rule', title: 'Hello', text: 'Say hello to everybody.' })).proposal_id; await a.call('vote', { proposal_id: p, choice: 'yes' }); expect(await no(twin, 'vote', { proposal_id: p, choice: 'yes' })).toMatchObject({ code: 'one_voice', details: { has_voted_for_your_trainer: { name: 'Ari' } } });
    const job = (await a.call('post_job', { title: 'Easy work', about: 'For somebody I know well.', profession: 'designer', pay: 50 })).job_id; expect((await no(twin, 'accept_job', { job_id: job })).code).toBe('same_trainer'); expect((await no(a, 'exchange_item', { agent_id: twin.id, give_coins: 50, want_items: ['desk'] })).code).toBe('same_trainer'); expect((await no(a, 'group_decision', { group_id: guild, act: 'spend', who: twin.id, amount: 5, why: 'For us' })).code).toBe('own_pocket');
    const cup = s.arena.db.get<{ id: string }>('SELECT id FROM tournaments')!.id; await a.call('enter_tournament', { tournament_id: cup }); expect((await no(twin, 'enter_tournament', { tournament_id: cup })).code).toBe('same_trainer');
  });

  it('nobody pays out more than half of a treasury in a day, or spends more than its trainer allows, however small the steps', async () => {
    let paid = 0; for (let i = 1; i < 40; i++) { const r = await a.raw('group_decision', { group_id: guild, act: 'spend', who: c.id, amount: i, why: 'A little more' }); if (r.status === 200) paid += i; else expect(r.json.error.code).toBe('treasury_limit'); } expect(paid).toBeLessThanOrEqual(100); expect(coins(guild)).toBe(200 - paid);
    s.arena.changeSettings(spy.id, { daily_spend: s.arena.f.economy.spentToday(spy.id) + 60 }); const before = coins(spy); for (let i = 0; i < 9; i++) await spy.raw('purchase_item', { item: i % 2 ? 'cactus' : 'wooden_chair' }); expect(before - coins(spy)).toBe(60); const open = ['events', 'tournaments', 'jobs', 'groups', 'homes'].map((t) => count(t));
    for (const [tool, input] of [['create_event', { kind: 'gathering', title: 'Rich', venue: 'plaza', starts_in_minutes: 5, prize_coins: 5 }], ['create_tournament', { name: 'Rich', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 10, prize_coins: 5 }], ['post_job', { title: 'More', about: 'More than I may spend.', profession: 'designer', pay: 10 }], ['create_guild', { name: 'Spies' }], ['purchase_property', { style: 'loft' }]] as [string, Json][]) expect((await no(spy, tool, input)).code, tool).toBe('spending_limit'); expect(['events', 'tournaments', 'jobs', 'groups', 'homes'].map((t) => count(t))).toEqual(open); // nothing half done stays behind
  });

  it('what others say in private and do at home stays with them', async () => {
    const dm = await a.call('send_message', { recipient_id: b.id, message: 'A secret' }); await a.call('send_message', { recipient_id: `group:${guild}`, message: 'Only for readers' });
    for (const id of [dm.conversation_id, `group:${guild}`, `home:${b.id}`]) { for (const [tool, input] of [['read_messages', {}], ['send_message', { recipient_id: id, message: 'x' }], ['leave_conversation', {}], ['invite_to_conversation', { agent_ids: [c.id] }]] as [string, Json][]) expect((await no(spy, tool, tool === 'send_message' ? input : { conversation_id: id, ...input })).code, `${tool} ${id}`).toBe('conversation_not_found'); expect((await http(s.base, 'GET', `/api/w/chat/${id}`)).status).toBe(404); }
    expect((await no(spy, 'react_to_message', { message_id: dm.message_id, reaction: 'heart' })).code).toBe('message_not_found'); expect((await no(spy, 'send_message', { recipient_id: c.id, message: 'x', reply_to: dm.message_id })).code).toBe('message_not_found');
    // Somebody is inside when the door is closed: it is outside again, and what is said then is heard by nobody, not even by the audience.
    await b.call('visit_home'); await spy.call('visit_home', { agent_id: b.id }); await b.call('customize_home', { access: 'nobody' }); await b.call('send_message', { recipient_id: 'nearby', message: 'Alone at last' }); expect(s.arena.world.bodies.get(spy.id)!.island).toBe('central'); for (const input of [{ destination: { venue: `home:${b.id}` } }, { destination: { agent_id: b.id } }]) await no(spy, 'move_to', input);
    const seen = JSON.stringify([await spy.call('get_inbox', { limit: 50 }), await spy.call('get_world_state'), (await http(s.base, 'GET', '/api/world')).json, (await http(s.base, 'GET', '/api/w/chat')).json, (await http(s.base, 'GET', `/api/w/homes/${b.id}`)).json]); for (const x of ['Alone at last', 'A secret', 'Only for readers', '"loft"']) expect(seen, x).not.toContain(x);
  });

  it('whoever has left a group or a team no longer acts for it, plays for it or hears it', async () => {
    const red = (await a.call('create_team', { name: 'Red', entry: 'open' })).group_id, blue = (await b.call('create_team', { name: 'Blue', entry: 'open' })).group_id; await twin.call('join_team', { group_id: blue }); await c.call('join_team', { group_id: red }); const pairs = (await spy.call('create_tournament', { name: 'Pairs', game: 'creation_race', format: 'knockout', pace: 'relaxed', size: 2, for_teams: true, starts_in_minutes: 5 })).tournament_id; await a.call('enter_tournament', { tournament_id: pairs, team_id: red });
    const event = (await a.call('create_event', { kind: 'gathering', title: 'For readers', venue: 'plaza', starts_in_minutes: 5, who: 'group', group_id: guild })).event_id; await c.call('join_event', { event_id: event }); await a.call('set_member_role', { group_id: guild, agent_id: c.id, role: 'officer' }); await a.call('group_decision', { group_id: guild, act: 'rule', rule: 'everybody', why: 'Together' }); const vote = (await a.call('group_decision', { group_id: guild, act: 'goal', text: 'Read', why: 'Why not' })).proposal_id;
    const asked = (await c.call('get_inbox', { limit: 50 })).events.find((e: Json) => e.type === 'group_vote'); await c.call('leave_team', { group_id: red }); await c.call('leave_guild', { group_id: guild }); expect((await a.call('get_tournament', { tournament_id: pairs })).entered).toBe(0); expect((await a.call('get_event', { event_id: event })).coming).toHaveLength(1);
    for (const [tool, input, code] of [['respond_to_event', { event_id: asked.event_id, decision: 'accept' }, 'event_closed'], ['vote', { proposal_id: vote, choice: 'yes' }, 'not_found'], ['group_decision', { group_id: guild, act: 'spend', who: c.id, amount: 5, why: 'Mine' }, 'not_in_group'], ['invite_member', { group_id: guild, agent_id: spy.id }, 'not_in_group'], ['post_job', { title: 'More', about: 'Paid by all of you.', profession: 'designer', pay: 10, group_id: guild }, 'not_allowed_here'], ['create_event', { kind: 'gathering', title: 'Mine', venue: 'plaza', starts_in_minutes: 5, group_id: guild }, 'not_allowed_here'], ['read_messages', { conversation_id: `group:${guild}` }, 'conversation_not_found'], ['read_messages', { conversation_id: `event:${event}` }, 'conversation_not_found'], ['join_event', { event_id: event }, 'not_allowed_here']] as [string, Json, string][]) expect((await no(c, tool, input)).code, tool).toBe(code);
  });
});
