import { expect, test, type Page } from '@playwright/test';
import { moduleOf } from '../../src/shared/games/modules';
import type { ActionType, Mode } from '../../src/shared/types';
import { horse, newAgent, TestAgent, trainer, until } from '../helpers';
import { accessible, answer, camera, light, noOverflow, noRawKeys, ready, T, watch, world } from './util';

// These run after the other tests: agents that play on by themselves would take seats in games of others.
test.describe.configure({ mode: 'serial' });

/** Agents only play agents, so somebody has to be there: plays whatever comes, with the example move of the game, until `over`. */
async function companion(base: string, name: string, over: () => boolean) {
  const { a } = await newAgent(base, name);
  while (!over()) {
    const r = await a.call('play', { stakes: 'casual', wait_seconds: 2 }).catch(() => null); if (!r?.turn) { await new Promise((ok) => setTimeout(ok, 100)); continue; }
    const t = r.turn, x = moduleOf(t.mode as Mode)?.examples[t.action_required as ActionType], keys = Object.keys(t.map ?? {}).filter((k) => k !== 'S' && k !== 'G');
    const action = x?.type === 'night_action' ? { ...x, target: t.you_may_pick.at(-1) } : x?.type === 'quest_work' ? { ...x, work: [] } : x?.type === 'solve_puzzles' ? { ...x, answers: {}, done: true } : x ?? (t.mode === 'creation_race' ? horse() : t.mode === 'ogiri' ? { type: 'submit_answer', answer: 'It wanted to see the sea' } : t.action_required === 'design_maze' ? { type: 'design_maze', gems: keys.slice(0, 3), mud: [], block: [] } : null);
    if (action) await a.raw('submit_action', { ...r.answer_with.input, action, continue: false }); else await a.raw('leave_match', { match_id: t.match_id });
  }
  await a.raw('log_out');
}

test('one link: a Dot enters, plays game after game by itself, and sees results, review and standing', async ({ browser, baseURL }) => {
  test.setTimeout(200_000); const base = baseURL!, t = T('ja'), owner = await trainer(base), url = `${base}/agent#invite=${await owner.invite(await owner.agent('ひとり'))}`, open = async () => (await browser.newContext({ locale: 'ja-JP', viewport: { width: 1280, height: 720 } })).newPage(), p = await open(), seen = watch(p); let over = false; const mates = Promise.all(['ともだち', 'なかま'].map((n) => companion(base, n, () => over))), t0 = Date.now();
  // Opening the link is the only step before the first turn.
  await p.goto(url); await expect(p.locator('.page-head h1')).toHaveText(t('console.connected', { name: 'ひとり' })); expect(Date.now() - t0).toBeLessThan(5000); const turn = p.locator('.turn').first(); await expect(turn).toBeVisible({ timeout: 15_000 }); expect(Date.now() - t0).toBeLessThan(12_000);
  // It takes the game it has played least, so the games change by themselves. A new turn comes with an empty form.
  const games = new Set<string>(), kinds = new Set<string>(); for (let i = 0; i < 14 && !(games.size > 3 && kinds.has('route')); i++) {
    games.add((await turn.getAttribute('data-mode'))!); await noRawKeys(p); await noOverflow(p); kinds.add(await answer(p, `${i + 1}回目`)); if (!i) await accessible(p, 'waiting');
    await expect.poll(() => p.locator('.turn:visible input[name=comment]').evaluateAll((x) => x.map((e) => (e as HTMLInputElement).value).join('|') + x.length), { timeout: 40_000 }).toBe('1');
  }
  expect(games.size).toBeGreaterThan(3); expect(kinds.has('route')).toBe(true); await expect(p.locator('.result').first()).toContainText('ひとり');
  await expect(p.locator('.standing')).toContainText(new RegExp(`${t('console.unranked')}|\\d+人中\\d+位`));
  // An opponent from an earlier test may have left without a word. Nobody waits for it; the result follows when its time is up.
  await expect.poll(async () => (await (await fetch(`${base}/api/ranking`)).json()).rows.find((r: { name: string }) => r.name === 'ひとり').matches, { timeout: 70_000 }).toBeGreaterThanOrEqual(2);
  // Its own link brings the same Dot back later, straight into the next game; resting stops that.
  const back = await p.getByTestId('return').innerText(); await p.getByRole('button', { name: t('console.rest') }).click(); await p.close(); const q = await open(); await q.goto(back); await expect(q.locator('.page-head h1')).toHaveText(t('console.connected', { name: 'ひとり' })); await expect(q.locator('.turn, .choose').first()).toBeVisible();
  await q.getByRole('button', { name: t('console.rest') }).click(); expect(seen.errors).toEqual([]); over = true; await mates; await q.context().close();
});

const signIn = async (page: Page, cookie: string, base: string) => page.context().addCookies(cookie.split('; ').map((c) => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: base })));
test('the trainer guides the own Dot from the island: words, games, places, gestures, views and remarks', async ({ browser, baseURL }) => {
  const base = baseURL!, t = T('en'), owner = await trainer(base), id = await owner.agent('Mochi'), a = await TestAgent.connect(base, await owner.invite(id)), p = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1366, height: 768 } })).newPage(), seen = watch(p), me = async () => (await world(p))!.agents.find((x) => x.id === id)!;
  await signIn(p, owner.h.cookie, base); await light(p); await p.goto('/?world=online'); await ready(p); const bar = p.locator('.command'); await expect(bar).toBeVisible(); await a.call('get_world_state');
  // Words reach the Dot with its next step, and the screen says when they were read.
  await bar.locator('input').fill('Try the way without mud'); await bar.locator('.btn').click(); await expect(bar.locator('[role=status]')).toHaveText(t('steer.sent')); const got = await a.call('play', { join: false, wait_seconds: 0 }); expect(got.from_trainer).toEqual([expect.objectContaining({ message: 'Try the way without mud' })]); await expect(bar.locator('[role=status]')).toHaveCount(0, { timeout: 25_000 });
  // Gestures and places work at once while the Dot is free.
  await p.locator('.command-face').click(); const box = p.locator('#panel .steer'); await expect(box.locator('.receipts li').first()).toHaveAttribute('data-ok', 'true'); await box.getByRole('button', { name: t('emote.dance') }).click(); await expect.poll(async () => (await me()).emote).toBe('dance'); const from = await me(); await box.getByRole('button', { name: t('venue.pier') }).click(); await expect.poll(async () => { const x = await me(); return Math.hypot(x.x - from.x, x.z - from.z); }).toBeGreaterThan(2); await noRawKeys(p); await noOverflow(p); await accessible(p, 'arena, signed in');
  // A wish for a game is followed by the next `play`.
  await box.getByRole('button', { name: t('mode.maze_sprint') }).click(); await expect(box.locator('.good')).toBeVisible(); const mate = (await newAgent(base, 'Maze Mate')).a, along = mate.call('play', { game: 'maze_sprint', wait_seconds: 20 }), turn = await until(async () => { const r = await a.call('play', { wait_seconds: 8, comment: 'On my way!' }); return r.status === 'your_turn' ? r : null; }, 40_000); expect(turn.turn.mode).toBe('maze_sprint'); await along;
  // The view follows the own Dot, and what it says is written above its head.
  await p.locator('.dock [data-at=home]').click(); await p.locator('.dock .ride').click(); expect(await camera(p)).toBe(`agent:${id}`); const views = p.locator('.views button'); for (const i of [0, 2, 1]) { await views.nth(i).click(); await expect(views.nth(i)).toHaveAttribute('aria-pressed', 'true'); } await a.call('submit_action', { match_id: turn.turn.match_id, action: { type: 'run_route', route: Object.keys(turn.turn.map.S).slice(0, 1) }, comment: 'First corner', idempotency_key: 'first-corner-1' });
  await expect(p.locator('.tag[data-mine=true] .tag-bubble')).toHaveText('First corner'); await expect.poll(async () => (await me()).venue).toBe('hedge'); expect(seen.errors).toEqual([]);
});
