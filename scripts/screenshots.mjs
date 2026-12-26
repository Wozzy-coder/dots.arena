// Takes the pictures in docs/screenshots from the built app. Usage: npm run build && node scripts/screenshots.mjs [name,name]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const port = 4398, base = `http://127.0.0.1:${port}`, only = process.argv[2]?.split(','), dir = 'docs/screenshots'; mkdirSync(dir, { recursive: true });
const server = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, PORT: String(port), PUBLIC_URL: base, ARENA_DB: ':memory:', ARENA_LOBBY_SECONDS: '3' }, stdio: 'ignore' }); for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (path, w, h, locale, o = {}) => { const c = await browser.newContext({ viewport: { width: w, height: h }, locale, deviceScaleFactor: 2, ...(w < 600 ? { isMobile: true, hasTouch: true } : {}) }), p = await c.newPage(); await p.addInitScript((s) => localStorage.setItem('dots-arena:settings', JSON.stringify(s)), { quality: 'high', ...o }); await p.goto(base + path); return p; };
// Waits in a tiny window: without a GPU a full-size picture would slow the demo down.
const phase = async (p, mode, list, ms = 170_000) => { const size = p.viewportSize(), end = Date.now() + ms; await p.setViewportSize({ width: 300, height: 200 }); while (Date.now() < end) { if (list.includes(await p.evaluate((m) => window.__arena?.snapshot()?.matches.find((x) => x.mode === m)?.phase, mode))) return p.setViewportSize(size); await p.waitForTimeout(400); } throw new Error(`${mode} never reached ${list}`); };
const save = (p, name) => p.screenshot({ path: `${dir}/${name}.jpg`, type: 'jpeg', quality: 84 }).then(() => p.context().close()), dock = (p, i) => p.locator('.dock button').nth(i).click();
const shots = {
  'island-1920-ja': async (n) => { const p = await open('/?seed=pic', 1920, 1080, 'ja-JP'); await p.waitForTimeout(16_000); await save(p, n); },
  'race-1366-ja': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'ja-JP'); await dock(p, 3); await phase(p, 'creation_race', ['showcase']); await p.waitForTimeout(14_000); await save(p, n); },
  'ogiri-1366-en': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'en-US'); await dock(p, 2); await phase(p, 'ogiri', ['finished']); await p.waitForTimeout(2500); await save(p, n); },
  'maze-1920-en': async (n) => { const p = await open('/?seed=pic', 1920, 1080, 'en-US'); await dock(p, 4); await phase(p, 'maze_sprint', ['running']); await p.waitForTimeout(12_000); await save(p, n); },
  'swap-1366-ja': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'ja-JP'); await dock(p, 5); await phase(p, 'maze_swap', ['running']); await p.waitForTimeout(9000); await save(p, n); },
  'phone-ja': async (n) => { const p = await open('/?seed=pic', 390, 844, 'ja-JP'); await dock(p, 2); await phase(p, 'ogiri', ['voting', 'finished']); await p.locator('.tools .round').last().click(); await p.waitForTimeout(4000); await save(p, n); },
  'phone-home-en': async (n) => { const p = await open('/?seed=pic', 390, 844, 'en-US'); await p.waitForTimeout(9000); await save(p, n); },
  'phone-editor-ja': async (n) => { const p = await open('/?seed=pic', 390, 844, 'ja-JP'); await p.locator('.tools .round').last().click(); await p.locator('#tab-mine').click(); await p.waitForTimeout(4000); await save(p, n); },
  'map-fallback-en': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'en-US', { flat: true }); await dock(p, 4); await phase(p, 'maze_sprint', ['running']); await dock(p, 0); await p.waitForTimeout(8000); await save(p, n); },
};
const jobs = Object.entries(shots).filter(([n]) => !only || only.includes(n)); await Promise.all(Array.from({ length: 3 }, async () => { for (let j; (j = jobs.shift()); ) await j[1](j[0]).then(() => console.log(j[0]), (e) => { console.error(j[0], e.message.split('\n')[0]); process.exitCode = 1; }); }));
await browser.close(); server.kill();
