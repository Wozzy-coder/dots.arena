// What drawing the built demo costs, per device, quality and island. Usage: npm run build && node scripts/perf.mjs [--gpu] [--slow 4]
// fps depends on the graphics hardware. Without a GPU, Chromium draws in software and fps says little; draw calls, triangles, script time per frame,
// loading time and the number of things an island leaves behind say something everywhere. --slow makes the processor that many times slower.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const port = 4397, base = `http://127.0.0.1:${port}`, soft = !process.argv.includes('--gpu'), slow = Number(process.argv[process.argv.indexOf('--slow') + 1]) || 1, ISLANDS = ['central', 'kingdom', 'battle', 'discovery'];
const server = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, PORT: String(port), PUBLIC_URL: base, ARENA_DB: ':memory:' }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
const browser = await chromium.launch({ headless: soft, args: soft ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [] }), rows = [], tour = [];
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, tablet = { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, desk = { viewport: { width: 1366, height: 768 } };
const stats = (p) => p.evaluate(() => window.__arena.stats()), frames = (p, ms) => p.evaluate((ms) => new Promise((ok) => { let n = 0; const t = performance.now(), go = () => { n++; const d = performance.now() - t; if (d > ms) ok(+((n / d) * 1000).toFixed(1)); else requestAnimationFrame(go); }; requestAnimationFrame(go); }), ms);
/** The script time is an average over the last frames, and the first ones of an island prepare its pictures. So 120 frames pass first, in a small window, because without a graphics card a big one takes seconds for them. */
const settle = async (p) => { const size = p.viewportSize(); await p.setViewportSize({ width: 320, height: 240 }); await p.evaluate(() => new Promise((ok) => { let n = 0; const go = () => (++n > 120 ? ok() : requestAnimationFrame(go)); requestAnimationFrame(go); })); await p.setViewportSize(size); };
let gpu = '';
try {
  for (const [device, quality, o] of [['phone', 'low', phone], ['phone', 'medium', phone], ['tablet', 'medium', tablet], ['desktop', 'high', desk]]) {
    const context = await browser.newContext(o), p = await context.newPage(); await p.addInitScript((q) => localStorage.setItem('dots-arena:settings', JSON.stringify({ quality: q, auto: false })), quality);
    if (slow > 1) await (await context.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow });
    let t = Date.now(); await p.goto(`${base}/?world=demo`); await p.waitForFunction(() => window.__arena?.stats()?.fps > 0);
    gpu ||= await p.evaluate(() => { const g = document.querySelector('.scene-canvas').getContext('webgl2'), x = g.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; });
    for (const island of ISLANDS) {
      if (island !== 'central') { t = Date.now(); await p.evaluate((x) => window.__arena.visit(x), island); await p.waitForFunction((x) => window.__arena.stats()?.island === x, island, { polling: 30 }); }
      const shown = Date.now() - t; await settle(p); await p.waitForTimeout(1500); const fps = await frames(p, 1500), s = await stats(p);
      rows.push({ device, quality, island, shownAfterMs: shown, scriptMsPerFrame: s.cpuMs, drawCalls: s.calls, triangles: s.triangles, geometries: s.geometries, textures: s.textures, fps });
    }
    // Round trips: what an island loaded has to be gone when it is left.
    if (device === 'desktop') for (let round = 1; round <= 3; round++) { for (const x of [...ISLANDS.slice(1), 'central']) { await p.evaluate((x) => window.__arena.visit(x), x); await p.waitForFunction((x) => window.__arena.stats()?.island === x, x, { polling: 30 }); await p.waitForTimeout(400); } const s = await stats(p); tour.push({ round, geometries: s.geometries, textures: s.textures, heapMB: Math.round((await p.evaluate(() => performance.memory?.usedJSHeapSize ?? 0)) / 1e6) }); }
    await context.close();
  }
  console.log(`graphics: ${gpu}${slow > 1 ? `, processor ${slow} times slower` : ''}`); console.table(rows); console.log('back on the first island after a tour of all of them'); console.table(tour);
} finally { await browser.close(); server.kill(); }
