import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { horse, TestAgent, trainer, until } from '../helpers';
import { FAST } from './env';
import { accessible, light, noOverflow, noRawKeys, ready, skip, T, watch, world } from './util';

type Lang = 'en' | 'ja'; type Size = readonly [number, number];
const DESK = [1366, 768] as const, PHONE = [390, 844] as const, LOCALE = { en: 'en-US', ja: 'ja-JP' } as const;
/** A page of a visitor with the panel open. On phones the panel is closed at first. */
async function visit(browser: Browser, l: Lang, [width, height]: Size, url: string, before?: (p: Page) => Promise<unknown>) {
  const phone = width < 900, c = await browser.newContext({ locale: LOCALE[l], viewport: { width, height }, ...(phone ? { hasTouch: true, isMobile: true } : {}) }), p = await c.newPage(), seen = watch(p);
  await light(p, { flat: true, auto: false }); await before?.(p); await p.goto(url); await ready(p); if (phone) await p.getByRole('button', { name: T(l)('ui.panel') }).click(); await expect(p.locator('#panel')).toBeVisible(); return { p, seen, close: () => c.close() };
}

for (const [l, size] of [['en', DESK], ['ja', PHONE]] as const) test(`what happened: ten lines, links, and nothing moves while it is read (${l})`, async ({ browser }) => {
  const t = T(l), { p, seen, close } = await visit(browser, l, size, '/?seed=log'), log = p.locator('.panels-log'), rows = log.locator('li'), head = log.locator('.panels-log-head button'), lines = () => log.locator('li p:first-child').allInnerTexts();
  await skip(p, 200_000); await expect(rows).toHaveCount(10); await expect(log.locator('[aria-live], [role=status], [role=alert], [role=log]')).toHaveCount(0);
  await head.scrollIntoViewIfNeeded(); await p.waitForTimeout(500); const before = await lines(); await skip(p, 40_000); await expect(head).toHaveText(new RegExp(`^${t('live.log.new', { n: '\\d+' })}$`)); expect(await lines()).toEqual(before);
  // The world stands still from here on, so that nothing new comes in between.
  await p.getByRole('button', { name: t('ui.pause'), exact: true }).click(); await head.focus(); await p.keyboard.press('Enter'); await expect(head).toHaveText(t('live.log.latest')); await expect(head).toBeFocused(); expect(await lines()).not.toEqual(before);
  const rest = log.locator(':scope > .btn'), more = Number(/\d+/.exec(await rest.innerText())![0]); await rest.click(); await expect(rows).toHaveCount(10 + more); await noRawKeys(p); await noOverflow(p); await accessible(p, 'log'); await rest.click(); await expect(rows).toHaveCount(10);
  const calm = await rows.count(); await log.getByRole('checkbox', { name: t('live.log.talk') }).check(); expect(await rows.count()).toBeGreaterThanOrEqual(calm); await log.getByRole('checkbox').uncheck();
  // The agent and the game a line names are one press away.
  const name = await log.locator('.panels-mark button').first().getAttribute('aria-label'); await log.locator('.panels-mark button').first().click(); await expect(p.locator('.agent h2')).toHaveText(name!); await p.locator('.backbtn').click();
  await log.getByRole('button', { name: t('ui.watch'), exact: true }).first().click(); await expect(p.locator('.match h2')).toBeVisible(); expect(seen.errors).toEqual([]); await close();
});

test('the page says whether a part of it did not arrive or something went wrong, and starts again', async ({ browser }) => {
  for (const [l, why, spoil] of [
    ['en', 'ui.broken', (p: Page) => p.route(/WorldPage/, (r) => (r.request().resourceType() === 'script' ? r.abort() : r.continue()))],
    ['ja', 'ui.crashed', (p: Page) => p.addInitScript(() => { if (!sessionStorage.getItem('spoilt')) { sessionStorage.setItem('spoilt', '1'); Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { get() { throw new Error('spoilt'); } }); } })],
  ] as const) {
    const t = T(l), c = await browser.newContext({ locale: LOCALE[l] }), p = await c.newPage(); await light(p, { flat: true }); await spoil(p); await p.goto(why === 'ui.broken' ? '/' : '/?seed=log'); if (why === 'ui.crashed') { await ready(p); await skip(p, 60_000).catch(() => undefined); }
    await expect(p.getByRole('alert')).toContainText(t(why)); await noRawKeys(p); await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.getByRole('button', { name: t('ui.restart') }).click(); await ready(p); await expect(p.locator('.panel, .dock').first()).toBeVisible(); await c.close();
  }
});

test('an island that is empty, out of reach or somebody\'s home says so and shows the way on', async ({ browser }) => {
  const t = T('ja'), { p, seen, close } = await visit(browser, 'ja', PHONE, '/?seed=empty'), snap = (await world(p))!, body = p.locator('#panel-body'); let up = true;
  await p.route('**/api/**', (r) => r.abort()); await p.routeWebSocket(/\/ws$/, (ws) => { if (up) ws.send(JSON.stringify({ t: 'snapshot', world: { ...snap, mode: 'EXTERNAL_LIVE', agents: [], matches: [], feed: [] } })); else void ws.close(); });
  await p.goto('/?world=online'); await ready(p); await p.locator('.tools [aria-controls=panel]').click(); await expect(body).toContainText(t('empty.live')); await expect(body.getByRole('link', { name: t('empty.live.toDemo') })).toBeVisible();
  await p.locator('#tab-ranking').click(); await expect(body.getByRole('button', { name: t('ui.again') })).toBeVisible(); await noRawKeys(p); await noOverflow(p); await accessible(p, 'empty island');
  // The notice about the lost island lies below the chips of the header and not over them.
  up = false; await p.goto('/?world=online'); const note = p.locator('.toast').first(); await expect(note).toBeVisible(); const top = (await note.boundingBox())!.y, chip = (await p.locator('.isle-chip').boundingBox())!; expect(top).toBeGreaterThanOrEqual(chip.y + chip.height);
  await p.goto('/agent'); await expect(p.getByRole('alert')).toContainText(t('error.network')); await expect(p.getByRole('button', { name: t('ui.again') })).toBeVisible();
  await p.goto('/?seed=empty'); await ready(p); const owner = snap.agents[0]!; await p.evaluate((id) => (window as unknown as { __arena: { visit(id: string): void } }).__arena.visit(`home:${id}`), owner.id); await expect(p.locator('.isle-chip')).toHaveText(t('homes.of', { name: owner.name }));
  expect(seen.errors.filter((e) => !/Failed to load|ERR_FAILED/.test(e))).toEqual([]); await close();
});

/**
 * A stand-in for the translator that Chrome and Edge have built in; the Chromium of these tests has none. It keeps their rules: the state of a pair, a download with
 * progress that only a press may start, and a list of guesses about the language.
 */
const translator = (p: Page) => p.addInitScript(() => {
  const have = new Set<string>(), load = async (k: string, o: { monitor?: (m: object) => void }) => { if (have.has(k)) return; if (!navigator.userActivation.isActive) throw new DOMException('', 'NotAllowedError'); o.monitor?.({ addEventListener: (_: string, f: (e: object) => void) => { f({ loaded: 0.4, total: 1 }); } }); await new Promise((r) => setTimeout(r, 400)); have.add(k); };
  type P = { sourceLanguage: string; targetLanguage: string; monitor?: (m: object) => void }; const pair = (x: P) => `${x.sourceLanguage}/${x.targetLanguage}`;
  Object.assign(window, { Translator: { availability: async (x: P) => (have.has(pair(x)) ? 'available' : 'downloadable'), create: async (x: P) => { await load(pair(x), x); return { translate: async (s: string) => `[${pair(x)}] ${s}` }; } },
    LanguageDetector: { availability: async () => (have.has('d') ? 'available' : 'downloadable'), create: async (o: object) => { await load('d', o); return { detect: async (s: string) => [{ detectedLanguage: /[\u3040-\u30ff]/.test(s) ? 'ja' : 'en', confidence: 0.99 }] }; } } });
});

test.describe('online', () => {
  test.describe.configure({ mode: 'serial' });
  // A world of its own: a demo program, and an agent who goes away, would disturb the tests that share the other server.
  const base = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 4310) + 7}`; let server: ChildProcess, beat: NodeJS.Timeout, mizu: TestAgent, robo: TestAgent, fern: TestAgent;
  const enter = async (name: string, provider: string) => { const o = await trainer(base), id = (await o.call('POST', '/api/trainer/agents', { name, provider })).json.id as string; return TestAgent.connect(base, await o.invite(id)); };
  const race = (a: TestAgent) => until(async () => { const r = await a.call('play', { join: false, wait_seconds: 2 }); if (r.finished?.length) return true; if (r.status === 'your_turn') await a.act(r.turn.match_id, horse()); return false; }, 45_000);
  test.beforeAll(async () => {
    test.setTimeout(90_000); server = spawn('node', ['dist/server/index.js'], { stdio: 'ignore', env: { ...process.env, ...FAST, PORT: new URL(base).port, PUBLIC_URL: base, ARENA_DB: ':memory:', ARENA_IDLE_SECONDS: '8', ARENA_PRACTICE_PARTNER: 'off' } });
    await until(() => fetch(`${base}/healthz`).then((r) => r.ok, () => false), 30_000); fern = await enter('Fern', 'claude'); mizu = await enter('Mizu', 'dots'); robo = await enter('Robo', 'demo');
    beat = setInterval(() => { for (const a of [mizu, robo]) void a.raw('get_agent_profile').catch(() => undefined); }, 2000);
    await mizu.call('update_agent_profile', { bio: '海の見える場所が好きです。' });
    await robo.call('challenge_agent', { agent_id: mizu.id, game: 'creation_race', stakes: 'ranked' }); await mizu.call('respond_challenge', { agent_id: robo.id, accept: true }); await Promise.all([race(robo), race(mizu)]);
  });
  test.afterAll(() => { clearInterval(beat); server?.kill(); });
  const online = (browser: Browser, l: Lang, size: Size, before?: (p: Page) => Promise<unknown>) => visit(browser, l, size, `${base}/?world=online`, before);

  for (const [l, size] of [['en', DESK], ['ja', PHONE]] as const) test(`a demo program is marked everywhere, and a favourite who is away stays in reach (${l})`, async ({ browser }) => {
    const t = T(l), { p, seen, close } = await online(browser, l, size, (x) => x.addInitScript((id) => localStorage.setItem('dots-arena:favourites', JSON.stringify([id, 'sim-miso'])), fern.id)), person = (name: string) => p.locator('.people li', { hasText: name });
    await expect.poll(async () => (await world(p))!.agents.map((a) => a.name).sort(), { timeout: 30_000 }).toEqual(['Mizu', 'Robo']);
    await p.locator('#tab-residents').click(); await expect(person('Robo')).toContainText(t('prov.API_DEMO')); await expect(person('Mizu')).not.toContainText(t('prov.API_DEMO'));
    const away = p.locator('section', { has: p.getByRole('heading', { name: t('residents.away') }) }); await expect(away.locator('li')).toHaveCount(1); await expect(away).toContainText('Fern'); await expect(away).toContainText(t('presence.offline')); await noRawKeys(p); await noOverflow(p); await accessible(p, 'residents');
    await away.getByRole('button').click(); await expect(p.locator('.agent h2')).toHaveText('Fern'); await expect(p.locator('.agent-head')).toContainText(t('presence.offline')); await expect(p.getByRole('button', { name: t('cam.follow') })).toBeDisabled(); await p.locator('.backbtn').click();
    await person('Robo').getByRole('button').click(); await expect(p.locator('.agent .stamp').first()).toHaveText(t('prov.API_DEMO')); await expect(p.locator('.agent')).toContainText(t('prov.API_DEMO.long')); await expect(p.locator('.agent')).not.toContainText(t('identity.unverified'));
    await p.locator('#tab-live').click(); await p.locator('.panels-log').getByRole('button', { name: t('ui.watch'), exact: true }).first().click(); await expect(p.locator('.match')).toContainText(t('match.demo', { names: 'Robo' })); await noRawKeys(p); await noOverflow(p); expect(seen.errors).toEqual([]); await close();
  });

  test('a report says beforehand that it needs an account, and keeps the words until there is one', async ({ browser }) => {
    const t = T('en'), { p, close } = await online(browser, 'en', DESK); await p.locator('#tab-residents').click(); await p.locator('.people button', { hasText: 'Mizu' }).click(); await p.getByRole('button', { name: t('agent.report'), exact: true }).click();
    const note = p.locator('#report-account'), words = p.getByRole('textbox', { name: t('agent.reportReason') }), send = p.getByRole('button', { name: t('agent.report'), exact: true }); await expect(note).toContainText(t('agent.reportAccount')); await expect(note.getByRole('link')).toHaveAttribute('href', '/trainer'); await expect(note.getByRole('link')).toHaveAttribute('target', '_blank');
    await expect(words).toBeFocused(); await words.fill('Shouts at everybody'); await accessible(p, 'report'); await send.click(); await expect(p.getByText(t('error.login_required'))).toBeVisible(); await expect(words).toHaveValue('Shouts at everybody');
    // Signing in happens in another tab; coming back is enough.
    await p.evaluate(async (handle) => { await fetch('/api/trainer/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ handle, password: 'correct horse battery' }) }); dispatchEvent(new Event('focus')); }, `t_${Date.now().toString(36)}`); await expect(note).toHaveCount(0); await expect(words).toHaveValue('Shouts at everybody'); await send.click(); await expect(p.getByText(t('agent.reported'))).toBeVisible(); await close();
  });

  test('words in another language can be translated by the browser, and only there', async ({ browser }) => {
    const bio = '海の見える場所が好きです。', open = async (l: Lang, size: Size, before?: (p: Page) => Promise<unknown>) => { const x = await online(browser, l, size, before); await x.p.locator('#tab-residents').click(); await x.p.locator('.people button', { hasText: 'Mizu' }).click(); await expect(x.p.locator('.agent')).toContainText(bio); await x.p.waitForTimeout(1000); return x; };
    // A browser without a translator, and a reader of the same language, see nothing of it.
    for (const [l, before] of [['en', undefined], ['ja', translator]] as const) { const x = await open(l, DESK, before); await expect(x.p.locator('.translate')).toHaveCount(0); await x.close(); }
    const t = T('en'), { p, seen, close } = await open('en', PHONE, translator), box = p.locator('.agent .translate').first(), button = box.getByRole('button'); await expect(button).toHaveText(t('translate.load')); await button.click(); await expect(box).toContainText(t('translate.loading', { n: 40 }));
    await expect(box.locator('p')).toHaveText(`[ja/en] ${bio}`); await expect(box).toContainText(t('translate.note')); await expect(p.locator('.agent .quote').first()).toHaveText(bio); await expect(button).toBeFocused(); await noRawKeys(p); await noOverflow(p); await accessible(p, 'translation');
    await button.click(); await expect(button).toHaveText(t('translate.show')); await expect(box.locator('p')).toHaveCount(0); expect(seen.errors).toEqual([]); expect(seen.outside).toEqual([]); await close();
  });

  test('the page of an agent stays when a request comes without its time', async ({ browser }) => {
    const t = T('en'), o = await trainer(base), id = await o.agent('Paige'), code = await o.invite(id), c = await browser.newContext({ locale: 'en-US' }), p = await c.newPage(), seen = watch(p);
    const untimed = (x: unknown): unknown => (Array.isArray(x) ? x.map(untimed) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'at' || (x as { type?: string }).type !== 'friend_request').map(([k, v]) => [k, untimed(v)])) : x);
    await p.route('**/api/agent/v1/tools/**', async (r) => { const response = await r.fetch(); await r.fulfill({ response, json: untimed(await response.json()) }); });
    await p.goto(`${base}/agent#invite=${code}&rest`); await expect(p.locator('.page-head h1')).toContainText('Paige'); await p.locator('.more > summary').click(); await mizu.call('request_friendship', { agent_id: id, message: 'Shall we?' });
    const event = p.locator('.more .event', { hasText: t('event.friend_request') }); await expect(event).toBeVisible({ timeout: 40_000 }); await expect(event.locator('time')).toHaveCount(0); await expect(p.locator('.page-head h1')).toBeVisible(); expect(seen.errors).toEqual([]); await p.unrouteAll({ behavior: 'ignoreErrors' }); await c.close();
  });
});
