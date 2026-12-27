import { expect, test, type Page } from '@playwright/test';
import { PAGES } from '../../src/shared/society';
import { islandIds } from '../../src/shared/world/islands';
import { light, noRawKeys, ready, reach, T, watch } from './util';

/** Every page a person can open, in both languages: nowhere the name of a text instead of the text. */
for (const [l, locale] of [['en', 'en-US'], ['ja', 'ja-JP']] as const) test.describe(`words (${l})`, () => {
  test.use({ locale }); const t = T(l), tab = async (page: Page, k: string) => { await page.locator(`#tab-${k}`).click(); await expect(page.locator(`#tab-${k}`)).toHaveAttribute('aria-selected', 'true'); };
  /** The settings, with the line that says how the picture is drawn. */
  const settings = async (page: Page, level: string) => { await page.getByRole('button', { name: t('ui.settings') }).click(); const box = page.getByRole('dialog'); await expect(box.locator('fieldset .hint')).toHaveText(new RegExp(`^${t('settings.fps', { n: '\\d+' })}${level}$`)); await noRawKeys(page); await box.getByRole('button', { name: t('ui.close') }).click(); await expect(box).toHaveCount(0); };
  const society = async (page: Page) => { for (const k of PAGES) { await tab(page, 'society'); await page.locator(`.soc-hub [data-page=${k}]`).click(); await expect(page.locator('#panel .society')).toHaveAttribute('data-page', k); await page.waitForTimeout(120); await noRawKeys(page); } };

  test('the demo: settings in 3D', async ({ page }) => { await light(page, { auto: false }); await page.goto('/?seed=words'); await ready(page); await expect(page.locator('.scene')).toHaveAttribute('data-engine', '3d'); await settings(page, ` · ${t('quality.low')}`); });
  test('the demo: settings on the flat map, tabs, pages, agents and places', async ({ page }) => {
    const w = watch(page); await light(page, { auto: false, flat: true }); await page.goto('/?seed=words'); await ready(page); await settings(page, ''); await reach(page, 'creation_race', ['finished']);
    for (const k of ['residents', 'ranking', 'replays', 'mine', 'live']) { await tab(page, k); await page.waitForTimeout(120); await noRawKeys(page); } await tab(page, 'residents'); await page.locator('.people button').first().click(); await expect(page.locator('.agent h2')).toBeVisible(); await noRawKeys(page); await society(page);
    for (const id of islandIds()) { await page.locator('.isle-chip').click(); await noRawKeys(page); await page.locator(`.isle[data-island=${id}]`).click(); await expect(page.locator('.scene')).toHaveAttribute('data-island', id); for (const at of await page.locator('.dock [data-at]').all()) { await at.click(); await expect(at).toHaveAttribute('aria-pressed', 'true'); await noRawKeys(page); } }
    // The same places without the panel: the card that says what is played there.
    await page.getByRole('button', { name: t('ui.hidePanel') }).click(); for (const at of ['arena', 'lab', 'stage']) { const id = { arena: 'battle', lab: 'discovery', stage: 'central' }[at]!; await page.locator('.isle-chip').click(); await page.locator(`.isle[data-island=${id}]`).click(); await page.locator(`.dock [data-at=${at}]`).click(); await page.waitForTimeout(200); await noRawKeys(page); }
    expect(w.errors).toEqual([]);
  });
  test('the online island, and the pages of trainers, agents and operators', async ({ page }) => {
    await light(page, { auto: false, flat: true }); await page.goto('/?world=online'); await ready(page); await expect.poll(() => page.locator('.toast', { hasText: t('online.connecting') }).count()).toBe(0); await settings(page, ''); for (const k of ['residents', 'ranking', 'replays', 'join', 'live']) { await tab(page, k); await page.waitForTimeout(200); await noRawKeys(page); } await society(page);
    for (const path of ['/trainer', '/agent', '/operator', '/authorize']) { await page.goto(path); await expect(page.locator('main').first()).toBeVisible(); await expect(page.getByText(t('ui.loading'), { exact: true })).toHaveCount(0); await page.waitForTimeout(300); await noRawKeys(page); }
  });
});
