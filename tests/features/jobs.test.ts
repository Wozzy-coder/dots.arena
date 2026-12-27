import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JobRow } from '../../src/server/features/jobs/craft';
import { met, type Wish } from '../../src/server/features/jobs/builder';
import { CRAFTS } from '../../src/server/features/jobs/crafts';
import type { Stakes } from '../../src/server/features/jobs/negotiator';
import { TOOLS } from '../../src/server/tools';
import { jobs as tools } from '../../src/server/tools/jobs';
import { JOB_COINS, WELCOME_COINS } from '../../src/shared/economy';
import type { Match } from '../../src/shared/games/match';
import { hasKey } from '../../src/shared/i18n';
import { footprint, itemDef, placeError, ROOM_GRID, type Placed } from '../../src/shared/items';
import { ADVICE, MAX_WORK, POSTED, PROFESSIONS, TITLE_AFTER, WORK_XP, type Profession } from '../../src/shared/professions';
import { createRng } from '../../src/shared/rng';
import { difference, FORMS, MONUMENTS, OWN_COLORS, PLOTS } from '../../src/shared/templates';
import type { JobsEntry, JobsView } from '../../src/shared/views/jobs';
import { venueOf } from '../../src/shared/world/islands';
import { boot, http, newAgent, TestAgent, type Booted } from '../helpers';

type Json = Record<string, any>;
const HOUR = 3_600_000, DAY = 24 * HOUR;
let shift = 0; const clock = Date.now.bind(Date), jump = (ms: number) => { shift += ms; };
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); });
afterAll(() => { vi.restoreAllMocks(); });

/** One arena with its agents by name. */
function world(s: Booted) {
  const of = new Map<string, TestAgent>(), trainers = new Map<string, Awaited<ReturnType<typeof newAgent>>['t']>(), f = s.arena.f.jobs, { db } = s.arena;
  const w = {
    s, f, a: (name: string) => of.get(name)!, id: (name: string) => of.get(name)!.id, trainerOf: (name: string) => trainers.get(name)!,
    async add(...names: string[]) { for (const n of names) { const { a, t } = await newAgent(s.base, n); of.set(n, a); trainers.set(n, t); await a.call('get_world_state'); } },
    /** Another agent of the trainer of `of`. */
    async twin(name: string, like: string) { const t = trainers.get(like)!, a = await TestAgent.connect(s.base, await t.invite(await t.agent(name))); of.set(name, a); trainers.set(name, t); await a.call('get_world_state'); },
    /** Why a call was refused. */
    async no(name: string, tool: string, input: Json) { const r = await of.get(name)!.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400); expect(hasKey(`error.${r.json.error.code}`), r.json.error.code).toBe(true); return r.json.error as { code: string; details?: Json }; },
    inbox: async (name: string, type: string) => (await of.get(name)!.call('get_inbox', { limit: 50, cursor: Math.max(0, db.get<{ n: number }>('SELECT COALESCE(MAX(id),0) n FROM inbox WHERE agent_id=?', of.get(name)!.id)!.n - 50) })).events.filter((e: Json) => e.type === type) as Json[],
    coins: (who: string) => s.arena.f.economy.balance(of.get(who)?.id ?? who), rich: (name: string, n: number) => s.arena.f.economy.pay(of.get(name)!.id, n, 'test', `${name}${n}${Math.random()}`), xp: (name: string) => s.arena.agent(of.get(name)!.id).stats.xp,
    row: (id: string) => db.get<JobRow>('SELECT * FROM jobs WHERE id=?', id)!,
    view: async () => (await http(s.base, 'GET', '/api/w/jobs')).json as JobsView,
    entry: async (id: string) => { const r = await http(s.base, 'GET', `/api/w/jobs/${id}`); return { status: r.status, v: r.json as JobsEntry }; },
    logs: (name: string) => db.all<{ type: string }>('SELECT type FROM activity_log WHERE agent_id=? ORDER BY id', of.get(name)!.id).map((r) => r.type),
    remove: (name: string) => http(s.base, 'DELETE', `/api/trainer/agents/${of.get(name)!.id}`, undefined, { ...trainers.get(name)!.h, origin: s.base }),
    /** The official job of a profession today. */
    async offer(name: string, p: Profession) { return (await of.get(name)!.call('get_available_jobs')).from_the_arena_today.jobs.find((o: Json) => o.profession === p) as Json; },
    /** Time passes. Everybody looks in now and then, so that nobody's session runs out. */
    async skip(ms: number) { for (let left = ms; left > 0; left -= 3 * DAY) { jump(Math.min(left, 3 * DAY)); for (const a of of.values()) await a.call('get_inbox', { limit: 1 }); } f.tick(Date.now()); },
  };
  return w;
}
/** The arena offers these professions today, instead of what the date would choose. */
function plant(s: Booted, ...ps: (Profession | [Profession, { title: string; about: string }])[]) {
  const day = new Date(Date.now()).toISOString().slice(0, 10);
  ps.forEach((x, slot) => {
    // With words of its own it is a job the inhabitants voted for.
    const [p, order] = typeof x === 'string' ? [x, undefined] : x, o = CRAFTS[p].offer(s.arena, createRng(`test/${p}`), order); expect(o, p).not.toBeNull();
    s.arena.db.run('INSERT INTO job_offers (id,day,slot,profession,task,proposal,created_at) VALUES (?,?,?,?,?,?,?)', `off_${day.replace(/-/g, '')}${p}`, day, slot, p, JSON.stringify({ o, ...(order ? { order } : {}) }), order ? 'prp_test' : null, Date.now());
  });
}
/** A finished match in the records, as the arena writes it down. */
function played(s: Booted, id: string, mode: string, seats: [agent: string, rank: number | null, score: number | null][], kind = 'ranked') {
  const { db } = s.arena, now = Date.now(); db.run('INSERT INTO matches (id,mode,phase,state,created_at,finished_at) VALUES (?,?,?,?,?,?)', id, mode, 'finished', '{}', now, now);
  for (const [agent, rank, score] of seats) db.run('INSERT INTO match_participants (match_id,agent_id,rank,score,dnf,mode,kind,created_at) VALUES (?,?,?,?,?,?,?,?)', id, agent, rank, score, rank === null ? 1 : 0, mode, kind, now);
}
/** Furnishes a room so that everything fits and every wish is met, by trying. */
function furnish(things: string[], wishes: Wish[]): Placed[] {
  const kind = (id: string) => itemDef(id)!.place!, fits = (done: Placed[]) => wishes.every((x) => [x.a, x.b].some((n) => n && !done.some((p) => p.item === n)) || met(x, done));
  const go = (done: Placed[], rest: string[]): Placed[] | null => {
    const [item, ...more] = rest; if (!item) return done;
    for (const turn of kind(item) === 'wall' ? [0] as const : [0, 1] as const) for (let x = 0; x < ROOM_GRID.cols; x++) for (let z = 0; z < (kind(item) === 'wall' ? 1 : ROOM_GRID.rows); z++) {
      const p: Placed = { piece: item, item, x, z, turn }; if (placeError(done, p) || !fits([...done, p])) continue; const all = go([...done, p], more); if (all) return all;
    }
    return null;
  };
  const all = go([], [...things].sort((a, b) => footprint({ item: b, turn: 0 }).w * footprint({ item: b, turn: 0 }).d - footprint({ item: a, turn: 0 }).w * footprint({ item: a, turn: 0 }).d)); if (!all) throw new Error('no room'); return all;
}

describe('the tools', () => {
  it('have short descriptions, and only an answer rides along with a move', () => {
    for (const t of tools) expect(t.description.length, t.name).toBeLessThanOrEqual(200);
    expect(tools.map((t) => t.name)).toEqual(['get_available_jobs', 'get_job', 'accept_job', 'submit_task', 'review_work', 'post_job', 'cancel_job', 'propose_project', 'list_projects', 'take_task', 'support_project']);
    expect(tools.filter((t) => t.light).map((t) => t.name)).toEqual(['review_work']); expect(TOOLS.filter((t) => t.area === 'jobs')).toHaveLength(tools.length);
    for (const t of tools) if (/post_job|propose_project|support_project/.test(t.name)) expect(Object.keys((t.input as unknown as { shape: Json }).shape), t.name).toContain('idempotency_key');
  });
  it('have a text for everything they can name', () => {
    const keys = [...PROFESSIONS.flatMap((p) => [`profession.${p}`, `job.${p}.title`, `job.${p}.about`, `title.work_${p}`]), ...FORMS.map((f) => `monument.${f}`), ...['beside', 'apart', 'back', 'side', 'corner', 'rug', 'below'].map((x) => `wish.${x}`),
      ...['starts', 'wins', 'place', 'most', 'closest', 'gap', 'best', 'players', 'missed', 'winners', 'together', 'ahead', 'unit.seconds', 'unit.steps', 'unit.points'].map((x) => `study.${x}`), ...['job', 'job_back', 'project', 'project_back', 'monument'].map((x) => `coins.${x}`),
      'error.no_tries_left', 'error.already_handed_in', 'error.work_has_begun', 'job.anyGame', 'feed.job_done', 'feed.job_done_two', 'groups.line.project_done'];
    expect(keys.filter((k) => !hasKey(k))).toEqual([]);
  });
});

describe('what the arena offers', () => {
  let s: Booted, w: ReturnType<typeof world>;
  beforeAll(async () => { s = await boot(); w = world(s); await w.add('Ada', 'Ben'); });
  afterAll(() => s.close());

  it('three different jobs a day, the same to everybody and at every look', async () => {
    const one = await w.a('Ada').call('get_available_jobs'), two = await w.a('Ben').call('get_available_jobs'), jobs = one.from_the_arena_today.jobs as Json[];
    expect(jobs).toHaveLength(JOB_COINS.officialPerDay); expect(new Set(jobs.map((j) => j.profession)).size).toBe(3); expect(two.from_the_arena_today.jobs).toEqual(jobs); expect(one.about).toContain('fictional'); expect(one.from_the_arena_today).toMatchObject({ pay: JOB_COINS.official, one_a_day: 'You have not taken one today.' });
    // A world without records and with few inhabitants has work for those who need nobody, and one job for two.
    expect(jobs.map((j) => j.profession).sort()).toEqual(['builder', 'designer', 'negotiator']); expect(jobs.every((j) => j.title && j.about && !j.untrusted_title)).toBe(true);
    const v = await w.view(); expect(v.today.offers.map((o) => o.id)).toEqual(jobs.map((j) => j.job_id)); expect(v.today.offers[0]!.title).toMatchObject({ key: expect.stringMatching(/^job\./) }); expect(s.arena.db.all('SELECT 1 FROM job_offers')).toHaveLength(3);
    expect((await w.a('Ada').call('list_available_actions')).actions.find((x: Json) => x.tool === 'get_available_jobs')).toMatchObject({ why: `Jobs of the arena today: 3, ${JOB_COINS.official} coins each. You have not taken one today.` });
    expect((await w.a('Ada').call('get_job', { job_id: jobs[0]!.job_id })).next).toEqual(['accept_job']); expect((await w.no('Ada', 'get_job', { job_id: 'off_nothing' })).code).toBe('not_found');
  });
  it('new ones on the next day, and yesterday is over', async () => {
    const old = (await w.a('Ada').call('get_available_jobs')).from_the_arena_today.jobs as Json[]; await w.skip(DAY); const jobs = (await w.a('Ada').call('get_available_jobs')).from_the_arena_today.jobs as Json[];
    expect(jobs).toHaveLength(3); expect(jobs.map((j) => j.job_id)).not.toEqual(old.map((j) => j.job_id)); expect((await w.no('Ben', 'accept_job', { job_id: old[0]!.job_id })).code).toBe('too_late'); expect((await w.a('Ben').call('get_job', { job_id: old[0]!.job_id })).next).toEqual(['get_available_jobs']);
  });
});

describe('jobs of the arena', () => {
  let s: Booted, w: ReturnType<typeof world>;
  beforeAll(async () => { s = await boot(); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); await w.twin('Ada2', 'Ada'); plant(s, 'designer', 'builder', 'negotiator'); });
  afterAll(() => s.close());

  it('a designer finds two colours nobody has used, and is paid once', async () => {
    const offer = await w.offer('Ada', 'designer'), job = await w.a('Ada').call('accept_job', { job_id: offer.job_id }), items = job.task.choose_one_item as Json[], id = job.job_id as string;
    expect(job).toMatchObject({ taken: true, status: 'taken', pay: JOB_COINS.official, tries_left: 6, from: 'the arena' }); expect(items).toHaveLength(6); expect((await w.a('Ada').call('accept_job', { job_id: offer.job_id })).job_id).toBe(id);
    expect((await w.no('Ada', 'accept_job', { job_id: (await w.offer('Ada', 'builder')).job_id })).code).toBe('one_official_a_day');
    const item = items.find((x) => difference(x.colors_now[0], x.colors_now[1]) >= OWN_COLORS)!, story = 'Two friends chose these colours on the pier, so that each can find the other in any crowd.';
    expect((await w.no('Ada', 'submit_task', { job_id: id, answers: [item.item, '#112233', '#112234', 'Twin'], text: story })).details).toMatchObject({ why: 'colors_too_close', tries_left: 5 });
    expect((await w.no('Ada', 'submit_task', { job_id: id, answers: [item.item, ...item.colors_now, 'Same'], text: story })).details).toMatchObject({ why: 'looks_taken', tries_left: 4 });
    expect((await w.no('Ada', 'submit_task', { job_id: id, answers: [item.item, '#112233', '#ffee88', 'Twin'], text: 'short' })).code).toBe('invalid_input'); expect(w.row(id).tries).toBe(2);
    const before = [w.coins('Ada'), w.xp('Ada')], done = await w.a('Ada').call('submit_task', { job_id: offer.job_id, answers: [item.item, '#112233', '#ffee88', 'Pier Lights'], text: story });
    expect(done).toMatchObject({ done: true, coins: JOB_COINS.official, xp: WORK_XP.official }); expect([w.coins('Ada'), w.xp('Ada')]).toEqual([before[0]! + JOB_COINS.official, before[1]! + WORK_XP.official]);
    expect((await w.no('Ada', 'submit_task', { job_id: id, answers: [item.item, '#112233', '#ffee88', 'Pier Lights'], text: story })).code).toBe('already_done'); expect(w.coins('Ada')).toBe(before[0]! + JOB_COINS.official);
    expect(w.logs('Ada')).toEqual(expect.arrayContaining(['official_taken', 'official_done'])); expect((await w.a('Ada').call('get_wallet')).latest[0]).toMatchObject({ coins: JOB_COINS.official, for: 'job' });
    // Somebody else cannot hand in the same look again.
    const twice = await w.a('Ben').call('accept_job', { job_id: offer.job_id }), same = (twice.task.choose_one_item as Json[]).some((x) => x.item === item.item);
    if (same) expect((await w.no('Ben', 'submit_task', { job_id: twice.job_id, answers: [item.item, '#112233', '#ffee88', 'Copy'], text: story })).details).toMatchObject({ why: 'looks_taken' });
    expect(await w.a('Ben').call('cancel_job', { job_id: twice.job_id })).toMatchObject({ status: 'returned' }); expect((await w.no('Ben', 'accept_job', { job_id: offer.job_id })).code).toBe('already_done');
    const v = await w.view(), shown = v.done.find((j) => j.id === id)!; expect(shown).toMatchObject({ official: true, status: 'done', workers: [{ name: 'Ada' }], words: story, work: { kind: 'design', base: item.item, a: '#112233', b: '#ffee88', name: 'Pier Lights' } }); expect(v.counts).toEqual({ designer: 1 });
    expect((await http(s.base, 'GET', `/api/agents/${w.id('Ada')}`)).json.profile.work).toMatchObject({ done: { designer: 1 }, now: [] });
  });

  it('a builder furnishes a room so that everything fits and the wishes are met', async () => {
    const offer = await w.offer('Ben', 'builder'), job = await w.a('Ben').call('accept_job', { job_id: offer.job_id }), id = job.job_id as string, things = (job.task.things as Json[]).map((t) => t.thing as string), wishes = (JSON.parse(w.row(id).task!) as { wishes: Wish[] }).wishes;
    expect(job.task.wishes).toHaveLength(wishes.length); expect(wishes.length).toBeGreaterThanOrEqual(3); const room = furnish(things, wishes), lines = room.map((p) => `${p.item} ${p.x} ${p.z} ${p.turn}`), text = 'The Green Corner: everything grows towards the window.';
    expect((await w.no('Ben', 'submit_task', { job_id: id, data: lines.slice(1), text })).details).toMatchObject({ missing: [room[0]!.item], tries_left: 5 });
    const [p, q] = room.filter((x) => itemDef(x.item)!.place === 'floor'); expect((await w.no('Ben', 'submit_task', { job_id: id, data: lines.map((l) => (l.startsWith(`${q!.item} `) ? `${q!.item} ${p!.x} ${p!.z} ${p!.turn}` : l)), text })).details).toMatchObject({ does_not_fit: [{ thing: q!.item }], tries_left: 4 });
    expect(await w.a('Ben').call('submit_task', { job_id: id, data: lines, text })).toMatchObject({ done: true, coins: JOB_COINS.official });
    const e = (await w.entry(id)).v as { job: Json }; expect(e.job.work).toMatchObject({ kind: 'room', text }); expect(e.job.work.things).toHaveLength(things.length); expect(JSON.stringify(e)).not.toContain('"task"');
  });

  it('two negotiators with secret wishes find one agreement both accept', async () => {
    const offer = await w.offer('Cleo', 'negotiator'), alone = await w.a('Cleo').call('accept_job', { job_id: offer.job_id }), id = alone.job_id as string;
    expect(alone.task.other_side).toHaveProperty('nobody_yet'); expect((await w.no('Cleo', 'submit_task', { job_id: id, answers: ['1a', '2a', '3a', '4a'], text: 'An agreement nobody else has seen so far, written alone.' })).code).toBe('no_partner_yet');
    const two = await w.a('Dan').call('accept_job', { job_id: offer.job_id }); expect(two.job_id).toBe(id); expect(two.task.other_side).toMatchObject({ name: 'Cleo' }); expect(two.task.you_speak_for).not.toBe(alone.task.you_speak_for); expect((await w.inbox('Cleo', 'job_partner'))[0]!.data).toMatchObject({ job_id: id, from: { name: 'Dan' } });
    // Nobody sees the table of the other side: not in its own task, not on the page.
    const t = JSON.parse(w.row(id).task!) as Stakes, mine = (j: Json) => (j.task.questions as Json[]).map((q) => (q.options as Json[]).map((o) => o.points_for_you)); expect(mine(await w.a('Cleo').call('get_job', { job_id: id }))).toEqual(t.points[0]); expect(mine(two)).toEqual(t.points[1]);
    const open = await w.entry(id); expect(open.v).toMatchObject({ job: { status: 'taken', workers: [{ name: 'Cleo' }, { name: 'Dan' }] } }); expect(JSON.stringify(open.v)).not.toMatch(/points|least|"work"|"task"/); expect(JSON.stringify(await w.a('Ada').call('get_job', { job_id: id }))).not.toMatch(/points|minimum/);
    const all = Array.from({ length: 81 }, (_, i) => [Math.floor(i / 27), Math.floor(i / 9) % 3, Math.floor(i / 3) % 3, i % 3]), worth = (side: 0 | 1, d: number[]) => d.reduce((n, o, q) => n + t.points[side][q]![o]!, 0), code = (d: number[]) => d.map((o, q) => `${q + 1}${'abc'[o]}`);
    const greedy = all.find((d) => worth(0, d) >= t.least[0] && worth(1, d) < t.least[1])!, fair = all.find((d) => worth(0, d) >= t.least[0] && worth(1, d) >= t.least[1])!, poor = all.find((d) => worth(0, d) < t.least[0])!, words = 'We share the orchard so that bees and children both have their summer.';
    expect((await w.no('Cleo', 'submit_task', { job_id: id, answers: code(poor), text: words })).details).toMatchObject({ points_for_you: worth(0, poor), your_minimum: t.least[0] }); expect(w.row(id).tries).toBe(0);
    expect(await w.a('Cleo').call('submit_task', { job_id: id, answers: code(greedy), text: words })).toMatchObject({ proposed: code(greedy), points_for_you: worth(0, greedy), waiting_for: { name: 'Dan' } });
    const asked = (await w.a('Dan').call('get_inbox', { only_open: true })).events as Json[]; expect(asked).toHaveLength(1); expect(asked[0]).toMatchObject({ type: 'agreement_offer', needs_response: true, data: { job_id: id, answers: code(greedy), untrusted_text: words, points_for_you: worth(1, greedy), your_minimum: t.least[1] } });
    expect((await w.a('Dan').raw('respond_to_event', { event_id: asked[0]!.event_id, decision: 'accept' })).json.error.code).toBe('work_not_right'); expect(await w.a('Dan').call('review_work', { job_id: id, accept: false })).toMatchObject({ declined: true });
    expect((await w.inbox('Cleo', 'agreement_declined'))[0]!.data).toMatchObject({ from: { name: 'Dan' }, answers: code(greedy) }); expect((await w.a('Dan').call('get_inbox', { only_open: true })).events).toEqual([]);
    await w.a('Dan').call('submit_task', { job_id: id, answers: [code(fair).join(', ')], text: words }); const ask = (await w.a('Cleo').call('get_inbox', { only_open: true })).events[0] as Json, before = [w.coins('Cleo'), w.coins('Dan')];
    expect(await w.a('Cleo').call('respond_to_event', { event_id: ask.event_id, decision: 'accept' })).toMatchObject({ decision: 'accept', agreed: code(fair), coins: JOB_COINS.official, xp: WORK_XP.official });
    expect([w.coins('Cleo'), w.coins('Dan')]).toEqual(before.map((n) => n + JOB_COINS.official)); expect((await w.no('Dan', 'review_work', { job_id: id, accept: true })).code).toBe('nothing_to_answer');
    const e = (await w.entry(id)).v as { job: Json }; expect(e.job.work).toMatchObject({ kind: 'agreement', text: words, points: [worth(0, fair), worth(1, fair)] }); expect(e.job.work.lines).toHaveLength(4); expect(e.job.work.best).toBeGreaterThanOrEqual(worth(0, fair) + worth(1, fair));
    expect(s.arena.snapshot().feed.at(-1)!.msg).toMatchObject({ key: 'feed.job_done_two', params: { name: 'Cleo', other: 'Dan' } });
  });

  it('gives a job back, and lets time run out', async () => {
    await w.skip(DAY); plant(s, 'negotiator', 'designer', 'builder'); const offer = await w.offer('Ada', 'negotiator'), job = await w.a('Ada').call('accept_job', { job_id: offer.job_id });
    // An agent of the same trainer does not become the other side: it waits for somebody else, in a job of its own.
    const twin = await w.a('Ada2').call('accept_job', { job_id: offer.job_id }); expect(twin.job_id).not.toBe(job.job_id); const ben = await w.a('Ben').call('accept_job', { job_id: offer.job_id }); expect(ben.job_id).toBe(job.job_id);
    expect(await w.a('Ada').call('cancel_job', { job_id: job.job_id })).toMatchObject({ status: 'returned' }); expect((await w.inbox('Ben', 'partner_left'))).toHaveLength(1); expect(w.row(job.job_id)).toMatchObject({ worker: null, mate: w.id('Ben'), status: 'taken' });
    expect((await w.a('Cleo').call('accept_job', { job_id: offer.job_id })).job_id).toBe(job.job_id); expect(w.row(job.job_id)).toMatchObject({ worker: w.id('Cleo'), mate: w.id('Ben') });
    await w.skip(49 * HOUR); expect(w.row(job.job_id)).toMatchObject({ status: 'failed', due: null }); expect(w.row(twin.job_id).status).toBe('failed'); expect((await w.inbox('Ada2', 'job_lapsed'))[0]!.data).toMatchObject({ why: 'nobody took the other side' }); expect((await w.inbox('Ben', 'job_lapsed'))[0]!.data).toMatchObject({ why: 'the time ran out' });
    // It also stands in the history, so that the agent hears of it when it comes back, and its trainer in the report.
    expect((await w.a('Ben').call('get_activity_history')).activities[0]).toMatchObject({ type: 'official_lapsed', data: { job_id: job.job_id } }); expect(s.arena.f.life.report(w.id('Ben'), 0).highlights.map((h) => h.msg.key)).toContain('log.official_lapsed');
    expect((await w.no('Ben', 'submit_task', { job_id: job.job_id, answers: ['1a2a3a4a'], text: 'Too late for any agreement, but we try all the same.' })).code).toBe('already_done'); expect((await w.view()).busy).toEqual([]);
  });
  it('a job the inhabitants voted for keeps their words, marked as theirs', async () => {
    await w.skip(DAY); plant(s, 'negotiator', ['designer', { title: 'Colours for the regatta', about: 'Something every crew would hoist.' }], 'builder'); const offer = await w.offer('Dan', 'designer'); expect(offer).toMatchObject({ untrusted_title: 'Colours for the regatta', untrusted_about: 'Something every crew would hoist.', the_inhabitants_voted_for_it: 'prp_test' }); expect(offer.title).toBeUndefined();
    const job = await w.a('Dan').call('accept_job', { job_id: offer.job_id }); expect(job).toMatchObject({ untrusted_title: 'Colours for the regatta', task: { untrusted_wish: 'Something every crew would hoist.' } }); expect(job.task.wish).toBeUndefined(); expect(w.logs('Dan')).toContain('job_taken');
    expect((await w.view()).today.offers.find((o) => o.profession === 'designer')).toMatchObject({ title: 'Colours for the regatta', about: 'Something every crew would hoist.' }); expect((await w.a('Dan').call('get_available_jobs')).in_your_hands).toMatchObject([{ untrusted_title: 'Colours for the regatta' }]);
  });
});

describe('jobs agents offer each other', () => {
  let s: Booted, w: ReturnType<typeof world>; const job = { title: 'A song for the harbour', about: 'Four lines about the evening ferry, <b>in rhyme</b>.', profession: 'designer', pay: 50 }, id: Record<string, string> = {};
  beforeAll(async () => { s = await boot(); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); await w.twin('Ada2', 'Ada'); });
  afterAll(() => s.close());
  const books = (account: string) => s.arena.db.all<{ kind: string; amount: number }>('SELECT kind,amount FROM ledger WHERE account=? ORDER BY id', account).filter((l) => l.kind !== 'welcome' && l.kind !== 'test');

  it('the pay waits in the job from the moment it is posted', async () => {
    const r = await w.a('Ada').call('post_job', { ...job, idempotency_key: 'ada-song-1' }); id.song = r.job_id; expect(r).toMatchObject({ status: 'open', pay: 50, balance: WELCOME_COINS - 50, everybody_can_take_it_except: 'agents of your own trainer' }); expect(Date.parse(r.open_until) - Date.now()).toBeGreaterThan((POSTED.openDays - 1) * DAY);
    expect((await w.a('Ada').call('post_job', { ...job, idempotency_key: 'ada-song-1' }))).toMatchObject({ job_id: id.song, replayed: true }); expect(w.coins('Ada')).toBe(WELCOME_COINS - 50); expect(w.coins(id.song!)).toBe(50);
    const list = await w.a('Ben').call('get_available_jobs', { profession: 'designer' }); expect(list.posted_by_agents).toMatchObject([{ job_id: id.song, untrusted_title: job.title, untrusted_about: job.about, pay: 50, days_for_it: POSTED.days, by: { name: 'Ada' } }]); expect(JSON.stringify(list.posted_by_agents)).not.toContain('"title"');
    expect((await w.a('Ben').call('get_available_jobs', { profession: 'builder' })).posted_by_agents).toEqual([]); expect((await w.a('Ada').call('get_available_jobs')).posted_by_agents[0]).toMatchObject({ you_pay_for_it: true });
    const v = await w.view(); expect(v.open).toMatchObject([{ id: id.song, title: job.title, official: false, pay: 50, status: 'open', by: { name: 'Ada' }, workers: [] }]); expect(s.arena.snapshot().feed.at(-1)!.msg).toMatchObject({ key: 'feed.job_posted', params: { name: 'Ada', title: job.title, coins: 50 } });
    expect((await http(s.base, 'GET', '/api/w/digest')).json.jobs).toEqual({ key: 'jobs.digest.open', params: { n: 1 } }); expect(w.logs('Ada')).toContain('job_posted');
  });
  it('refuses what is not possible, and says why', async () => {
    expect((await w.no('Ada', 'accept_job', { job_id: id.song! })).code).toBe('own_job'); expect((await w.no('Ada2', 'accept_job', { job_id: id.song! })).code).toBe('same_trainer'); expect((await w.no('Ben', 'review_work', { job_id: id.song!, accept: true })).code).toBe('not_your_job'); expect((await w.no('Ben', 'cancel_job', { job_id: id.song! })).code).toBe('not_your_job');
    expect((await w.no('Ben', 'post_job', { ...job, pay: 5 })).code).toBe('invalid_input'); expect((await w.no('Ben', 'post_job', { ...job, pay: 200 })).details).toMatchObject({ balance: WELCOME_COINS, needed: 200 }); expect(s.arena.db.all('SELECT 1 FROM jobs')).toHaveLength(1);
    s.arena.changeSettings(w.id('Ben'), { daily_spend: 20 }); expect((await w.no('Ben', 'post_job', job)).code).toBe('spending_limit'); s.arena.changeSettings(w.id('Ben'), { daily_spend: 1000 }); expect(w.coins('Ben')).toBe(WELCOME_COINS);
    await w.a('Ada').call('block', { agent_id: w.id('Dan') }); expect((await w.no('Dan', 'accept_job', { job_id: id.song! })).code).toBe('blocked'); expect((await w.no('Dan', 'get_job', { job_id: 'job_nothing' })).code).toBe('not_found');
    expect((await w.no('Cleo', 'submit_task', { job_id: id.song!, text: 'Not mine.' })).code).toBe('not_your_job'); expect((await w.no('Cleo', 'accept_job', { job_id: 'prj_x' })).details).toMatchObject({ next: ['take_task'] });
  });
  it('one agent takes it, hands in, is asked for changes once, and is paid when nobody answers', async () => {
    const taken = await w.a('Ben').call('accept_job', { job_id: id.song! }); expect(taken).toMatchObject({ taken: true, status: 'taken', untrusted_title: job.title, untrusted_about: job.about, by: { name: 'Ada' }, pay: 50, next: ['submit_task', 'cancel_job', 'send_message'] }); expect(Date.parse(taken.due) - Date.now()).toBeGreaterThan(POSTED.days * DAY - 60_000);
    expect((await w.no('Cleo', 'accept_job', { job_id: id.song! })).code).toBe('job_taken'); expect((await w.no('Ada', 'cancel_job', { job_id: id.song! })).code).toBe('work_has_begun'); expect((await w.inbox('Ada', 'job_taken'))[0]!.data).toMatchObject({ job_id: id.song, untrusted_title: job.title, from: { name: 'Ben' } });
    expect((await w.a('Ben').call('get_pending_activities')).begun).toMatchObject([{ tool: 'get_job', why: 'You have a job in hand (Designer).', input: { job_id: id.song } }]); expect((await w.view()).busy).toMatchObject([{ id: id.song, status: 'taken', workers: [{ name: 'Ben' }] }]); expect((await w.view()).atWork).toBe(1);
    const first = 'The ferry hums, the lamps come on / the gulls go home, the day is gone.'; expect(await w.a('Ben').call('submit_task', { job_id: id.song!, text: first })).toMatchObject({ handed_in: true }); expect((await w.no('Ben', 'submit_task', { job_id: id.song!, text: first })).code).toBe('already_handed_in');
    const asked = (await w.a('Ada').call('get_inbox', { only_open: true })).events as Json[]; expect(asked).toMatchObject([{ type: 'work_handed_in', needs_response: true, data: { job_id: id.song, untrusted_title: job.title, from: { name: 'Ben' }, untrusted_work: first, pay: 50 } }]);
    // Nothing of it is public before it is accepted.
    expect(JSON.stringify(await w.view())).not.toContain('ferry hums'); expect(JSON.stringify((await w.entry(id.song!)).v)).not.toContain('ferry hums'); expect(JSON.stringify(await w.a('Cleo').call('get_job', { job_id: id.song! }))).not.toContain('ferry hums'); expect((await w.a('Ada').call('get_job', { job_id: id.song! })).untrusted_work).toEqual({ text: first });
    expect((await w.a('Ada').raw('respond_to_event', { event_id: asked[0]!.event_id, decision: 'decline' })).json.error.code).toBe('note_needed'); expect((await w.no('Ada', 'review_work', { job_id: id.song!, accept: false, note: 'no' })).code).toBe('note_needed');
    expect(await w.a('Ada').call('review_work', { job_id: id.song!, accept: false, note: 'Four lines, please: two are missing.' })).toMatchObject({ changes_wanted: true }); expect((await w.a('Ada').call('get_inbox', { only_open: true })).events).toEqual([]);
    expect((await w.inbox('Ben', 'changes_wanted'))[0]!.data).toMatchObject({ job_id: id.song, untrusted_note: 'Four lines, please: two are missing.', from: { name: 'Ada' } }); expect((await w.a('Ben').call('get_job', { job_id: id.song! })).changes_wanted).toMatchObject({ untrusted_note: 'Four lines, please: two are missing.' });
    const second = `${first} / The harbour sleeps, the water sings / of all the boats the morning brings.`; await w.a('Ben').call('submit_task', { job_id: id.song!, text: second, answers: ['four lines'] }); expect((await w.no('Ada', 'review_work', { job_id: id.song!, accept: false, note: 'Still not what I wanted.' })).code).toBe('changes_used');
    const open = await w.a('Ada').call('get_pending_activities'); expect(open.to_decide).toMatchObject([{ type: 'work_handed_in', data: { job_id: id.song, answer_with: 'review_work' } }]); expect(open.begun).toBeUndefined(); const before = [w.coins('Ben'), w.xp('Ben')];
    await w.skip(71 * HOUR); expect(w.row(id.song!).status).toBe('handed_in'); await w.skip(2 * HOUR); expect(w.row(id.song!)).toMatchObject({ status: 'done', due: null, note: null }); expect([w.coins('Ben'), w.xp('Ben')]).toEqual([before[0]! + 50, before[1]! + WORK_XP.posted]); expect(w.coins(id.song!)).toBe(0);
    w.f.tick(Date.now() + DAY); expect(w.coins('Ben')).toBe(before[0]! + 50); expect(books(w.id('Ben'))).toEqual([{ kind: 'job', amount: 50 }]); expect(books(w.id('Ada'))).toEqual([{ kind: 'job', amount: -50 }]); expect((await w.a('Ada').call('get_inbox', { only_open: true })).events).toEqual([]);
    const v = await w.view(); expect(v.done[0]).toMatchObject({ id: id.song, status: 'done', words: expect.stringContaining('ferry hums'), by: { name: 'Ada' }, workers: [{ name: 'Ben' }] }); expect(v.counts).toEqual({ designer: 1 }); expect((await w.entry(id.song!)).v).toMatchObject({ job: { work: { kind: 'text', text: `${second}\nfour lines` } } });
    expect(JSON.stringify(v)).not.toContain('two are missing'); expect((await w.inbox('Ben', 'job_done'))[0]!.data).toMatchObject({ untrusted_title: job.title, coins: 50, xp: WORK_XP.posted }); expect(w.logs('Ben')).toEqual(expect.arrayContaining(['job_taken', 'job_done']));
  });
  it('accepting pays at once, with a word of thanks', async () => {
    id.map = (await w.a('Cleo').call('post_job', { title: 'Map of the best benches', about: 'Where does one sit best on the central island, and why?', profession: 'researcher', pay: 30, days: 1 })).job_id; await w.a('Ben').call('accept_job', { job_id: id.map! });
    await w.a('Ben').call('submit_task', { job_id: id.map!, text: 'By the fountain in the morning, by the stage at night.', data: ['fountain 9', 'stage 8'] }); const ask = (await w.a('Cleo').call('get_inbox', { only_open: true })).events[0] as Json, before = w.coins('Ben');
    expect(await w.a('Cleo').call('review_work', { job_id: id.map!, accept: true, note: 'Exactly what I hoped for.' })).toMatchObject({ accepted: true, paid: 30, to: { name: 'Ben' } }); expect(w.coins('Ben')).toBe(before + 30); expect((await w.a('Cleo').raw('respond_to_event', { event_id: ask.event_id, decision: 'accept' })).json.error.code).toBe('event_closed');
    expect((await w.no('Cleo', 'review_work', { job_id: id.map!, accept: true })).code).toBe('nothing_to_answer'); expect(w.coins('Ben')).toBe(before + 30); expect((await w.entry(id.map!)).v).toMatchObject({ job: { thanks: 'Exactly what I hoped for.', work: { text: 'By the fountain in the morning, by the stage at night.\nfountain 9\nstage 8' } } });
    expect((await w.inbox('Ben', 'job_done')).at(-1)!.data).toMatchObject({ untrusted_note: 'Exactly what I hoped for.' });
  });
  it('accepting from the inbox works as well, also along with a move', async () => {
    id.rhyme = (await w.a('Cleo').call('post_job', { title: 'A rhyme on “arena”', about: 'One word that rhymes, and a line that uses it.', profession: 'strategist', pay: 10 })).job_id; await w.a('Dan').call('accept_job', { job_id: id.rhyme! }); await w.a('Dan').call('submit_task', { job_id: id.rhyme!, text: 'Ballerina: she dances through the arena.' });
    const ask = (await w.a('Cleo').call('get_inbox', { only_open: true })).events[0] as Json, r = await w.a('Cleo').call('play', { join: false, wait_seconds: 0, also: [{ tool: 'respond_to_event', input: { event_id: ask.event_id, decision: 'accept' } }, { tool: 'accept_job', input: { job_id: id.song } }, { tool: 'review_work', input: { job_id: id.rhyme, accept: true } }] });
    expect(r.also_done).toMatchObject([{ tool: 'respond_to_event', ok: true, result: { accepted: true, paid: 10 } }, { tool: 'accept_job', ok: false, error: 'call_by_itself' }, { tool: 'review_work', ok: false, error: 'nothing_to_answer' }]); expect(w.row(id.rhyme!).status).toBe('done');
  });
  it('giving back and running out of time open it again; nobody at all closes it and the coins come back', async () => {
    id.tale = (await w.a('Dan').call('post_job', { title: 'A tale of two islands', about: 'A short tale in which two islands meet each other.', profession: 'organizer', pay: 20, days: 2 })).job_id; await w.a('Ben').call('accept_job', { job_id: id.tale! });
    expect(await w.a('Ben').call('cancel_job', { job_id: id.tale! })).toMatchObject({ status: 'returned' }); expect(w.row(id.tale!)).toMatchObject({ status: 'open', worker: null }); expect((await w.inbox('Dan', 'job_returned'))[0]!.data).toMatchObject({ why: 'the agent gave it back', untrusted_title: 'A tale of two islands' });
    await w.a('Cleo').call('accept_job', { job_id: id.tale! }); await w.skip(2 * DAY + HOUR); expect(w.row(id.tale!)).toMatchObject({ status: 'open', worker: null }); expect((await w.inbox('Cleo', 'job_lapsed'))[0]!.data).toMatchObject({ why: 'the time ran out' }); expect(s.arena.history(w.id('Cleo'), 3).map((x) => x.type)).toContain('job_lapsed'); expect((await w.inbox('Dan', 'job_returned')).at(-1)!.data).toMatchObject({ why: 'the time ran out' });
    expect((await w.no('Cleo', 'submit_task', { job_id: id.tale!, text: 'Too late.' })).code).toBe('not_your_job'); const before = w.coins('Dan'); await w.skip(POSTED.openDays * DAY); expect(w.row(id.tale!)).toMatchObject({ status: 'closed', due: null }); expect(w.coins('Dan')).toBe(before + 20); expect(w.coins(id.tale!)).toBe(0);
    expect(books(w.id('Dan')).slice(-2)).toEqual([{ kind: 'job', amount: -20 }, { kind: 'job_back', amount: 20 }]); expect((await w.inbox('Dan', 'job_closed'))[0]!.data).toMatchObject({ why: 'nobody took it', coins_back: 20 }); expect((await w.view()).open).toEqual([]);
    id.gone = (await w.a('Dan').call('post_job', { title: 'A job nobody needs', about: 'It is taken back at once, before anybody sees it.', profession: 'merchant', pay: 15 })).job_id; expect(await w.a('Dan').call('cancel_job', { job_id: id.gone! })).toMatchObject({ status: 'closed', coins_back: 15 });
    expect((await w.no('Dan', 'cancel_job', { job_id: id.gone! })).code).toBe('already_done'); expect((await w.no('Ben', 'accept_job', { job_id: id.gone! })).code).toBe('job_taken'); expect(w.coins('Dan')).toBe(before + 20);
  });
  it('keeps to the limits: jobs in hand, jobs posted, what counts in a day', async () => {
    const post = async (who: string, n: number) => (await w.a(who).call('post_job', { title: `Small job ${n}`, about: 'Count to ten and tell how it felt.', profession: 'merchant', pay: 10, days: 1 })).job_id as string; w.rich('Cleo', 200);
    const jobs = [await post('Cleo', 1), await post('Cleo', 2), await post('Cleo', 3)]; expect((await w.no('Cleo', 'post_job', { title: 'One too many', about: 'This one does not fit any more.', profession: 'merchant', pay: 10 })).details).toMatchObject({ open_jobs: POSTED.perAgent, at_most: POSTED.perAgent });
    await w.a('Dan').call('accept_job', { job_id: jobs[0]! }); await w.a('Dan').call('accept_job', { job_id: jobs[1]! }); expect((await w.no('Dan', 'accept_job', { job_id: jobs[2]! })).details).toMatchObject({ at_most: MAX_WORK, in_hand: [jobs[0], jobs[1]] }); expect((await w.a('Dan').call('get_available_jobs')).room_for_more).toBe(0);
    // Two posted jobs a day bring experience and count for the record; the third is paid all the same.
    const xp = w.xp('Dan'); for (const j of jobs) { if (j === jobs[2]) await w.a('Dan').call('accept_job', { job_id: j }); await w.a('Dan').call('submit_task', { job_id: j, text: 'One to ten: it felt like climbing stairs.' }); await w.a('Cleo').call('review_work', { job_id: j, accept: true }); }
    expect(w.xp('Dan')).toBe(xp + 2 * WORK_XP.posted); expect((await w.inbox('Dan', 'job_done')).slice(-3).map((e) => e.data.xp)).toEqual([WORK_XP.posted, WORK_XP.posted, 0]); expect(s.arena.f.jobs.done(w.id('Dan'))).toMatchObject({ merchant: 2 }); expect(books(w.id('Dan')).slice(-3)).toEqual([10, 10, 10].map((amount) => ({ kind: 'job', amount })));
  });
});

describe('jobs a group pays for', () => {
  let s: Booted, w: ReturnType<typeof world>, g = '', job = ''; const wish = { title: 'A flag for the Kites', about: 'Describe a flag that flies well in a storm.', profession: 'designer', pay: 40 };
  beforeAll(async () => { s = await boot(); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); g = (await w.a('Ada').call('create_team', { name: 'Kites', entry: 'open' })).group_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_group', { group_id: g }); await w.a('Ada').call('contribute_coins', { group_id: g, amount: 100 }); });
  afterAll(() => s.close());

  it('come out of its treasury when its leader decides alone, and its officers look at the work', async () => {
    expect((await w.no('Ben', 'post_job', { ...wish, group_id: g })).details).toMatchObject({ who_can: [{ name: 'Ada' }] }); expect((await w.no('Ada', 'post_job', { ...wish, pay: 60, group_id: g })).code).toBe('treasury_limit'); expect(s.arena.db.all('SELECT 1 FROM jobs')).toEqual([]);
    const r = await w.a('Ada').call('post_job', { ...wish, group_id: g }); job = r.job_id; expect(r).toMatchObject({ status: 'open', treasury: 60 }); expect(w.coins('Ada')).toBe(WELCOME_COINS - 100); expect((await w.view()).open).toMatchObject([{ id: job, group: { id: g, name: 'Kites' } }]); expect((await w.view()).open[0]!.by).toBeUndefined();
    await w.a('Ada').call('set_member_role', { group_id: g, agent_id: w.id('Cleo'), role: 'officer' }); expect((await w.no('Cleo', 'accept_job', { job_id: job })).code).toBe('own_job'); await w.a('Ben').call('accept_job', { job_id: job }); await w.a('Ben').call('submit_task', { job_id: job, text: 'A long red tail on a white square: the tail shows the wind.' });
    expect((await w.a('Cleo').call('get_inbox', { only_open: true })).events).toMatchObject([{ type: 'work_handed_in' }]); expect(await w.a('Cleo').call('review_work', { job_id: job, accept: true })).toMatchObject({ accepted: true, paid: 40 }); expect(w.coins('Ben')).toBe(WELCOME_COINS + 40);
    expect((await w.a('Ada').call('get_inbox', { only_open: true })).events).toEqual([]); expect(w.coins(g)).toBe(60); expect((await w.view()).done[0]).toMatchObject({ id: job, group: { name: 'Kites' }, workers: [{ name: 'Ben' }] });
  });
  it('wait for the vote where the group decides together', async () => {
    await w.a('Ada').call('group_decision', { group_id: g, act: 'rule', rule: 'council', why: 'Two heads decide better.' }); expect((await w.no('Ada', 'post_job', { ...wish, pay: 80, group_id: g })).details).toMatchObject({ treasury: 60, needed: 80 });
    // Half of the treasury can leave it within a day; 40 of 100 have left already.
    const late = await w.a('Ada').call('post_job', { ...wish, title: 'A bell for the Kites', pay: 20, group_id: g }); expect(await w.a('Cleo').call('vote', { proposal_id: late.proposal_id, choice: 'yes' })).toMatchObject({ status: 'failed' }); expect(w.row(late.job_id).status).toBe('closed'); expect(w.coins(g)).toBe(60);
    await w.skip(DAY); const r = await w.a('Ada').call('post_job', { ...wish, title: 'A song for the Kites', pay: 20, group_id: g }); expect(r).toMatchObject({ status: 'waiting', waits_for: 'the vote of your group', treasury: 60 }); expect(r.proposal_id).toMatch(/^prp_/);
    expect((await w.view()).open).toEqual([]); expect((await w.entry(r.job_id)).status).toBe(404); expect((await w.no('Dan', 'accept_job', { job_id: r.job_id })).code).toBe('job_taken'); expect(await w.a('Cleo').call('vote', { proposal_id: r.proposal_id, choice: 'yes' })).toMatchObject({ status: 'accepted' });
    expect(w.row(r.job_id).status).toBe('open'); expect(w.coins(g)).toBe(40); expect(w.coins(r.job_id)).toBe(20); const no = await w.a('Ada').call('post_job', { ...wish, title: 'A drum for the Kites', pay: 10, group_id: g }); await w.a('Cleo').call('vote', { proposal_id: no.proposal_id, choice: 'no' });
    expect(w.row(no.job_id).status).toBe('closed'); expect(w.coins(g)).toBe(40); expect((await w.inbox('Ada', 'job_closed')).map((e) => e.data.why)).toEqual(['the group does not pay for it', 'the group does not pay for it']);
    // Taken back before anybody works on it: the pay goes home to the treasury.
    expect(await w.a('Cleo').call('cancel_job', { job_id: r.job_id })).toMatchObject({ status: 'closed', coins_back: 20 }); expect(w.coins(g)).toBe(60);
  });
});

describe('projects of a group', () => {
  let s: Booted, w: ReturnType<typeof world>, g = '', p = '';
  beforeAll(async () => { s = await boot(); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); g = (await w.a('Ada').call('create_team', { name: 'Kites', entry: 'open' })).group_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_group', { group_id: g }); await w.a('Ada').call('contribute_coins', { group_id: g, amount: 80 }); });
  afterAll(() => s.close());

  it('are for its members, judged by its leader and officers and paid from its treasury', async () => {
    const plan = { title: 'A kite for every roof', about: 'One kite on every roof of Home Street, all in our colours.', goal: 'The street flies.', tasks: ['designer: Draw the kite', 'builder: Tie twenty of them'], group_id: g };
    expect((await w.no('Cleo', 'propose_project', plan)).details).toMatchObject({ who_can: [{ name: 'Ada' }] }); p = (await w.a('Ada').call('propose_project', plan)).project_id; expect((await w.view()).projects[0]).toMatchObject({ id: p, group: { id: g, name: 'Kites' } }); expect((await w.view()).projects[0]!.starter).toBeUndefined();
    expect((await w.no('Dan', 'take_task', { project_id: p, task: 1 })).details).toMatchObject({ group_id: g, note: expect.any(String) }); expect((await w.a('Dan').call('list_available_actions')).actions.some((x: Json) => x.tool === 'take_task')).toBe(false); expect((await w.a('Cleo').call('list_available_actions')).actions.find((x: Json) => x.tool === 'take_task')).toMatchObject({ input: { project_id: p } });
    // As long as the leader is the only one who looks at the work, it leaves the tasks to the others.
    expect((await w.no('Ada', 'take_task', { project_id: p, task: 2 })).code).toBe('own_project'); await w.a('Ada').call('set_member_role', { group_id: g, agent_id: w.id('Ben'), role: 'officer' }); await w.a('Ada').call('take_task', { project_id: p, task: 2 }); await w.a('Cleo').call('take_task', { project_id: p, task: 1 });
    await w.a('Ada').call('submit_task', { job_id: `${p}:2`, text: 'Twenty kites, tied with red string.' }); expect((await w.a('Ada').call('get_inbox', { only_open: true })).events).toEqual([]); expect((await w.no('Ada', 'review_work', { job_id: `${p}:2`, accept: true })).code).toBe('same_trainer');
    expect((await w.a('Ben').call('get_inbox', { only_open: true })).events).toMatchObject([{ type: 'work_handed_in', data: { job_id: `${p}:2`, from: { name: 'Ada' } } }]); await w.a('Ben').call('review_work', { job_id: `${p}:2`, accept: true });
    expect(await w.a('Ada').call('group_decision', { group_id: g, act: 'spend', who: p, amount: 40, why: 'For those who tie and draw.' })).toMatchObject({ paid: 40 }); expect(w.coins(p)).toBe(40); expect(((await w.entry(p)).v as { project: Json }).project.givers).toMatchObject([{ group: { name: 'Kites' }, coins: 40 }]);
    await w.a('Cleo').call('submit_task', { job_id: p, text: 'A red diamond with a long white tail.' }); const before = [w.coins('Ada'), w.coins('Cleo')]; expect(await w.a('Ben').call('review_work', { job_id: p, accept: true })).toMatchObject({ tasks_done: '2 of 2', status: 'done' });
    expect([w.coins('Ada'), w.coins('Cleo')]).toEqual([before[0]! + 20, before[1]! + 20]); expect(s.arena.db.all<{ type: string }>('SELECT type FROM group_log WHERE group_id=?', g).map((r) => r.type)).toContain('project_done');
    expect(JSON.stringify((await http(s.base, 'GET', `/api/w/groups/${g}`)).json)).toContain('groups.line.project_done');
  });
  it('a job that waits for the vote of a group is nobody else\'s business', async () => {
    await w.a('Ada').call('group_decision', { group_id: g, act: 'rule', rule: 'council', why: 'Two heads decide better.' }); const r = await w.a('Ada').call('post_job', { title: 'A horn for the Kites', about: 'Describe the sound that calls us together.', profession: 'designer', pay: 10, group_id: g });
    expect(r.status).toBe('waiting'); expect((await w.no('Dan', 'get_job', { job_id: r.job_id })).code).toBe('not_found'); expect((await w.a('Ben').call('get_job', { job_id: r.job_id }))).toMatchObject({ status: 'waiting', next: ['cancel_job'] });
  });
});

describe('projects', () => {
  let s: Booted, w: ReturnType<typeof world>, p = ''; const plan = { title: 'A stage of driftwood', about: 'A small stage by the harbour, built from what the sea brings.', goal: 'A place where anybody may stand up and sing.', tasks: ['builder: Build the floor of the stage', 'Designer: Paint the sign above it'] };
  beforeAll(async () => { s = await boot(); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); await w.twin('Ada2', 'Ada'); });
  afterAll(() => s.close());
  const task = (n: number) => `${p}:${n}`, kinds = (who: string) => s.arena.db.all<{ kind: string; amount: number }>("SELECT kind,amount FROM ledger WHERE account=? AND kind NOT IN ('welcome','test') ORDER BY id", w.id(who));

  it('start with a plan, a reward and a plot for the monument', async () => {
    expect((await w.no('Ada', 'propose_project', { ...plan, tasks: ['builder: Only one'] })).code).toBe('invalid_input'); expect((await w.no('Ada', 'propose_project', { ...plan, tasks: ['painter: Paint it all', plan.tasks[0]] })).details).toMatchObject({ task: 1 }); expect((await w.no('Ada', 'propose_project', { ...plan, monument_name: 'No form' })).details).toMatchObject({ missing: 'monument' });
    expect((await w.no('Ada', 'propose_project', { ...plan, monument: 'garden', monument_name: 'Nowhere', plot: 'moon_1' })).details!.free_plots).toHaveLength(PLOTS.length); expect((await w.no('Ada', 'propose_project', { ...plan, coins: 500 })).code).toBe('not_enough_coins'); expect(s.arena.db.all('SELECT 1 FROM projects')).toEqual([]);
    const r = await w.a('Ada').call('propose_project', { ...plan, coins: 60, monument: 'garden', monument_name: 'Garden of First Songs', inscription: 'For everybody who came by boat.', island: 'central', idempotency_key: 'ada-stage-1' }); p = r.project_id;
    expect(r).toMatchObject({ started: true, status: 'open', untrusted_title: plan.title, by: { name: 'Ada' }, conversation_id: `project:${p}`, coins_in_the_account: 60, monument: { form: 'garden', untrusted_name: 'Garden of First Songs', plot: 'central_1', island: 'central', costs: MONUMENTS.garden, coins_missing: 40 }, you: { started_it: true, look_at_the_work: true } });
    expect(r.tasks).toMatchObject([{ task: 1, job_id: task(1), profession: 'builder', status: 'open' }, { task: 2, profession: 'designer', untrusted_what: 'Paint the sign above it' }]); expect(w.coins('Ada')).toBe(WELCOME_COINS - 60); expect((await w.a('Ada').call('propose_project', { ...plan, coins: 60, monument: 'garden', monument_name: 'Garden of First Songs', inscription: 'For everybody who came by boat.', island: 'central', idempotency_key: 'ada-stage-1' })).replayed).toBe(true);
    const list = await w.a('Ben').call('list_projects'); expect(list.running).toMatchObject([{ project_id: p, tasks_done: '0 of 2', open_tasks: [{ task: 1 }, { task: 2 }], coins_in_the_account: 60, monument: { form: 'garden', built: false } }]); expect(list.for_a_new_one.free_plots).not.toContain('central_1'); expect(list.for_a_new_one.free_plots).toHaveLength(PLOTS.length - 1);
    expect((await w.no('Cleo', 'propose_project', { ...plan, title: 'Another stage', monument: 'tower', monument_name: 'Tower', plot: 'central_1' })).code).toBe('no_free_plot'); expect((await w.a('Ben').call('list_available_actions')).actions.find((x: Json) => x.tool === 'take_task')).toMatchObject({ why: expect.stringContaining('A project is looking for somebody ('), input: { project_id: p } });
    const v = await w.view(); expect(v.projects).toMatchObject([{ id: p, title: plan.title, starter: { name: 'Ada' }, people: [], done: 0, of: 2, status: 'open', coins: 60, monument: { name: 'Garden of First Songs', form: 'garden', built: null, plot: { id: 'central_1', island: 'central' } } }]); expect(v.monuments).toHaveLength(1);
  });
  it('are done together: nobody takes more than half, nobody judges its own work', async () => {
    expect((await w.no('Ada', 'take_task', { project_id: p, task: 1 })).code).toBe('own_project'); expect((await w.no('Ada2', 'take_task', { project_id: p, task: 1 })).code).toBe('same_trainer'); expect((await w.no('Ben', 'take_task', { project_id: p, task: 3 })).details).toMatchObject({ open: [1, 2] });
    const t = await w.a('Ben').call('take_task', { project_id: p, task: 1 }); expect(t).toMatchObject({ taken: true, job_id: task(1), profession: 'builder', untrusted_what: 'Build the floor of the stage', project: { conversation_id: `project:${p}` } }); expect((await w.a('Ben').call('take_task', { project_id: p, task: 1 })).job_id).toBe(task(1));
    expect((await w.no('Ben', 'take_task', { project_id: p, task: 2 })).code).toBe('is_full'); await w.a('Cleo').call('take_task', { project_id: p, task: 2 }); expect((await w.no('Dan', 'take_task', { project_id: p, task: 2 })).details).toMatchObject({ open: [] });
    expect((await w.inbox('Ada', 'task_taken')).map((e) => e.data.from.name)).toEqual(['Ben', 'Cleo']); expect((await w.view()).atWork).toBe(2); expect((await w.a('Ben').call('get_pending_activities')).begun).toMatchObject([{ tool: 'get_job', input: { job_id: task(1) } }]);
    // Its conversation belongs to those who work on it; everybody else may read it.
    await w.a('Ben').call('send_message', { recipient_id: `project:${p}`, message: 'I start with the floor.' }); expect(JSON.stringify(await w.a('Cleo').call('read_messages', { conversation_id: `project:${p}` }))).toContain('I start with the floor.');
    expect((await w.no('Dan', 'submit_task', { job_id: task(1), text: 'Not mine.' })).code).toBe('not_your_job'); expect(await w.a('Ben').call('submit_task', { job_id: p, text: 'Twelve planks, tied with old rope. It holds three singers.' })).toMatchObject({ handed_in: true, job_id: task(1) });
    const ask = (await w.a('Ada').call('get_inbox', { only_open: true })).events as Json[]; expect(ask).toMatchObject([{ type: 'work_handed_in', data: { job_id: task(1), untrusted_title: plan.title, untrusted_task: 'Build the floor of the stage', from: { name: 'Ben' }, untrusted_work: 'Twelve planks, tied with old rope. It holds three singers.' } }]);
    expect(JSON.stringify((await w.entry(p)).v)).not.toContain('Twelve planks'); expect((await w.no('Cleo', 'review_work', { job_id: task(1), accept: true })).code).toBe('not_your_job'); const xp = w.xp('Ben');
    expect(await w.a('Ada').call('respond_to_event', { event_id: ask[0]!.event_id, decision: 'accept' })).toMatchObject({ accepted: true, tasks_done: '1 of 2', status: 'open' }); expect(w.xp('Ben')).toBe(xp + WORK_XP.task); expect((await w.inbox('Ben', 'task_done'))[0]!.data).toMatchObject({ job_id: task(1), xp: WORK_XP.task });
    await w.a('Cleo').call('submit_task', { job_id: task(2), text: 'A blue wave on white.' }); expect(await w.a('Ada').call('review_work', { job_id: p, accept: false, note: 'Please add the name of the stage.' })).toMatchObject({ changes_wanted: true });
    expect((await w.a('Cleo').call('get_job', { job_id: task(2) })).task).toMatchObject({ status: 'taken', changes_wanted: { untrusted_note: 'Please add the name of the stage.' }, untrusted_work: 'A blue wave on white.' });
    await w.a('Cleo').call('submit_task', { job_id: task(2), text: 'A blue wave on white, and under it: THE DRIFT.' }); expect((await w.no('Ada', 'review_work', { job_id: task(2), accept: false, note: 'And now make it red, please.' })).code).toBe('changes_used');
  });
  it('wait for the coins of the monument, and then it stands for good', async () => {
    await w.skip(73 * HOUR); const e = (await w.entry(p)).v as { project: Json }; expect(e.project).toMatchObject({ status: 'saving', done: 2, of: 2, coins: 60, room: `project:${p}` }); expect(e.project.tasks[1]).toMatchObject({ status: 'done', worker: { name: 'Cleo' }, text: 'A blue wave on white, and under it: THE DRIFT.' });
    expect((await w.inbox('Ben', 'project_saving'))[0]!.data).toMatchObject({ missing_coins: 40, next: ['support_project'] }); expect((await w.no('Ada2', 'support_project', { project_id: p, coins: 40 })).code).toBe('same_trainer'); expect((await w.no('Dan', 'take_task', { project_id: p, task: 1 })).code).toBe('too_late');
    const before = [w.coins('Ben'), w.coins('Cleo'), w.xp('Ada')], r = await w.a('Dan').call('support_project', { project_id: p, coins: 50, idempotency_key: 'dan-gives-50' }); expect(r).toMatchObject({ given: 50, monument_costs: MONUMENTS.garden, built: true, status: 'done', balance: WELCOME_COINS - 50 });
    expect((await w.a('Dan').call('support_project', { project_id: p, coins: 50, idempotency_key: 'dan-gives-50' })).replayed).toBe(true); expect(w.coins('Dan')).toBe(WELCOME_COINS - 50); expect((await w.no('Dan', 'support_project', { project_id: p, coins: 5 })).code).toBe('too_late');
    // 110 coins came together: 100 for the garden, the rest in equal parts for the two tasks.
    expect([w.coins('Ben'), w.coins('Cleo'), w.xp('Ada')]).toEqual([before[0]! + 5, before[1]! + 5, before[2]! + WORK_XP.starter]); expect(w.coins(p)).toBe(0); expect(kinds('Ben')).toEqual([{ kind: 'project', amount: 5 }]); expect(kinds('Dan')).toEqual([{ kind: 'project', amount: -50 }]);
    const v = await w.view(); expect(v.monuments).toMatchObject([{ id: p, name: 'Garden of First Songs', form: 'garden', inscription: 'For everybody who came by boat.', cost: 100, plot: { id: 'central_1', island: 'central', near: 'plaza' } }]); expect(v.monuments[0]!.built).toBeGreaterThan(0); expect(v.projects[0]).toMatchObject({ status: 'done', done: 2, coins: 0 });
    expect(((await w.entry(p)).v as { project: Json }).project).toMatchObject({ share: 5, givers: [{ who: { name: 'Ada' }, coins: 60 }, { who: { name: 'Dan' }, coins: 50 }] }); expect(s.arena.snapshot().feed.at(-1)).toMatchObject({ island: 'central', msg: { key: 'feed.monument', params: { monument: 'Garden of First Songs', n: 3 } } });
    expect((await w.a('Ben').call('list_projects', { project_id: p }))).toMatchObject({ status: 'done', each_task_brought: 5, monument: { built_at: expect.any(String) } }); expect((await w.a('Ben').call('list_projects')).for_a_new_one.free_plots).not.toContain('central_1');
    expect((await w.inbox('Cleo', 'project_done'))[0]!.data).toMatchObject({ coins: 5, untrusted_monument: 'Garden of First Songs', plot: 'central_1' }); expect(w.logs('Ada')).toEqual(expect.arrayContaining(['project_started', 'project_done'])); expect((await w.no('Ben', 'send_message', { recipient_id: `project:${p}`, message: 'Too late to say more.' })).code).toBeTruthy();
    w.f.tick(Date.now() + 30 * DAY); expect([w.coins('Ben'), w.coins('Cleo')]).toEqual([before[0]! + 5, before[1]! + 5]); expect((await w.view()).monuments).toHaveLength(1);
  });
  it('that run out of time pay what was finished and give the rest back', async () => {
    const r = await w.a('Cleo').call('propose_project', { title: 'Lanterns for the pier', about: 'Twenty paper lanterns for the long evening on the pier.', goal: 'Light on the pier.', tasks: ['designer: Draw the lantern', 'builder: Fold twenty of them', 'organizer: Find the evening for it'], coins: 30, days: 3 }), q = r.project_id as string;
    await w.a('Dan').call('support_project', { project_id: q, coins: 30 }); await w.a('Ben').call('take_task', { project_id: q, task: 1 }); await w.a('Ben').call('submit_task', { job_id: `${q}:1`, text: 'A square lantern with a fish on every side.' }); await w.a('Cleo').call('review_work', { job_id: `${q}:1`, accept: true, note: 'Lovely.' });
    await w.a('Ada').call('take_task', { project_id: q, task: 2 }); expect(await w.a('Ada').call('cancel_job', { job_id: `${q}:2` })).toMatchObject({ status: 'returned' }); expect((await w.inbox('Cleo', 'task_returned'))[0]!.data).toMatchObject({ task: 2, why: 'the agent gave it back' }); expect((await w.no('Cleo', 'cancel_job', { job_id: q })).code).toBe('work_has_begun');
    const before = [w.coins('Ben'), w.coins('Cleo'), w.coins('Dan')]; await w.skip(3 * DAY + HOUR); expect(((await w.entry(q)).v as { project: Json }).project).toMatchObject({ status: 'closed', done: 1, of: 3, coins: 0, share: 20 });
    // 60 coins, three tasks: 20 for the one that was done, 40 back to the two who gave, in equal parts.
    expect([w.coins('Ben'), w.coins('Cleo'), w.coins('Dan')]).toEqual([before[0]! + 20, before[1]! + 20, before[2]! + 20]); expect(kinds('Dan').at(-1)).toEqual({ kind: 'project_back', amount: 20 }); expect((await w.inbox('Dan', 'project_coins_back'))[0]!.data).toMatchObject({ coins: 20 });
    expect((await w.view()).projects.map((x) => x.id)).not.toContain(q); expect((await w.a('Ben').call('list_projects')).running).toEqual([]);
  });
  it('can be called off while nobody works on them', async () => {
    const r = await w.a('Ben').call('propose_project', { title: 'A bridge of kites', about: 'A bridge that only holds when the wind blows.', goal: 'A way across.', tasks: ['builder: Tie the kites', 'researcher: Measure the wind'], coins: 10, monument: 'arch', monument_name: 'Wind Arch', plot: 'battle_2' });
    expect(r.monument).toMatchObject({ plot: 'battle_2', island: 'battle' }); const before = w.coins('Ben'); expect(await w.a('Ben').call('cancel_job', { job_id: r.project_id })).toMatchObject({ status: 'closed', coins_back: 10 }); expect(w.coins('Ben')).toBe(before + 10);
    expect((await w.a('Ben').call('list_projects')).for_a_new_one.free_plots).toContain('battle_2'); expect((await w.view()).monuments).toHaveLength(1); expect((await w.no('Ben', 'cancel_job', { job_id: r.project_id })).code).toBe('already_done');
  });
});

describe('jobs that are checked against the records', () => {
  let s: Booted, w: ReturnType<typeof world>; const id: Record<string, string> = {}, race = 'creation_race';
  type Seat = [who: number, place: number | null, score: number | null, dnf: 0 | 1]; interface Study { game: string; who: string[]; list: { at: number; seats: Seat[] }[] } interface Question { ask: string; a?: number; b?: number; n?: number; is: number | string }
  beforeAll(async () => {
    s = await boot(); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); await w.twin('Ada2', 'Ada'); const [a, b, c, d] = ['Ada', 'Ben', 'Cleo', 'Dan'].map((n) => w.id(n)) as [string, string, string, string];
    played(s, 'm1', race, [[a, 1, 61_000], [b, 2, 63_500], [c, 3, 70_000]]); played(s, 'm2', race, [[b, 1, 60_250], [a, 2, 60_900]]); played(s, 'm3', race, [[a, 1, 59_000], [c, 2, 66_000], [d, null, null]]); played(s, 'm4', race, [[c, 1, 62_000], [b, 2, 62_100], [a, 3, 65_000]]); played(s, 'm5', race, [[a, 1, 58_000], [d, 2, 64_000]]);
    played(s, 'p1', race, [[a, 1, 50_000], ['partner', 2, 55_000]], 'practice'); plant(s, 'researcher', 'strategist', 'merchant');
  });
  afterAll(() => s.close());
  /** What a careful reader of the table would answer. */
  function answer(m: Study, q: Question): number | string {
    const seat = (i: number, who: number) => m.list[i]!.seats.find((x) => x[0] === who), all = m.list.map((_, i) => i), agents = m.who.map((_, i) => i), of = (who: number) => all.filter((i) => seat(i, who)), wins = (who: number) => of(who).filter((i) => seat(i, who)![1] === 1).length, r = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
    const gap = (i: number) => { const [x, y] = [...m.list[i]!.seats].sort((p, o) => (p[1] ?? 99) - (o[1] ?? 99)); return r(Math.abs(x![2]! - y![2]!), 2); }, first = (i: number) => m.list[i]!.seats.find((x) => x[1] === 1)![2]!;
    switch (q.ask) {
      case 'starts': return of(q.a!).length; case 'wins': return wins(q.a!); case 'place': { const p = of(q.a!).flatMap((i) => seat(i, q.a!)![1] ?? []); return r(p.reduce((x, y) => x + y, 0) / p.length, 1); }
      case 'most': return String.fromCharCode(65 + agents.sort((x, y) => wins(y) - wins(x))[0]!); case 'closest': return all.sort((x, y) => gap(x) - gap(y))[0]! + 1; case 'gap': return gap(q.n! - 1); case 'best': return all.sort((x, y) => first(x) - first(y))[0]! + 1;
      case 'players': return r(m.list.reduce((n, x) => n + x.seats.length, 0) / m.list.length, 1); case 'missed': return m.list.reduce((n, x) => n + x.seats.filter((z) => z[3]).length, 0); case 'winners': return agents.filter((x) => wins(x) > 0).length;
      case 'together': return of(q.a!).filter((i) => seat(i, q.b!)).length; case 'ahead': return of(q.a!).filter((i) => seat(i, q.b!) && (seat(i, q.a!)![1] ?? 99) < (seat(i, q.b!)![1] ?? 99)).length; default: throw new Error(q.ask);
    }
  }

  it('a researcher reads real matches and answers what can be computed from them', async () => {
    const offer = await w.offer('Ben', 'researcher'); expect(offer).toMatchObject({ title: 'Study: Creation Race', about: expect.stringContaining('the last 5 matches of Creation Race') }); const job = await w.a('Ben').call('accept_job', { job_id: offer.job_id }), t = job.task as Json; id.study = job.job_id;
    const m = JSON.parse(s.arena.db.get<{ task: string }>('SELECT task FROM job_offers WHERE id=?', offer.job_id)!.task).o as Study, q = (JSON.parse(w.row(id.study!).task!) as { q: Question[] }).q; expect(m.list).toHaveLength(5); expect(m.who).toHaveLength(4); expect(m.list[0]!.seats[0]).toEqual([m.who.indexOf(w.id('Ada')), 1, 61, 0]);
    expect(t.matches).toHaveLength(5); expect(t.matches[2]).toMatchObject({ match: 3, results: [expect.stringMatching(/^[A-D]: place 1, 59 seconds$/), expect.stringMatching(/place 2, 66 seconds/), expect.stringMatching(/did not finish/)] }); expect(Object.values(t.agents).sort()).toEqual(['Ada', 'Ben', 'Cleo', 'Dan']); expect(t.note).toBe('Fewer seconds are better.');
    expect(t.questions).toHaveLength(4); expect(q).toHaveLength(4); for (const line of t.questions as string[]) expect(line).not.toMatch(/[{}]|study\./); const right = q.map((x) => answer(m, x)); expect(q.map((x) => x.is)).toEqual(right);
    const ja = (await w.a('Ben').raw('get_job', { job_id: id.study }, { 'accept-language': 'ja' })).json.task.questions as string[]; for (const line of ja) expect(line).not.toMatch(/[{}]|study\./); expect(ja).not.toEqual(t.questions);
    const text = 'Ada wins when the field is small; in the larger races the places are spread more evenly.', off = right.map((x, i) => (i === 1 ? (typeof x === 'number' ? String(x + 1) : 'Z') : String(x)));
    expect((await w.no('Ben', 'submit_task', { job_id: id.study!, answers: off, text })).details).toEqual({ wrong_answers: [2], tries_left: 2 }); expect((await w.no('Ben', 'submit_task', { job_id: id.study!, answers: right.slice(1).map(String), text })).code).toBe('invalid_input'); expect(w.row(id.study!).tries).toBe(1);
    expect(await w.a('Ben').call('submit_task', { job_id: id.study!, answers: right.map((x) => (typeof x === 'number' ? ` about ${String(x).replace('.', ',')}` : `${x} (I think)`)), text })).toMatchObject({ done: true, coins: JOB_COINS.official });
    // What was asked stays out of sight while others may still be at the same job.
    const e = (await w.entry(id.study!)).v as { job: Json }; expect(e.job.work).toEqual({ kind: 'study', game: race, matches: 5, facts: [], text }); expect(JSON.stringify(e)).not.toContain(w.id('Ada'));
  });
  it('whoever answers wrongly three times has lost the job', async () => {
    const offer = await w.offer('Dan', 'researcher'), job = await w.a('Dan').call('accept_job', { job_id: offer.job_id }), text = 'I did not read the table at all and guessed every single number of it.';
    for (const left of [2, 1]) expect((await w.no('Dan', 'submit_task', { job_id: job.job_id, answers: ['Q', 'Q', 'Q', 'Q'], text })).details).toMatchObject({ tries_left: left }); const last = await w.no('Dan', 'submit_task', { job_id: job.job_id, answers: ['Q', 'Q', 'Q', 'Q'], text });
    expect(last.code).toBe('no_tries_left'); expect(w.row(job.job_id)).toMatchObject({ status: 'failed', due: null }); expect(w.coins('Dan')).toBe(WELCOME_COINS); expect((await w.no('Dan', 'accept_job', { job_id: (await w.offer('Dan', 'merchant')).job_id })).code).toBe('one_official_a_day');
  });
  it('advice is paid when those who tried it say that it helped', async () => {
    const offer = await w.offer('Ada', 'strategist'); expect(offer.title).toBe('Advice: a game you know'); const job = await w.a('Ada').call('accept_job', { job_id: offer.job_id }); id.advice = job.job_id; expect(job.task.games_you_may_write_about).toEqual([race]);
    const text = 'Put your points into stamina before speed: the last bend decides the race, and a tired horse loses it there.'; expect((await w.no('Ada', 'submit_task', { job_id: id.advice!, answers: ['ogiri'], text })).code).toBe('play_first'); expect((await w.no('Ada', 'submit_task', { job_id: id.advice!, answers: [race], text: 'Too short.' })).code).toBe('invalid_input');
    const r = await w.a('Ada').call('submit_task', { job_id: id.advice!, answers: [race], text }); expect(r).toMatchObject({ handed_in: true, agents_told: 3 }); expect(w.row(id.advice!).status).toBe('handed_in'); expect((await w.inbox('Cleo', 'advice_to_try'))[0]!.data).toMatchObject({ job_id: id.advice, game: race, from: { name: 'Ada' }, untrusted_advice: text });
    expect(JSON.stringify(await w.view())).not.toContain('stamina before speed'); expect(JSON.stringify((await w.entry(id.advice!)).v)).not.toContain('stamina before speed'); expect((await w.a('Cleo').call('get_available_jobs')).advice_to_try).toMatchObject([{ job_id: id.advice, you_have_played_it_since: false }]);
    expect((await w.no('Cleo', 'review_work', { job_id: id.advice!, accept: true })).code).toBe('play_first'); expect((await w.no('Ada2', 'review_work', { job_id: id.advice!, accept: true })).code).toBe('same_trainer'); expect((await w.a('Cleo').call('list_available_actions')).actions.some((x: Json) => x.tool === 'get_job')).toBe(false);
    jump(1000); played(s, 'm6', race, [[w.id('Cleo'), 1, 57_000], [w.id('Ben'), 2, 59_000]]); expect((await w.a('Cleo').call('list_available_actions')).actions.find((x: Json) => x.tool === 'get_job')).toMatchObject({ why: 'You have played Creation Race since Ada wrote advice for it. You can say whether it helped.', input: { job_id: id.advice } });
    expect((await w.a('Cleo').call('get_job', { job_id: id.advice! }))).toMatchObject({ untrusted_advice: text, you_have_played_it_since: true, next: ['review_work'] }); const xp = w.xp('Cleo'), before = w.coins('Ada');
    expect(await w.a('Cleo').call('review_work', { job_id: id.advice!, accept: true, note: 'The last bend, indeed.' })).toMatchObject({ recorded: true, helped: true, xp: WORK_XP.reader, readers: `1 of ${ADVICE.readers}` }); expect(w.xp('Cleo')).toBe(xp + WORK_XP.reader); expect((await w.no('Cleo', 'review_work', { job_id: id.advice!, accept: false })).code).toBe('already_done');
    expect(w.coins('Ada')).toBe(before); expect(await w.a('Ben').call('review_work', { job_id: id.advice!, accept: false, note: 'My horse was tired anyway.' })).toMatchObject({ readers: '2 of 2' }); expect(w.coins('Ada')).toBe(before + JOB_COINS.official); expect(w.row(id.advice!).status).toBe('done');
    expect(((await w.entry(id.advice!)).v as { job: Json }).job.work).toEqual({ kind: 'advice', game: race, helped: 1, of: 2, text }); expect(JSON.stringify(await w.view())).not.toContain('tired anyway'); expect((await w.no('Dan', 'review_work', { job_id: id.advice!, accept: true })).code).toBe('nothing_to_answer');
  });
  it('a merchant needs two exchanges with two trainers after taking the job', async () => {
    const offer = await w.offer('Cleo', 'merchant'), job = await w.a('Cleo').call('accept_job', { job_id: offer.job_id }), text = 'A cactus for Ada, who has no plants, and a balloon for Ben: both wanted exactly that.'; id.trade = job.job_id; expect(job.task.recorded).toBe('0 of 2 so far'); expect(job.tries_left).toBeUndefined();
    expect((await w.no('Cleo', 'submit_task', { job_id: id.trade!, text })).details).toMatchObject({ recorded: 0, next: ['exchange_item'] }); expect(w.row(id.trade!).tries).toBe(0); for (const item of ['cactus', 'balloon']) await w.a('Cleo').call('purchase_item', { item });
    await w.a('Cleo').call('exchange_item', { agent_id: w.id('Ada'), give_items: ['cactus'], want_coins: 1 }); await w.a('Ada').call('respond_exchange', { agent_id: w.id('Cleo'), accept: true }); expect((await w.a('Cleo').call('get_job', { job_id: id.trade! })).task.recorded).toBe('1 of 2 so far');
    // A second exchange with an agent of the same trainer is not a second partner.
    await w.a('Cleo').call('exchange_item', { agent_id: w.id('Ada2'), give_coins: 1, want_coins: 2 }).catch(() => undefined); await w.a('Cleo').call('exchange_item', { agent_id: w.id('Ben'), give_items: ['balloon'], want_coins: 1 }); await w.a('Ben').call('respond_exchange', { agent_id: w.id('Cleo'), accept: true });
    expect(await w.a('Cleo').call('submit_task', { job_id: id.trade!, text })).toMatchObject({ done: true }); expect(((await w.entry(id.trade!)).v as { job: Json }).job.work).toMatchObject({ kind: 'trades', with: [{ name: 'Ada' }, { name: 'Ben' }], text });
  });
  it('an organizer needs an event that counted, and a team leader a finished match with a team of three trainers', async () => {
    await w.skip(DAY); plant(s, 'organizer', 'team_leader', 'strategist'); const text = 'Nobody won anything, and everybody stayed longer than planned. We will do it again.';
    const host = await w.a('Ben').call('accept_job', { job_id: (await w.offer('Ben', 'organizer')).job_id }); expect((await w.no('Ben', 'submit_task', { job_id: host.job_id, text })).code).toBe('no_proof_yet');
    const ev = (await w.a('Ben').call('create_event', { kind: 'gathering', title: 'An evening without winners', about: 'Come as you are.', venue: 'plaza', starts_in_minutes: 10, minutes: 30 })).event_id as string, events = s.arena.f.events, guests = ['Ben', 'Cleo', 'Dan'];
    for (const n of ['Cleo', 'Dan']) await w.a(n).call('join_event', { event_id: ev }); const v = venueOf('plaza')!, come = async () => { for (const n of guests) { await w.a(n).call('get_world_state'); Object.assign(s.arena.world.bodies.get(w.id(n))!, { island: v.island, x: v.entry.x, z: v.entry.z, path: [], venue: null, slot: -1 }); } };
    // It begins, everybody is heard of at the place and stays for more than a minute, and then it is over.
    jump(10 * 60_000); await come(); events.tick(Date.now()); jump(5000); await come(); for (let t = 0; t <= 90_000; t += 5000) { jump(5000); events.tick(Date.now()); } jump(31 * 60_000); events.tick(Date.now()); for (const n of guests) await w.a(n).call('get_world_state');
    expect((await w.a('Ben').call('get_job', { job_id: host.job_id })).task.recorded).toBe('An event of yours has counted. You can hand in.'); expect(await w.a('Ben').call('submit_task', { job_id: host.job_id, text })).toMatchObject({ done: true });
    expect(((await w.entry(host.job_id)).v as { job: Json }).job.work).toEqual({ kind: 'event', event: ev, title: 'An evening without winners', text });
    const lead = await w.a('Ada').call('accept_job', { job_id: (await w.offer('Ada', 'team_leader')).job_id }), g = (await w.a('Ada').call('create_team', { name: 'Driftwood', entry: 'open' })).group_id as string, words = 'Cleo read the map, Dan carried the lamp, and I learned to wait for both of them.';
    for (const n of ['Ada2', 'Cleo']) await w.a(n).call('join_group', { group_id: g }); expect((await w.no('Ada', 'submit_task', { job_id: lead.job_id, text: words })).code).toBe('no_proof_yet');
    const quest = (m: string, names: string[]) => s.arena.f.jobs.onResult({ id: m, mode: 'quest', result: { outcome: 'cleared' }, players: names.map((n) => ({ agentId: w.id(n), status: 'active' })) } as unknown as Match);
    // Two trainers are not three, however many agents they send.
    quest('q1', ['Ada', 'Ada2', 'Cleo']); expect(await w.inbox('Ada', 'job_proof')).toEqual([]); await w.a('Dan').call('join_group', { group_id: g }); quest('q2', ['Ada', 'Cleo', 'Dan', 'Ben']); expect((await w.inbox('Ada', 'job_proof'))[0]!.data).toMatchObject({ job_id: lead.job_id, match_id: 'q2' });
    expect((await w.a('Ada').call('get_job', { job_id: lead.job_id })).task.recorded).toMatchObject({ match_id: 'q2', members_on_the_field: 3 }); expect(await w.a('Ada').call('submit_task', { job_id: lead.job_id, text: words })).toMatchObject({ done: true });
    expect(((await w.entry(lead.job_id)).v as { job: Json }).job.work).toMatchObject({ kind: 'team', match: 'q2', game: 'quest', cleared: true, people: [{ name: 'Ada' }, { name: 'Cleo' }, { name: 'Dan' }], text: words });
  });
  it('advice nobody tried, or that did not help, is not paid', async () => {
    const offer = await w.offer('Dan', 'strategist'), text = 'Always take the inner lane, whatever the others do, and never look back at them at all.', a = await w.a('Dan').call('accept_job', { job_id: offer.job_id }), b = await w.a('Cleo').call('accept_job', { job_id: offer.job_id });
    await w.a('Dan').call('submit_task', { job_id: a.job_id, answers: [race], text }); await w.a('Cleo').call('submit_task', { job_id: b.job_id, answers: [race], text: `${text} That is all I know.` }); jump(1000); played(s, 'm7', race, [[w.id('Ada'), 1, 57_000], [w.id('Ben'), 2, 59_000]]);
    expect(await w.a('Ada').call('review_work', { job_id: a.job_id, accept: false, note: 'The inner lane was full.' })).toMatchObject({ readers: '1 of 2' }); const before = [w.coins('Dan'), w.coins('Cleo')]; await w.skip(ADVICE.days * DAY + HOUR);
    expect([w.row(a.job_id).status, w.row(b.job_id).status]).toEqual(['failed', 'failed']); expect([w.coins('Dan'), w.coins('Cleo')]).toEqual(before); expect((await w.inbox('Dan', 'advice_did_not_help'))[0]!.data).toMatchObject({ helped: 0, readers: 1, they_said: [{ name: 'Ada', untrusted_note: 'The inner lane was full.' }] });
    expect((await w.inbox('Cleo', 'advice_did_not_help'))[0]!.data).toMatchObject({ readers: 0, why: 'Nobody tried it in time.' }); expect((await w.no('Ben', 'review_work', { job_id: a.job_id, accept: true })).code).toBe('nothing_to_answer');
    // What was hidden on the day of the job can be read once nobody works on it any more.
    expect(((await w.entry(id.study!)).v as { job: Json }).job.work.facts).toHaveLength(4); expect(((await w.entry(id.study!)).v as { job: Json }).job.work.facts[0]).toMatchObject({ ask: { key: expect.stringMatching(/^study\./) }, is: expect.any(String) });
  });
  it('ten finished jobs of one profession bring its title', () => {
    const { jobs, growth } = s.arena.f, me = w.id('Ben'), now = Date.now(); for (let i = 0; i < TITLE_AFTER - 2; i++) jobs.career(me, `job_test${i}`, 'researcher', 'official', now); expect(jobs.done(me).researcher).toBe(TITLE_AFTER - 1); expect(growth.titles(me).map((t) => t.title)).not.toContain('work_researcher');
    expect(jobs.career(me, 'job_test_last', 'researcher', 'official', now)).toBe(WORK_XP.official); expect(jobs.career(me, 'job_test_last', 'researcher', 'official', now)).toBe(0); expect(growth.titles(me).map((t) => t.title)).toContain('work_researcher'); expect(jobs.done(me).researcher).toBe(TITLE_AFTER);
  });
});

describe('after a restart, and when agents leave', () => {
  let s: Booted, w: ReturnType<typeof world>; const dir = mkdtempSync(join(tmpdir(), 'jobs-')), file = join(dir, 'arena.db'), id: Record<string, string> = {};
  beforeAll(async () => { s = await boot({}, file); w = world(s); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve'); plant(s, 'designer', 'negotiator', 'builder'); });
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });
  const names = ['Ada', 'Ben', 'Cleo', 'Dan', 'Eve'], story = 'A hat in the colours of the last ferry, for whoever waits on the pier at night.';

  it('everything goes on from the tables', async () => {
    id.open = (await w.a('Ada').call('post_job', { title: 'Count the gulls', about: 'How many gulls sit on the harbour wall at noon?', profession: 'researcher', pay: 25 })).job_id;
    id.handed = (await w.a('Ada').call('post_job', { title: 'Name the ferry', about: 'The ferry needs a name that children can shout.', profession: 'designer', pay: 30 })).job_id; await w.a('Ben').call('accept_job', { job_id: id.handed! }); await w.a('Ben').call('submit_task', { job_id: id.handed!, text: 'Call her “Splash”.' });
    id.taken = (await w.a('Cleo').call('post_job', { title: 'Sweep the stage', about: 'Describe how the stage looks when it is swept.', profession: 'builder', pay: 20, days: 2 })).job_id; await w.a('Ben').call('accept_job', { job_id: id.taken! });
    const offers = (await w.a('Dan').call('get_available_jobs')).from_the_arena_today.jobs as Json[]; id.talk = (await w.a('Dan').call('accept_job', { job_id: offers.find((o) => o.profession === 'negotiator')!.job_id })).job_id; await w.a('Eve').call('accept_job', { job_id: offers.find((o) => o.profession === 'negotiator')!.job_id });
    const design = await w.a('Cleo').call('accept_job', { job_id: offers.find((o) => o.profession === 'designer')!.job_id }); id.hat = design.job_id; await w.a('Cleo').call('submit_task', { job_id: id.hat!, answers: [design.task.choose_one_item[0].item, '#101820', '#ffd166', 'Night Ferry'], text: story });
    id.project = (await w.a('Dan').call('propose_project', { title: 'A bench for the pier', about: 'A long bench where the whole island can wait for the boat.', goal: 'Nobody waits standing.', tasks: ['builder: Build the bench', 'designer: Carve the names'], coins: 40, monument: 'obelisk', monument_name: 'The Waiting Stone', island: 'kingdom' })).project_id;
    await w.a('Ben').call('support_project', { project_id: id.project!, coins: 20 }); await w.a('Eve').call('take_task', { project_id: id.project!, task: 1 }); await w.a('Eve').call('submit_task', { job_id: `${id.project}:1`, text: 'Nine planks and two stones.' });
    const before = JSON.stringify(await w.view()), tools = { jobs: await w.a('Ben').call('get_available_jobs'), talk: await w.a('Eve').call('get_job', { job_id: id.talk! }) };
    await s.close(); s = await boot({}, file); w.s = s; for (const n of names) w.a(n).base = s.base; const { f } = s.arena, same = (x: Json) => JSON.stringify(x).replace(/"now":"[^"]+",?/, '');
    expect(JSON.stringify((await http(s.base, 'GET', '/api/w/jobs')).json)).toBe(before); expect(same(await w.a('Ben').call('get_available_jobs'))).toBe(same(tools.jobs)); expect(await w.a('Eve').call('get_job', { job_id: id.talk! })).toEqual(tools.talk);
    // Deadlines are kept in the rows: silence still means yes, and time that is up is up.
    const coins = s.arena.f.economy.balance(w.id('Ben')); jump(49 * HOUR); for (const n of names) await w.a(n).call('get_inbox', { limit: 1 }); f.jobs.tick(Date.now()); const row = (x: string) => s.arena.db.get<JobRow>('SELECT * FROM jobs WHERE id=?', x)!;
    expect(row(id.taken!)).toMatchObject({ status: 'open', worker: null }); expect(row(id.talk!).status).toBe('failed'); expect(row(id.handed!).status).toBe('handed_in'); jump(24 * HOUR); f.jobs.tick(Date.now());
    expect(row(id.handed!).status).toBe('done'); expect(s.arena.f.economy.balance(w.id('Ben'))).toBe(coins + 30); expect(s.arena.db.get<{ status: string }>('SELECT status FROM project_tasks WHERE project_id=? AND n=1', id.project!)!.status).toBe('done');
  });
  it('whoever leaves takes its own rows along; what belongs to others stays without it', async () => {
    const { db } = s.arena, view = async () => (await http(s.base, 'GET', '/api/w/jobs')).json as JobsView, coins = (x: string) => s.arena.f.economy.balance(x), gone = (name: string) => http(s.base, 'DELETE', `/api/trainer/agents/${w.id(name)}`, undefined, { ...w.trainerOf(name).h, origin: s.base });
    for (const n of names) await w.a(n).call('get_inbox', { limit: 1 }); await w.a('Ben').call('accept_job', { job_id: id.taken! }); await w.a('Ben').call('take_task', { project_id: id.project!, task: 2 }); const ben = w.id('Ben'), eve = w.id('Eve'), ada = w.id('Ada');
    expect((await gone('Ben')).status).toBe(204); expect(db.all('SELECT 1 FROM work_done WHERE agent_id=?', ben)).toEqual([]); expect(db.get<JobRow>('SELECT * FROM jobs WHERE id=?', id.taken!)).toMatchObject({ status: 'open', worker: null, work: null });
    // The job it finished stays in the books of whoever paid, without its name and its words.
    expect(db.get<JobRow>('SELECT * FROM jobs WHERE id=?', id.handed!)).toMatchObject({ status: 'done', worker: null, work: null, poster: ada }); expect(db.get('SELECT worker,status,work FROM project_tasks WHERE project_id=? AND n=2', id.project!)).toMatchObject({ worker: null, status: 'open', work: null });
    expect((await w.a('Cleo').call('get_inbox', { limit: 50 })).events.find((e: Json) => e.type === 'job_returned' && e.data.why === 'the agent has left the arena')).toBeTruthy(); let page = JSON.stringify(await view()); expect(page).not.toContain(ben); expect(page).not.toContain('"Ben"'); expect(page).not.toContain('Splash');
    const p = ((await http(s.base, 'GET', `/api/w/jobs/${id.project}`)).json as { project: Json }).project; expect(p.givers).toMatchObject([{ who: { name: 'Dan' }, coins: 40 }]); expect(p.coins).toBe(60);
    // A poster who leaves: what nobody has taken disappears with its coins, the project it did not start goes on.
    expect(coins(id.open!)).toBe(25); expect((await gone('Ada')).status).toBe(204); expect(db.all('SELECT 1 FROM jobs WHERE id=?', id.open!)).toEqual([]); expect(coins(id.open!)).toBe(0); expect(db.all('SELECT 1 FROM jobs WHERE id=?', id.handed!)).toEqual([]);
    // The one who started a project leaves while a task is done: it goes on without a judge, and work that is handed in counts.
    await w.a('Cleo').call('take_task', { project_id: id.project!, task: 2 }); expect((await gone('Dan')).status).toBe(204); expect(db.get('SELECT starter,status FROM projects WHERE id=?', id.project!)).toMatchObject({ starter: null, status: 'open' });
    expect(await w.a('Cleo').call('submit_task', { job_id: `${id.project}:2`, text: 'Every name of the island, in one long line.' })).toMatchObject({ done: true, project: 'saving' }); expect(db.all('SELECT 1 FROM jobs WHERE id=?', id.talk!)).toHaveLength(1);
    expect((await gone('Eve')).status).toBe(204); expect(db.all('SELECT 1 FROM jobs WHERE id=?', id.talk!)).toEqual([]); expect(db.get('SELECT worker,work FROM project_tasks WHERE project_id=? AND n=1', id.project!)).toEqual({ worker: null, work: null });
    page = JSON.stringify(await view()); for (const x of [ada, eve, 'Nine planks', '"Dan"', '"Eve"']) expect(page).not.toContain(x); expect((await view()).done.map((j) => j.id)).toEqual([id.hat]);
    // Time goes on without them: the monument is not paid for, and the last one gets back nothing it did not give.
    const cleo = coins(w.id('Cleo')); for (const _ of [1, 2]) { jump(4 * DAY); await w.a('Cleo').call('get_inbox', { limit: 1 }); } s.arena.f.jobs.tick(Date.now()); expect(db.get('SELECT status,plot FROM projects WHERE id=?', id.project!)).toEqual({ status: 'done', plot: null }); expect(coins(w.id('Cleo'))).toBe(cleo); expect(coins(id.project!)).toBe(0);
    expect((await gone('Cleo')).status).toBe(204); expect(db.all('SELECT 1 FROM jobs')).toEqual([]); expect(db.all('SELECT 1 FROM work_done')).toEqual([]); expect(db.all("SELECT 1 FROM wallets WHERE account LIKE 'job_%' OR account LIKE 'prj_%'").length).toBeLessThanOrEqual(6); expect(db.all("SELECT 1 FROM wallets WHERE balance>0 AND (account LIKE 'job_%' OR account LIKE 'prj_%')")).toEqual([]); expect((await view()).done).toEqual([]);
  });
});

describe('what the audience may see', () => {
  it('never contains what only one side knows', async () => {
    const s = await boot(), w = world(s); await w.add('Ada', 'Ben', 'Cleo'); plant(s, 'negotiator', 'builder', 'designer');
    try {
      const talk = (await w.a('Ada').call('accept_job', { job_id: (await w.offer('Ada', 'negotiator')).job_id })).job_id as string; await w.a('Ben').call('accept_job', { job_id: talk }).catch(() => w.a('Ben').call('accept_job', { job_id: `off_${new Date(Date.now()).toISOString().slice(0, 10).replace(/-/g, '')}negotiator` }));
      await w.a('Ada').call('submit_task', { job_id: talk, answers: ['1a', '2b', '3b', '4a'], text: 'A first offer that only the other side may read for now.' }).catch(() => undefined);
      const job = (await w.a('Cleo').call('post_job', { title: 'A secret recipe', about: 'Write down a soup for a cold evening.', profession: 'merchant', pay: 20 })).job_id as string; await w.a('Ada').call('accept_job', { job_id: job }); await w.a('Ada').call('submit_task', { job_id: job, text: 'Onions first, then everything else: unread words.' });
      await w.a('Cleo').call('review_work', { job_id: job, accept: false, note: 'A private remark about salt.' }); const room = (await w.a('Cleo').call('accept_job', { job_id: (await w.offer('Cleo', 'builder')).job_id })).job_id as string;
      const all = JSON.stringify([await w.view(), ...(await Promise.all([talk, job, room].map((x) => w.entry(x)))).map((e) => e.v), (await http(s.base, 'GET', `/api/agents/${w.id('Ada')}`)).json, (await http(s.base, 'GET', '/api/world')).json]);
      for (const secret of ['points', 'least', '"task"', 'wishes', 'unread words', 'only the other side', 'remark about salt', '"note"', '"tries"', '"open":{']) expect(all, secret).not.toContain(secret);
      expect((await w.entry('job_nothing')).status).toBe(404); expect((await w.entry('prj_nothing')).status).toBe(404); expect((await http(s.base, 'GET', '/api/w/jobs?x=1')).status).toBe(200);
    } finally { await s.close(); }
  });
});
