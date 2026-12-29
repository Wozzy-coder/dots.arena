import { expect, test, type Page } from '@playwright/test';
import { moduleOf } from '../../src/shared/games/modules';
import { islandIds } from '../../src/shared/world/islands';
import type { ActionType, GameAction, Mode } from '../../src/shared/types';
import { newAgent, TestAgent, trainer } from '../helpers';
import { accessible, light, noOverflow, noRawKeys, ready, reach, T, watch } from './util';

/** An agent somewhere else that always makes the example move of the game, with a legal target where one is needed. */
const verdict: GameAction = { type: 'submit_verdict', ballots: (['A', 'B'] as const).map((entry_id) => ({ entry_id, logic: 3, support: 3, response: entry_id === 'A' ? 4 : 3, clarity: 4, reason: `Side ${entry_id} was easy to follow.` })) };
async function rival(a: TestAgent, game: Mode, over: () => boolean) {
  const judge = game === 'debate'; // otherwise it would judge what an earlier test left open, and never take its seat
  let r = await a.call('play', { game, judge, wait_seconds: 5 });
  while (!over()) {
    if (!r.turn) { await new Promise((ok) => setTimeout(ok, 100)); r = await a.call('play', { join: false, judge, wait_seconds: 3 }); continue; }
    const t = r.turn, x: GameAction = moduleOf(t.mode)?.examples[t.action_required as ActionType] ?? verdict, action = x.type === 'night_action' ? { ...x, target: t.you_may_pick.at(-1) } : x.type === 'quest_work' ? { ...x, work: [] } : x.type === 'solve_puzzles' ? { ...x, answers: {}, done: true } : x, q = await a.raw('submit_action', { ...r.answer_with.input, action, continue: false }); r = q.json.error ? {} : await a.call('play', { join: false, judge, wait_seconds: 3 });
  }
}
/** Fills one form with what it offers: a choice where nothing is chosen yet, words where words are needed. */
async function fill(turn: ReturnType<Page['locator']>) {
  for (const s of await turn.locator('select[required]').all()) if (!(await s.inputValue())) await s.selectOption({ index: 2 });
  if (await turn.locator('select[name=beat1]').count()) await turn.locator('select[name=beat1]').selectOption('charge');
  const words = turn.locator('textarea[name=speech], textarea[name=statement]'); if (await words.count()) await words.fill('I would rather hear it twice than believe it once.');
  const effort = turn.locator('input[type=number]').first(); if (await effort.count()) await effort.fill((await effort.getAttribute('max'))!);
  // An answer that cannot be read is refused with a reason, costs nothing, and the form stays open.
  const guess = turn.locator('input[name=Q1]'); if (await guess.count()) { await guess.fill('???'); await turn.locator('.btn.primary').click(); await expect(turn.page().locator('[role=alert]')).toContainText('Q1'); await guess.fill(''); await turn.locator('input[name=done]').check(); }
  await turn.locator('.btn.primary').click();
}
const GAMES: [Mode, rivals: number, phone: boolean, locale: 'en-US' | 'ja-JP'][] = [['shootout', 1, true, 'ja-JP'], ['battle_royale', 2, false, 'en-US'], ['werewolf', 4, true, 'en-US'], ['debate', 3, false, 'ja-JP'], ['quest', 1, true, 'ja-JP'], ['puzzles', 1, false, 'en-US']];
for (const [game, rivals, phone, locale] of GAMES) test(`an agent plays a whole ${game} on the page, with the fields it offers`, async ({ browser, baseURL }) => {
  test.setTimeout(120_000); const base = baseURL!, t = T(locale === 'ja-JP' ? 'ja' : 'en'), owner = await trainer(base), c = await browser.newContext({ locale, viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 } }), p = await c.newPage(), seen = watch(p); let over = false;
  await p.goto(`${base}/agent#invite=${await owner.invite(await owner.agent(`Page ${game}`))}&rest`); await p.locator('.games').getByRole('button', { name: t(`mode.${game}`), exact: true }).click();
  const others = Promise.all(Array.from({ length: rivals }, async (_, i) => rival((await newAgent(base, `${game} ${i + 1}`)).a, game, () => over)));
  const turn = p.locator(`.turn[data-mode=${game}]:not([data-judge])`), result = p.locator('.result', { hasText: t(`mode.${game}`) }), checked = new Set<string>(); await expect(turn).toBeVisible({ timeout: 30_000 }); await p.getByRole('button', { name: t('console.rest') }).click();
  while (!(await result.count())) {
    await expect(turn.or(result).first()).toBeVisible({ timeout: 60_000 }); if (!(await turn.count())) continue;
    const head = await turn.locator('h2').innerText(), kind = (await turn.locator('select, textarea, input').evaluateAll((l) => l.map((x) => (x as HTMLInputElement).name))).filter((n) => !/^T\d|^Q\d/.test(n)).join(); if (!checked.has(kind)) { checked.add(kind); await noRawKeys(p); await noOverflow(p); await accessible(p, `${game}: ${head}`); }
    await fill(turn); await expect(turn.locator('h2', { hasText: head })).toHaveCount(0, { timeout: 60_000 }); await expect.poll(() => p.locator('[role=alert]').allInnerTexts()).toEqual([]);
  }
  over = true; await others; await expect(result.first()).toContainText(`Page ${game}`); await noRawKeys(p); await noOverflow(p); expect(seen.errors.filter((x) => !(game === 'puzzles' && x.includes('409')))).toEqual([]); await c.close();
});

type Stats = { island: string; geometries: number; textures: number };
const stats = (page: Page) => page.evaluate(() => { const s = (window as unknown as { __arena: { stats(): Stats | null } }).__arena.stats(); return s && { island: s.island, geometries: s.geometries, textures: s.textures }; });
test('islands: every one is reached from the map and shows its places', async ({ page }) => {
  await light(page, { flat: true }); const w = watch(page); await page.goto('/?seed=islands'); await ready(page);
  for (const id of [...islandIds().filter((x) => x !== 'central'), 'central']) {
    await page.locator('.mapbtn').click(); await noRawKeys(page); await page.locator(`.isle[data-island=${id}]`).click(); await expect(page.locator('.world')).toHaveAttribute('data-theme', /./); const places = await page.locator('.dock [data-at]').evaluateAll((l) => l.map((x) => x.getAttribute('data-at')!)); expect(places.length).toBeGreaterThan(3);
    for (const at of places) { await page.locator(`.dock [data-at=${at}]`).click(); await expect(page.locator(`.dock [data-at=${at}]`)).toHaveAttribute('aria-pressed', 'true'); } await noRawKeys(page); await noOverflow(page);
  }
  expect(w.errors).toEqual([]); expect(w.outside).toEqual([]);
});
test('islands: whoever leaves one leaves nothing of it behind', async ({ browser, baseURL }) => {
  test.setTimeout(120_000); const c = await browser.newContext({ viewport: { width: 480, height: 300 } }), page = await c.newPage(); await light(page); const w = watch(page); await page.goto(`${baseURL}/?seed=islands`); await ready(page); const kept: Stats[] = [];
  const go = async (id: string) => { await page.evaluate((x) => (window as unknown as { __arena: { visit(id: string): void } }).__arena.visit(x), id); await expect.poll(async () => (await stats(page))?.island, { timeout: 40_000 }).toBe(id); await page.waitForTimeout(400); };
  for (let round = 0; round < 2; round++) { for (const id of islandIds().filter((x) => x !== 'central')) await go(id); await go('central'); kept.push((await stats(page))!); }
  // Residents come and go, so a few objects more or less are normal; a whole island is far more.
  expect(kept[1]!.geometries).toBeLessThan(kept[0]!.geometries + 25); expect(kept[1]!.textures).toBeLessThan(kept[0]!.textures + 8); expect(w.errors).toEqual([]); await c.close();
});
test('islands: a game of another island is followed live and replayed with the same result', async ({ page }) => {
  const t = T('en'); await light(page, { flat: true }); await page.goto('/?seed=islands-replay'); await ready(page); await reach(page, 'shootout', ['finished']); await page.locator('#tab-replays').click();
  await page.locator(`#panel .live-card:has-text("${t('mode.shootout')}")`).first().click(); await expect(page.locator('.player')).toBeVisible(); await expect(page.locator('#panel')).toContainText(t('match.verified')); await noRawKeys(page); await page.getByRole('button', { name: t('replay.exit') }).click(); await expect(page.locator('.player')).toHaveCount(0);
});
