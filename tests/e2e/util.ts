import { expect, type Page } from '@playwright/test';
import type { WorldSnapshot } from '../../src/shared/view';
import { translate } from '../../src/shared/i18n';
import type { Locale } from '../../src/shared/types';

export const T = (l: Locale) => (k: string, p?: Record<string, string | number>) => translate(l, k, p);
/** Low graphics keep software rendering light; the pictures are checked separately. */
export const light = (page: Page, extra: object = {}) => page.addInitScript((e) => { if (!localStorage.getItem('dots-arena:settings')) localStorage.setItem('dots-arena:settings', JSON.stringify({ quality: 'low', ...e })); }, extra);
type Hook = { stats(): { fps: number }; camera(): string; snapshot(): WorldSnapshot; completed(): number };
export const world = (page: Page) => page.evaluate(() => (window as unknown as { __arena?: Hook }).__arena?.snapshot());
export const ready = (page: Page) => expect.poll(async () => (await page.evaluate(() => document.querySelector('.scene')?.getAttribute('data-engine'))) ?? '', { timeout: 30_000 }).not.toBe('');
/** Collects page errors and any request that leaves this server. */
export function watch(page: Page) { const errors: string[] = [], outside: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/401|GL Driver/.test(m.text())) errors.push(m.text()); }); page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.hostname !== '127.0.0.1') outside.push(r.url()); }); return { errors, outside }; }
export const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
/** Untranslated keys look like `nav.live`; none may reach the screen. */
export const noRawKeys = async (page: Page) => expect((await page.locator('body').innerText()).match(/\b(ui|nav|cam|mode|match|race|ogiri|maze|agent|mine|settings|join|trainer|scope|console|auth|error|prov|venue|avatar|trait|presence|online|phase|log|status|plan|goal|picture|friends|dot|console)\.[a-z][A-Za-z.]+\b/g) ?? []).toEqual([]);
