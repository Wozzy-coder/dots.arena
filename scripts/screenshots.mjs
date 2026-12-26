// Takes the pictures in docs/screenshots from the built app. Usage: npm run build && node scripts/screenshots.mjs [name,name]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const port = 4398, base = `http://127.0.0.1:${port}`, only = process.argv[2]?.split(','), dir = 'docs/screenshots'; mkdirSync(dir, { recursive: true });
const server = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, PORT: String(port), PUBLIC_URL: base, ARENA_DB: ':memory:', ARENA_LOBBY_SECONDS: '3' }, stdio: 'ignore' }); for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (path, w, h, locale, o = {}) => { const c = await browser.newContext({ viewport: { width: w, height: h }, locale, deviceScaleFactor: 2, ...(w < 600 ? { isMobile: true, hasTouch: true } : {}) }), p = await c.newPage(); await p.addInitScript((s) => localStorage.setItem('dots-arena:settings', JSON.stringify(s)), { quality: 'high', ...o }); await p.goto(base + path); return p; };
// Lets the demo run quickly until a game reaches a phase, and then `more` milliseconds. Small in the meantime: without a GPU a full-size picture takes seconds.
const phase = async (p, mode, list, more = 0) => {
  const size = p.viewportSize(); await p.setViewportSize({ width: 320, height: 240 }); await p.waitForFunction(() => window.__arena?.snapshot()?.agents.length);
  const hit = await p.evaluate(async ([m, l, ms]) => { const s = window.__arena, end = Date.now() + 40_000; while (Date.now() < end) { for (let i = 0; i < 20; i++) { s.skip(250); if (s.snapshot().matches.some((x) => x.mode === m && l.includes(x.phase))) { if (ms) s.skip(ms); return true; } } await new Promise((r) => setTimeout(r)); } return false; }, [mode, list, more]);
  if (!hit) throw new Error(`${mode} never reached ${list}`); await p.setViewportSize(size);
};
const save = (p, name) => p.screenshot({ path: `${dir}/${name}.jpg`, type: 'jpeg', quality: 84 }).then(() => p.context().close()), dock = (p, i) => p.locator('.dock button').nth(i).click();
const shots = {
  'island-1920-ja': async (n) => { const p = await open('/?seed=pic', 1920, 1080, 'ja-JP'); await phase(p, 'maze_sprint', ['showcase']); await p.waitForTimeout(6000); await save(p, n); },
  'race-1366-ja': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'ja-JP'); await dock(p, 3); await phase(p, 'creation_race', ['showcase'], 11_000); await p.waitForTimeout(5000); await save(p, n); },
  'ogiri-1366-en': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'en-US'); await dock(p, 2); await phase(p, 'ogiri', ['finished']); await p.waitForTimeout(2500); await save(p, n); },
  'maze-1920-en': async (n) => { const p = await open('/?seed=pic', 1920, 1080, 'en-US'); await dock(p, 4); await phase(p, 'maze_sprint', ['showcase'], 6000); await p.waitForTimeout(4000); await save(p, n); },
  'swap-1366-ja': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'ja-JP'); await dock(p, 5); await phase(p, 'maze_swap', ['running'], 5000); await p.waitForTimeout(4000); await save(p, n); },
  'phone-ja': async (n) => { const p = await open('/?seed=pic', 390, 844, 'ja-JP'); await dock(p, 2); await phase(p, 'ogiri', ['voting', 'finished']); await p.locator('.tools .round').last().click(); await p.waitForTimeout(4000); await save(p, n); },
  'phone-home-en': async (n) => { const p = await open('/?seed=pic', 390, 844, 'en-US'); await p.waitForTimeout(9000); await save(p, n); },
  'phone-editor-ja': async (n) => { const p = await open('/?seed=pic', 390, 844, 'ja-JP'); await p.locator('.tools .round').last().click(); await p.locator('#tab-mine').click(); await p.waitForTimeout(4000); await save(p, n); },
  'map-fallback-en': async (n) => { const p = await open('/?seed=pic', 1366, 768, 'en-US', { flat: true }); await dock(p, 4); await phase(p, 'maze_sprint', ['showcase'], 3000); await dock(p, 0); await p.waitForTimeout(8000); await save(p, n); },
};
/** A trainer's own view: the Dot looks like its picture (drawn here), rides in a race against the practice partner and says something. */
shots['own-1366-ja'] = async (n) => {
  const post = async (path, body, h = {}) => { const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...h }, body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(`${path} ${JSON.stringify(j)}`); return { j, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') }; };
  const p = await open('/?world=online', 1366, 768, 'ja-JP'), image = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 360; const g = c.getContext('2d'), dot = (x, y, r, f) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }; dot(130, 312, 26, '#3f7fd0'); dot(230, 312, 26, '#3f7fd0'); dot(54, 214, 24, '#5fa8f5'); dot(306, 214, 24, '#5fa8f5'); dot(180, 186, 126, '#5fa8f5'); dot(180, 236, 58, '#e9f4ff'); for (const x of [134, 226]) { dot(x, 160, 17, '#1f2747'); dot(x + 5, 154, 5, '#fff'); } dot(104, 200, 14, '#ff9fb2'); dot(256, 200, 14, '#ff9fb2'); g.strokeStyle = '#1f2747'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(180, 186, 22, 0.35, 2.8); g.stroke(); g.fillStyle = '#ffc857'; g.beginPath(); g.moveTo(180, 8); g.lineTo(196, 62); g.lineTo(164, 62); g.fill(); return c.toDataURL('image/png'); });
  const s = await post('/api/trainer/signup', { handle: `shot_${Date.now().toString(36)}`, password: 'correct horse battery' }), h = { cookie: s.cookie }, { id } = (await post('/api/trainer/agents', { name: 'ソラ', avatar: { image } }, h)).j, { invite_code } = (await post(`/api/trainer/agents/${id}/invites`, {}, h)).j;
  await p.context().addCookies(s.cookie.split('; ').map((c) => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1), url: base }))); await p.reload(); await p.locator('.command').waitFor();
  const c = (await post('/api/agent/v1/connect', { invite_code })).j, call = (tool, input) => post(`/api/agent/v1/tools/${tool}`, input, { authorization: `Bearer ${c.access_token}` }).then((r) => r.j); let a = await call('play', { game: 'creation_race', alone: true }); while (a.status !== 'your_turn') a = await call('play', {});
  await call('submit_action', { ...a.answer_with.input, action: { ...a.answer_with.input.action, horse: { ...a.answer_with.input.action.horse, name: 'あおぞら号' } }, continue: false }); await p.locator('.dock .ride').click(); await p.waitForTimeout(9000); await call('emote', { emote: 'cheer' }).catch(() => undefined); await call('play', { join: false, wait_seconds: 0, comment: '風がきもちいい！' }); await p.waitForTimeout(2500); await save(p, n);
};
const jobs = Object.entries(shots).filter(([n]) => !only || only.includes(n)); await Promise.all(Array.from({ length: 2 }, async () => { for (let j; (j = jobs.shift()); ) await j[1](j[0]).then(() => console.log(j[0]), (e) => { console.error(j[0], e.message.split('\n')[0]); process.exitCode = 1; }); }));
await browser.close(); server.kill();
