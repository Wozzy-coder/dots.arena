import { expect, test, type Page } from '@playwright/test';
import type { Locale } from '../../src/shared/types';
import { accessible, camera, light, noOverflow, noRawKeys, reach, ready, T, watch } from './util';

type View = { x: number; z: number; theta?: number; r?: number };
const SIZES = [[390, 844, 'ja'], [844, 390, 'en'], [820, 1180, 'en'], [1180, 820, 'ja'], [1366, 768, 'en']] as const, ISLES = ['kingdom', 'battle', 'discovery'] as const;
const view = (page: Page) => page.evaluate(() => (window as unknown as { __arena: { stats(): { view: View } } }).__arena.stats().view);
/** How far the middle of the picture is from where it was. */
const away = async (page: Page, from: View) => { const v = await view(page); return Math.hypot(v.x - from.x, v.z - from.z); };

/** Controls that lie under another one, or that a finger would miss. What a list scrolled out of its box is not on the screen, and a button that stays at the foot of a form lies over it on purpose. */
const faults = (page: Page, touch: boolean) => page.evaluate((fingers) => {
  const found: string[] = [], name = (e: Element) => `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)}"`;
  for (const e of (document.querySelector('dialog[open]') ?? document).querySelectorAll('button, a[href], select, textarea, input, summary')) {
    const c = e.closest('label') ?? e, b = c.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2; if (!c.checkVisibility({ visibilityProperty: true }) || b.width < 2 || b.height < 2) continue;
    if (fingers && Math.min(b.width, b.height) < 39.5) found.push(`${Math.round(b.width)}x${Math.round(b.height)} ${name(c)}`);
    let seen = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight; for (let p = c.parentElement; p && seen; p = p.parentElement) if (getComputedStyle(p).overflow !== 'visible') { const o = p.getBoundingClientRect(); seen = x > o.left && x < o.right && y > o.top && y < o.bottom; }
    const top = seen ? document.elementFromPoint(x, y) : null; if (seen && !(top && (c.contains(top) || top.closest('.sticky')))) found.push(`${name(c)} lies under ${top ? name(top) : 'nothing'}`);
  }
  return found;
}, touch);

for (const [width, height, l] of SIZES) test(`everything can be reached at ${width}x${height} (${l})`, async ({ browser }) => {
  test.setTimeout(120_000);
  const t = T(l as Locale), touch = width !== 1366, c = await browser.newContext({ locale: l === 'ja' ? 'ja-JP' : 'en-US', viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) }), p = await c.newPage(), seen = watch(p), toggle = p.locator('.tools [aria-controls=panel]'), panel = p.locator('#panel');
  const look = async (where: string) => { await noOverflow(p); await expect.poll(() => faults(p, touch), { message: where }).toEqual([]); }, turn = async (on: boolean) => { if ((await panel.isVisible()) !== on) await toggle.click(); await expect(panel).toBeVisible({ visible: on }); };
  await light(p, { flat: true, auto: false }); await p.goto('/?seed=layout'); await ready(p); await turn(false); await look('central, closed'); await turn(true); await look('central, open');
  for (const k of ['residents', 'society', 'ranking', 'replays', 'mine', 'live']) { await p.locator(`#tab-${k}`).click(); await expect(p.getByRole('tab', { name: t(`nav.${k}`), exact: true })).toHaveAttribute('aria-selected', 'true'); await look(k); }
  for (const id of ISLES) { await p.locator('.isle-chip').click(); await expect(p.getByRole('dialog')).toBeVisible(); await look('world map'); await p.locator(`.isle[data-island=${id}]`).click(); await expect(p.locator('.scene')).toHaveAttribute('data-island', id); await turn(false); await look(`${id}, closed`); await turn(true); await look(`${id}, open`); }
  // Without the panel, a place where nobody plays says so on a card of its own.
  await turn(false); let idle = 0; for (const at of ['lab', 'track', 'hedge']) { await p.locator(`.dock [data-at=${at}]`).click(); if (await p.locator('.idle').count()) { idle++; await look(`${at}, idle`); } } expect(idle).toBeGreaterThan(0); await p.locator('.dock [data-at=home]').click(); await expect(p.locator('.idle')).toHaveCount(0);
  // The map can be moved by hand, and the page says so and offers the way back.
  await turn(false); await p.locator('.scene-canvas').focus(); await p.keyboard.press('ArrowRight'); const free = p.locator('.cam-free'); await expect(free).toContainText(t('cam.free')); await look('moved, closed'); await turn(true); await look('moved, open'); await noRawKeys(p); await accessible(p, 'moved');
  await free.getByRole('button').click(); await expect(free).toHaveCount(0); expect(await camera(p)).toBe('home');
  // The replay bar has to find its place among the rest, too.
  await reach(p, 'ogiri', ['finished']); await p.locator('#tab-replays').click(); await p.locator('#panel .live-card').first().click(); await expect(p.locator('.player input')).toBeVisible(); await expect(p.locator('.lang')).toBeVisible(); await look('replay, open'); await turn(false); await expect(p.locator('.lang')).toBeVisible(); await look('replay, closed');
  expect(seen.errors).toEqual([]); await c.close();
});

/** The 3D picture on the screens people hold in their hands. What it writes over the picture has to be found, and not under the controls. */
for (const [width, height, l] of [[390, 844, 'en'], [844, 390, 'ja'], [820, 1180, 'ja']] as const) test(`the 3D view fits a screen of ${width}x${height} (${l})`, async ({ browser }) => {
  test.setTimeout(150_000); const t = T(l), slow = { timeout: 30_000 }, c = await browser.newContext({ locale: l === 'ja' ? 'ja-JP' : 'en-US', viewport: { width, height }, hasTouch: true, isMobile: true }), p = await c.newPage(), seen = watch(p), toggle = p.locator('.tools [aria-controls=panel]'), board = p.locator('.stage-board');
  await light(p, { auto: false }); await p.goto('/?seed=hand'); await ready(p); await expect(p.locator('.scene')).toHaveAttribute('data-engine', '3d'); if (await p.locator('#panel').isVisible()) await toggle.click();
  const drawn = () => p.evaluate(() => { const s = (window as unknown as { __arena: { stats(): { triangles: number } } }).__arena.stats(), e = document.querySelector('.scene-canvas')!.getBoundingClientRect(); return { much: s.triangles > 5000, size: [Math.round(e.width), Math.round(e.height)] }; }), look = async (where: string) => { await noOverflow(p); await expect.poll(() => faults(p, true), { message: where, ...slow }).toEqual([]); };
  /** What of the picture is in sight between the controls. */
  const clear = (q: string) => p.evaluate((sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); if (!b || !b.width) return `${sel} is missing`; if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) return `${sel} leaves the screen`; const over = ['.top', '.tools', '.dock', '.idle', '#panel'].filter((o) => [...document.querySelectorAll(o === '.top' ? '.worlds > *' : o)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1; })); return over.length ? `${sel} lies under ${over.join(', ')}` : ''; }, q);
  await expect.poll(drawn, slow).toEqual({ much: true, size: [width, height] }); await expect(p.locator('.labels .sign:visible').first()).toBeVisible(slow); await look('whole island');
  await reach(p, 'maze_sprint', ['running', 'showcase']); await p.locator('.dock [data-at=maze]').click(); await expect(board).toBeVisible(slow); await expect.poll(() => clear('.stage-board'), slow).toBe(''); await look('a match'); await toggle.click(); await expect(p.locator('#panel .match')).toHaveAttribute('data-mode', 'maze_sprint'); await expect.poll(() => clear('.stage-board'), slow).toBe(''); await look('a match, panel open'); await toggle.click();
  await p.locator('.dock .ride').click(); await expect(p.locator('.views button')).toHaveText([t('cam.look.orbit'), t('cam.look.behind'), t('cam.look.eyes')]); await look('through the eyes of an agent'); await p.locator('.dock .ride').click();
  await p.locator('.isle-chip').click(); await p.locator('.isle[data-island=battle]').click(); await expect(p.locator('.scene')).toHaveAttribute('data-island', 'battle', slow); await expect.poll(drawn, slow).toEqual({ much: true, size: [width, height] }); await p.setViewportSize({ width: height, height: width }); await expect.poll(drawn, slow).toEqual({ much: true, size: [height, width] }); await look('another island, turned');
  expect(seen.errors).toEqual([]); await c.close();
});

test('turning a phone in the middle of a match leaves nothing at its old size', async ({ browser }) => {
  const c = await browser.newContext({ locale: 'ja-JP', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), p = await c.newPage(), seen = watch(p); await light(p, { flat: true, auto: false }); await p.goto('/?seed=turn'); await ready(p); await reach(p, 'maze_sprint', ['running', 'showcase']); await p.locator('.dock [data-at=maze]').click(); await p.getByRole('button', { name: T('ja')('ui.panel') }).click();
  for (const [width, height] of [[844, 390], [390, 844], [820, 1180], [1180, 820], [740, 360]] as const) {
    await p.setViewportSize({ width, height }); await expect.poll(() => p.locator('.scene-canvas').evaluate((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })).toEqual([width, height]);
    const b = (await p.locator('#panel').boundingBox())!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width + 1); expect(b.y + b.height).toBeLessThanOrEqual(height + 1); await noOverflow(p); await expect.poll(() => faults(p, true), { message: `${width}x${height}` }).toEqual([]);
  }
  expect(await camera(p)).toBe('maze'); expect(seen.errors).toEqual([]); await c.close();
});

test('the camera moves away with keyboard and mouse, says so, and comes back', async ({ page }) => {
  test.setTimeout(150_000); const t = T('en'), canvas = page.locator('.scene-canvas'), free = page.locator('.cam-free'), slow = { timeout: 30_000 }; await light(page, { auto: false }); const w = watch(page); await page.goto('/?seed=camera'); await ready(page); await expect(page.locator('.scene')).toHaveAttribute('data-engine', '3d');
  await page.getByRole('button', { name: t('ui.hidePanel') }).click(); const plaza = page.locator('.dock [data-at=plaza]'); expect(await camera(page)).toBe('home'); await expect(free).toHaveCount(0);
  // The view is at rest once two looks at it are the same.
  const rest = async () => { let was = await view(page); await expect.poll(async () => { const now = await view(page), d = Math.hypot(now.x - was.x, now.z - was.z, (now.r ?? 0) - (was.r ?? 0)); was = now; return d; }, { ...slow, intervals: [400] }).toBeLessThan(0.02); return was; }, home = await rest();
  await canvas.focus(); await page.keyboard.press('ArrowLeft'); await expect.poll(async () => Math.abs((await view(page)).theta! - home.theta!), slow).toBeGreaterThan(0.02); expect(await camera(page)).toBe('home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft'); await expect.poll(() => camera(page)).toBe('free'); await expect.poll(() => away(page, home), slow).toBeGreaterThan(3); await expect(free).toContainText(t('cam.free')); await expect(page.getByRole('status').filter({ hasText: t('cam.free') })).toHaveCount(1);
  await free.getByRole('button', { name: t('cam.backHome') }).press('Enter'); await expect(free).toHaveCount(0); expect(await camera(page)).toBe('home'); await expect(canvas).toBeFocused(); await expect.poll(() => away(page, home), slow).toBeLessThan(0.1);
  // From a place, with the right button; the menu of the browser stays away from the scene only.
  await plaza.click(); const there = await rest(); await page.evaluate(() => addEventListener('contextmenu', (e) => { document.body.dataset.menu = String(!e.defaultPrevented); }));
  await page.mouse.move(700, 420); await page.mouse.down({ button: 'right' }); await page.mouse.move(560, 400, { steps: 6 }); await page.mouse.up({ button: 'right' }); await expect.poll(() => camera(page)).toBe('free'); await expect.poll(() => away(page, there), slow).toBeGreaterThan(1); await expect(page.locator('body')).toHaveAttribute('data-menu', 'false');
  await expect(free.getByRole('button')).toHaveText(t('cam.back', { place: t('venue.plaza') })); await expect(plaza).toHaveAttribute('aria-pressed', 'false'); await accessible(page, 'free view');
  await plaza.click(); await expect(free).toHaveCount(0); expect(await camera(page)).toBe('plaza'); await expect.poll(() => away(page, there), slow).toBeLessThan(0.1);
  // Far out it stops at the shore, whatever the hand does.
  await canvas.focus(); for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowUp'); const edge = await rest(); expect(Math.hypot(edge.x, edge.z)).toBeLessThan(80); await page.locator('.dock [data-at=home]').click(); await expect.poll(() => away(page, home), slow).toBeLessThan(0.1);
  expect(w.errors).toEqual([]);
});
