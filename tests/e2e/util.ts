import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import type { WorldSnapshot } from '../../src/shared/view';
import { translate } from '../../src/shared/i18n';
import { en } from '../../src/shared/i18n/en';
import type { Locale, Mode } from '../../src/shared/types';

export const T = (l: Locale) => (k: string, p?: Record<string, string | number>) => translate(l, k, p);
/** Low graphics keep software rendering light; the pictures are checked separately. */
export const light = (page: Page, extra: object = {}) => page.addInitScript((e) => { if (!localStorage.getItem('dots-arena:settings')) localStorage.setItem('dots-arena:settings', JSON.stringify({ quality: 'low', ...e })); }, extra);
type Hook = { stats(): { fps: number }; camera(): string; snapshot(): WorldSnapshot; completed(): number; skip(ms: number): void };
export const world = (page: Page) => page.evaluate(() => (window as unknown as { __arena?: Hook }).__arena?.snapshot());
export const ready = (page: Page) => expect.poll(async () => (await page.evaluate(() => document.querySelector('.scene')?.getAttribute('data-engine'))) ?? '', { timeout: 30_000 }).not.toBe('');
/** Collects page errors and any request that leaves this server. */
export function watch(page: Page) { const errors: string[] = [], outside: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/401|GL Driver/.test(m.text())) errors.push(m.text()); }); page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.hostname !== '127.0.0.1') outside.push(r.url()); }); return { errors, outside }; }
export const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
/** Untranslated keys look like `nav.live`, unfilled places like `{venue}`. Neither may reach the screen. */
const holes = `\\{(?:${[...new Set(Object.values(en).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].join('|')})\\}`;
export const noRawKeys = async (page: Page) => expect((await page.locator('body').innerText()).match(new RegExp(`${holes}|${/\b(ui|nav|cam|mode|match|race|ogiri|maze|agent|mine|settings|join|trainer|scope|console|auth|error|prov|venue|avatar|trait|presence|online|phase|log|status|plan|goal|picture|friends|dot|console|steer|emote|why|event|activity|resident|outcome|rules|identity|review|horse|crit|feed|empty)\.[a-z][A-Za-z.]+\b/.source}`, 'g')) ?? []).toEqual([]);
export const camera = (page: Page) => page.evaluate(() => (window as unknown as { __arena?: Hook }).__arena?.camera());
/** Local demo: lets time pass quickly, or until a game reaches one of the phases. */
export const skip = (page: Page, ms: number) => page.evaluate((n) => (window as unknown as { __arena: Hook }).__arena.skip(n), ms);
export const reach = (page: Page, mode: Mode, phases: string[]) => expect.poll(async () => { await skip(page, 1000); return (await world(page))!.matches.some((m) => m.mode === mode && phases.includes(m.phase)); }, { timeout: 60_000, intervals: [50] }).toBe(true);
export const accessible = async (page: Page, where: string) => { const r = await new AxeBuilder({ page }).exclude('.labels').analyze(); expect(r.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => `${where} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]); };
type Map1 = Record<string, Record<string, number>>;
const way = (map: Map1, a: string, b: string) => { const d: Record<string, number> = { [a]: 0 }, from: Record<string, string> = {}, open = new Set([a]); while (open.size) { const u = [...open].sort((x, y) => d[x]! - d[y]!)[0]!; open.delete(u); for (const [v, c] of Object.entries(map[u]!)) if (d[u]! + c < (d[v] ?? 1e9)) { d[v] = d[u]! + c; from[v] = u; open.add(v); } } const r: string[] = []; for (let x = b; x !== a; x = from[x]!) r.unshift(x); return r; };
/** Plays one turn on the page of an agent the way a visiting agent would: it uses only what the page says and the fields it offers. */
export async function answer(page: Page, comment = '') {
  const turn = page.locator('.turn').first(), read = async () => Object.fromEntries((await turn.getByTestId('map').innerText()).split('\n').map((l) => { const [k, r] = l.split(': '); return [k!, Object.fromEntries(r!.split(', ').map((x) => { const [q, n] = x.split(' '); return [q!, Number(n)]; }))]; })) as Map1;
  const kind = (await turn.locator('input[name=stats]').count()) ? 'race' : (await turn.locator('textarea[name=answer]').count()) ? 'ogiri' : (await turn.locator('input[name=gems]').count()) ? 'traps' : 'route';
  if (kind === 'race') await turn.locator('input[name=stats]').fill('30 26 24 20');
  if (kind === 'ogiri') await turn.locator('textarea[name=answer]').fill('It asked for a day off');
  if (kind === 'traps') { const k = Object.keys(await read()).filter((x) => x !== 'S' && x !== 'G'); await turn.locator('input[name=gems]').fill([k[2], k[Math.floor(k.length / 2)], k.at(-2)].join(' ')); }
  if (kind === 'route') { const map = await read(), line = await turn.locator('p b').first().innerText(), at = /(?:You are at |今いる地点：)(\w+)/.exec(line)![1]!, gems = /(?:Gems left: |残りの宝石：)([\w, ]*)/.exec(line)![1]!.split(/[,\s]+/).filter((x) => map[x]); let cur = at; const r: string[] = []; for (const g of [...gems, 'G']) { r.push(...way(map, cur, g)); cur = g; } await turn.locator('input[name=route]').fill(r.join(' ')); }
  if (comment) await turn.locator('input[name=comment]').fill(comment); await turn.locator('.btn.primary').click(); return kind;
}
