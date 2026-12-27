/**
 * Pictures of the local demo from any island, place, moment and side, straight from the sources (own Vite server, no build needed).
 *   node scripts/look.mjs <folder> '<json>' ['<json>' …]
 * Each json is one page: { "name", "island": "battle" (or "home:sim-miso"), "at": "arena" | "home" | "agent", "size": [1280, 800], "lang": "ja" | "en", "quality": "high" | "medium" | "low",
 *   "until": "shootout:playing"  wait for a game in that phase (at that place, if there is a choice),  "skip": ms to let pass before,  "after": ms to let pass afterwards,
 *   "aim": [x, y, z, theta, phi, r]  exact camera (or a list of them, one picture each),  "every": [n, ms]  n pictures, ms of world time apart,
 *   "flat": true (2D map), "over": true, "map": true (world map), "panel": false or true (hide or show it; computers and tablets on their side show it), "look": "eyes" | "behind", "touch": true (a tablet; narrow pages are touch screens anyway), "move": [dx, dy, zoom] (drag the camera away by hand), "seed": "x", "monuments": true (one on every plot, a number shifts the forms), "raise": {"games": [...]} (an island as agents can propose it, with the id given as island), "wait": ms before each picture }
 * Prints for each picture its file, the frame statistics and what the page complained about. */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve(process.argv[2] ?? 'look'), specs = process.argv.slice(3).map((x) => JSON.parse(x)); mkdirSync(out, { recursive: true });
const vite = await createServer({ configFile: 'vite.config.ts', logLevel: 'error', cacheDir: join(tmpdir(), `look-${process.pid}`), server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } }); await vite.listen();
const base = vite.resolvedUrls.local[0].replace(/\/$/, ''), browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const run = async (s, k) => {
  const [w, h] = s.size ?? [1280, 800], c = await browser.newContext({ viewport: { width: w >= 900 ? 900 : 320, height: 240 }, locale: s.lang === 'en' ? 'en-US' : 'ja-JP', deviceScaleFactor: s.scale ?? 1, ...(s.touch ?? w < 900 ? { isMobile: true, hasTouch: true } : {}) }), p = await c.newPage(), said = new Set(); p.setDefaultTimeout(60_000);
  p.on('pageerror', (e) => said.add(`PAGE ERROR ${e.message}`)); p.on('console', (x) => { if (['error', 'warning'].includes(x.type()) && !/GL Driver|Failed to load resource/.test(x.text())) said.add(`${x.type()} ${x.text().slice(0, 400)}`); });
  await p.addInitScript((o) => localStorage.setItem('dots-arena:settings', JSON.stringify(o)), { quality: s.quality ?? 'high', auto: false, flat: !!s.flat, labels: s.labels ?? true }); await p.goto(`${base}/?seed=${s.seed ?? 'look'}`); await p.waitForFunction(() => document.querySelector('.scene')?.getAttribute('data-engine') && window.__arena?.snapshot()?.agents.length);
  if (s.raise) await p.evaluate(async ([id, w]) => { const [{ raiseIsland, islandError }, { registerIsland }] = await Promise.all([import('/src/shared/templates.ts'), import('/src/shared/world/islands.ts')]), name = { en: 'Test Island', ja: 'ためしの島' }, d = raiseIsland(id, { name, about: name, hall: false, nature: 'trees', place: 'middle', ...w }); if (islandError(d)) throw new Error(JSON.stringify(islandError(d))); registerIsland(d); }, [s.island, s.raise]);
  if (s.monuments) await p.evaluate(async (from) => { const [{ PLOTS, FORMS }, { setMonuments }] = await Promise.all([import('/src/shared/templates.ts'), import('/src/client/scene/monuments.ts')]); setMonuments(PLOTS.map((plot, i) => ({ id: `prj_${i}`, name: `No. ${i + 1}`, form: FORMS[(i + from) % 6], plot, built: i % 5 !== 4 }))); }, s.monuments === true ? 0 : s.monuments);
  if (s.skip) await p.evaluate((n) => window.__arena.skip(n), s.skip);
  if (s.until) { const ok = await p.evaluate(async ([mode, phase, at]) => { const end = Date.now() + 50_000; while (Date.now() < end) { for (let i = 0; i < 20; i++) { window.__arena.skip(250); if (window.__arena.snapshot().matches.some((m) => m.mode === mode && m.phase === phase && (!at || m.venue === at))) return true; } await new Promise((r) => setTimeout(r)); } return false; }, [...s.until.split(':'), ['home', 'agent'].includes(s.at) ? null : s.at]); if (!ok) said.add(`NEVER REACHED ${s.until}`); }
  if (s.after) await p.evaluate((n) => window.__arena.skip(n), s.after); await p.setViewportSize({ width: w, height: h });
  if (s.island?.startsWith('home:')) await p.evaluate((id) => window.__arena.visit(id), s.island); else if (s.island && s.island !== 'central') { await p.locator('.mapbtn').click(); await p.locator(`.isle[data-island=${s.island}]`).click(); }
  if (s.at === 'agent') await p.locator('.dock .ride').click(); else if (s.at && s.at !== 'home') await p.locator(`.dock [data-at=${s.at}]`).click(); if (s.look) await p.locator('.views button').nth({ orbit: 0, behind: 1, eyes: 2 }[s.look]).click();
  if (s.over) await p.locator('.dock .above').click(); if ((await p.locator('.world').getAttribute('data-open')) !== String(s.panel ?? (w >= 900 && h > 500))) await p.locator('.tools .round').last().click(); if (s.map) await p.locator('.mapbtn').click();
  if (!s.flat && s.at !== 'agent') await p.waitForFunction((x) => document.querySelector('.scene')?.dataset.island === x, s.island ?? 'central').catch(() => said.add('ISLAND NOT READY'));
  if (s.move) { const [dx, dy, zoom] = s.move, x = w * 0.3, y = h * (w < 900 && h > 500 ? 0.3 : 0.5); await p.waitForTimeout(1500); await p.mouse.move(x, y); await p.mouse.down({ button: 'right' }); await p.mouse.move(x + dx, y + dy, { steps: 8 }); await p.mouse.up({ button: 'right' }); if (zoom) for (let i = 0; i < 12; i++) await p.mouse.wheel(0, Math.log(zoom) / 0.0022 / 12); }
  const aims = s.aim ? (Array.isArray(s.aim[0]) ? s.aim : [s.aim]) : [null], [n, ms] = s.every ?? [1, 0]; let i = 0;
  for (const a of aims) for (let j = 0; j < n; j++) { if (a) await p.evaluate(([x, y, z, theta, phi, r]) => window.__arena.aim({ x, y, z, theta, phi, r }), a); if (j && ms) await p.evaluate((x) => window.__arena.skip(x), ms); await p.waitForTimeout(s.wait ?? (i ? 1500 : 3500)); const f = join(out, `${s.name ?? `${s.island ?? 'central'}-${s.at ?? 'home'}-${k}`}${aims.length * n > 1 ? `-${i}` : ''}.png`); await p.screenshot({ path: f }); console.log(f, JSON.stringify(await p.evaluate(() => window.__arena.stats()))); i++; }
  for (const x of said) console.log('  !', x); await c.close();
};
let bad = 0; try { for (const [k, s] of specs.entries()) try { await run(s, k); } catch (e) { bad++; console.log(`FAILED ${JSON.stringify(s)}: ${e.message.split('\n')[0]}`); } } finally { await browser.close(); await vite.close(); } process.exit(bad ? 1 : 0);
