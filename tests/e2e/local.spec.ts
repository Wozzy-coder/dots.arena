import { expect, test } from '@playwright/test';
import { accessible, camera, light, noOverflow, noRawKeys, reach, ready, skip, T, watch, world } from './util';

for (const [l, locale] of [['en', 'en-US'], ['ja', 'ja-JP']] as const) test.describe(`local demo (${l})`, () => {
  test.use({ locale }); const t = T(l);
  test('starts at once without an account, shows its label, and keeps running while cameras change', async ({ page }) => {
    // Once in 3D and once on the flat map, which draws the same data.
    const flat = l === 'ja'; await light(page, { flat }); const w = watch(page); await page.goto('/?world=demo'); await ready(page);
    await expect(page.locator('html')).toHaveAttribute('lang', l); await expect(page.locator('.prov')).toHaveText(t('prov.LOCAL_SIMULATION'));
    await page.locator('.prov').click(); await expect(page.locator('.about')).toHaveText(t('prov.LOCAL_SIMULATION.long')); await page.locator('.prov').click();
    await expect.poll(async () => (await world(page))?.agents.length).toBe(12); await expect.poll(async () => { await skip(page, 1000); return new Set((await world(page))!.matches.filter((m) => m.phase !== 'lobby').map((m) => m.mode)).size; }, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
    const before = (await world(page))!, dock = page.locator('.dock button'); expect(before.mode).toBe('LOCAL_SIMULATION');
    const press = async (b: ReturnType<typeof page.locator>) => { await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'true'); await page.waitForTimeout(300); }, sights = await dock.evaluateAll((all) => all.map((x) => x.getAttribute('data-at')).filter((x) => x)); expect(sights).toEqual(expect.arrayContaining(['home', 'plaza', 'stage', 'maze', 'garden', 'racecourse', 'market', 'homes']));
    for (const at of sights) await press(page.locator(`.dock [data-at=${at}]`)); if (flat) await expect(page.locator('.dock .ride')).toBeDisabled(); else await press(page.locator('.dock .ride')); await press(page.locator('.dock .above')); await page.locator('.dock .above').click(); await page.locator('.dock [data-at=home]').click();
    const after = (await world(page))!; expect(after.time).toBeGreaterThan(before.time + 2000); for (const m of before.matches.filter((x) => x.phase !== 'lobby' && x.phase !== 'finished')) expect(after.matches.some((x) => x.id === m.id || (x.mode === m.mode && x.createdAt > m.createdAt))).toBe(true); // still on, or over and followed by the next one
    for (const k of ['residents', 'ranking', 'replays', 'mine', 'live']) { await page.locator(`#tab-${k}`).click(); await page.waitForTimeout(150); await noRawKeys(page); }
    await page.locator('#tab-residents').click(); await page.locator('.people button').first().click(); await expect(page.locator('.agent .stamp')).toHaveText(t('identity.simulated')); await noRawKeys(page);
    await noOverflow(page); expect(w.errors).toEqual([]); expect(w.outside).toEqual([]);
  });
  test('a finished match can be replayed and gives the same result', async ({ page }) => {
    await light(page, { flat: true }); await page.goto('/?seed=replay'); await ready(page); await reach(page, 'maze_swap', ['finished']); await noRawKeys(page); await page.locator('#tab-replays').click();
    await expect(page.locator('#panel .plain button, #panel .live-card, #panel .people button').first()).toBeVisible({ timeout: 80_000 }); await page.locator('#panel .plain button, #panel .live-card, #panel .people button').first().click();
    await expect(page.locator('.player')).toBeVisible(); await expect(page.locator('#panel')).toContainText(t('match.verified')); const bar = page.locator('.player input'); if (await bar.count()) { await expect(bar).not.toHaveValue('0'); await page.locator('.player button').first().click(); await bar.fill('0'); await expect(bar).toHaveValue('0'); } await page.getByRole('button', { name: t('replay.exit') }).click(); await expect(page.locator('.player')).toHaveCount(0);
  });
  test('own resident: create, edit, leave, return, delete, and a hostile name', async ({ page }) => {
    await light(page, { persist: true, flat: true }); await page.goto('/?world=demo'); await ready(page); await page.locator('#tab-mine').click(); const name = page.locator('.editor input:not([type])'), evil = '<img src=x onerror=1>';
    await page.getByRole('button', { name: t('mine.enter') }).click(); await expect(name).toHaveAttribute('aria-invalid', 'true');
    await name.fill(evil); await page.getByRole('button', { name: t('mine.enter') }).click(); await expect(page.locator('.agent h2')).toHaveText(evil); expect(await page.locator('img[src="x"]').count()).toBe(0); expect((await world(page))!.agents.length).toBe(13);
    await page.reload(); await ready(page); expect((await world(page))!.agents.find((a) => a.id.startsWith('mine-'))?.name).toBe(evil); const id = (await world(page))!.agents.find((a) => a.id.startsWith('mine-'))!.id;
    await page.locator('#tab-mine').click(); await name.fill('Hana'); await page.locator('.face-opt').nth(3).click(); await page.getByRole('button', { name: t('mine.update') }).click(); await expect.poll(async () => (await world(page))!.agents.find((a) => a.id === id)?.name).toBe('Hana');
    await page.getByRole('button', { name: t('mine.leave') }).click(); await expect.poll(async () => (await world(page))!.agents.length).toBe(12); await page.reload(); await ready(page); expect((await world(page))!.agents.length).toBe(12);
    await page.locator('#tab-mine').click(); await page.getByRole('button', { name: t('mine.return') }).click(); await expect.poll(async () => (await world(page))!.agents.some((a) => a.id === id)).toBe(true);
    await page.getByRole('button', { name: t('mine.delete') }).click(); await page.locator('.confirm .btn').first().click(); await expect.poll(async () => (await world(page))!.agents.length).toBe(12); await page.reload(); await ready(page); expect((await world(page))!.agents.length).toBe(12);
  });
});

test('views: around, right behind, and through the eyes of somebody who is playing', async ({ page }) => {
  const t = T('en'), views = page.locator('.views button'), ride = page.locator('.dock .ride'); await light(page); const w = watch(page); await page.goto('/?seed=views'); await ready(page); await reach(page, 'maze_sprint', ['running', 'showcase']); await page.locator('.dock [data-at=maze]').click(); await ride.click();
  const who = /^agent:(.+)$/.exec((await camera(page))!)![1]!; expect((await world(page))!.matches.find((m) => m.mode === 'maze_sprint')!.players.map((p) => p.agentId)).toContain(who); await expect(views).toHaveText([t('cam.look.orbit'), t('cam.look.behind'), t('cam.look.eyes')]); await expect(views.nth(1)).toHaveAttribute('aria-pressed', 'true');
  for (const i of [2, 0, 1]) { await views.nth(i).click(); await expect(views.nth(i)).toHaveAttribute('aria-pressed', 'true'); await page.waitForTimeout(400); }
  // Pressing the button again lets go.
  await ride.click(); await expect(views).toHaveCount(0); expect(await camera(page)).toBe('home'); expect(w.errors).toEqual([]);
});
test('nothing is saved unless the visitor opts in', async ({ page }) => {
  await light(page, { flat: true }); await page.goto('/?world=demo'); await ready(page); await page.locator('#tab-mine').click(); await page.locator('.editor input:not([type])').fill('Brief'); await page.getByRole('button', { name: 'Enter the island' }).click(); await expect.poll(async () => (await world(page))!.agents.length).toBe(13);
  expect(await page.evaluate(() => localStorage.getItem('dots-arena:local'))).toBeNull(); await page.reload(); await ready(page); expect((await world(page))!.agents.length).toBe(12);
});
test('damaged saves and blocked storage do not stop the demo', async ({ page, browser }) => {
  await light(page, { persist: true, flat: true }); await page.addInitScript(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('dots-arena:local', '{"v":1,"mine":{"id":"<script>"}}'); } }); await page.goto('/?world=demo'); await ready(page); expect((await world(page))!.agents.length).toBe(12); await expect(page.locator('.toasts')).toContainText(T('en')('settings.recovered'));
  const c = await browser.newContext({ locale: 'en-US' }), p = await c.newPage(); await p.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } })); await p.goto('/?world=demo'); await ready(p); await expect.poll(async () => (await world(p))?.agents.length).toBe(12); await c.close();
});
test('language: detection, fallback, switch and memory', async ({ page, browser }) => {
  const c = await browser.newContext({ locale: 'fr-FR' }), p = await c.newPage(); await light(p, { flat: true }); await p.goto('/?world=demo'); await ready(p); await expect(p.locator('html')).toHaveAttribute('lang', 'en'); await c.close();
  await light(page, { flat: true }); await page.goto('/?world=demo'); await ready(page); await page.locator('.lang button').first().click(); await expect(page.locator('html')).toHaveAttribute('lang', 'ja'); await expect(page.locator('#tab-live')).toHaveText(T('ja')('nav.live')); await page.reload(); await ready(page); await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await page.goto('/trainer'); await expect(page.getByRole('heading', { level: 1 })).toHaveText(T('ja')('trainer.signup'));
});
test('works without WebGL and with reduced motion', async ({ browser }) => {
  const c = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce', viewport: { width: 1366, height: 768 } }), p = await c.newPage(), w = watch(p); await p.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) { return /webgl/.test(k) ? null : (g as (...x: unknown[]) => unknown).call(this, k, ...a); } as typeof g; });
  await p.goto('/?world=demo'); await expect(p.locator('.scene')).toHaveAttribute('data-engine', '2d'); await expect(p.locator('.toasts')).toContainText(T('en')('webgl.fallback')); await expect.poll(async () => (await world(p))!.matches.length).toBeGreaterThan(0); await p.locator('.dock [data-at=maze]').click(); await p.waitForTimeout(800); await p.screenshot({ path: 'test-results/map2d.png' }); expect(w.errors).toEqual([]); await c.close();
});
test('phone layout: dock, sheet, own resident', async ({ browser }) => {
  for (const locale of ['ja-JP', 'en-US']) {
    const c = await browser.newContext({ locale, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), p = await c.newPage(); await light(p); await p.goto('/?world=demo'); await ready(p); await expect(p.locator('#panel')).toBeHidden(); await p.locator('.dock [data-at=stage]').click(); await p.getByRole('button', { name: T(locale === 'ja-JP' ? 'ja' : 'en')('ui.panel') }).click(); await expect(p.locator('#panel')).toBeVisible(); await noOverflow(p);
    await p.locator('#tab-mine').click(); await expect(p.locator('.editor')).toBeVisible(); await noOverflow(p); await c.close();
  }
});
test('no serious accessibility violations', async ({ page }) => {
  await light(page, { flat: true }); for (const path of ['/?world=demo', '/trainer', '/agent']) { await page.goto(path); if (path === '/?world=demo') await ready(page); else await expect(page.locator('h1')).toBeVisible(); for (const tab of path === '/?world=demo' ? ['live', 'residents', 'mine'] : ['']) { if (tab) { await page.locator(`#tab-${tab}`).click(); await page.waitForTimeout(300); } await accessible(page, `${path}${tab}`); } }
});

test('the front page is the real island and offers no demo', async ({ page }) => {
  await light(page, { flat: true, persist: true }); await page.addInitScript(() => localStorage.setItem('dots-arena:local', '{"v":1,"kept":true}'));
  for (const path of ['/', '/?world=online']) { await page.goto(path); await ready(page); await expect(page.locator('.prov')).toHaveText(T('en')('prov.EXTERNAL_LIVE')); await expect(page.locator('#tab-mine')).toHaveCount(0); await expect(page.locator('body')).not.toContainText(/demo island/i); }
  expect(await page.evaluate(() => localStorage.getItem('dots-arena:local'))).toBe('{"v":1,"kept":true}');
});
