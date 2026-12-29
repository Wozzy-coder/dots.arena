// Watches the built demo in a real browser for N minutes without touching it. Usage: node scripts/unattended.mjs [minutes] (after `npm run build`)
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const minutes = Number(process.argv[2] ?? 5), port = 4399, server = spawn(process.execPath, ['dist/server/index.js'], { env: { ...process.env, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`, ARENA_DB: ':memory:' }, stdio: 'ignore' }), base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), page = await browser.newPage({ viewport: { width: 1366, height: 768 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); await page.goto(`${base}/?world=demo`); await page.waitForFunction(() => window.__arena?.snapshot()?.agents.length === 12);
const start = Date.now(), t0 = await page.evaluate(() => window.__arena.snapshot().time), modes = new Set(), venues = new Set(), idle = {}; let maxLive = 0, gap = 0, lastLive = Date.now(), longestStill = 0; const last = {};
while (Date.now() - start < minutes * 60_000) {
  await page.waitForTimeout(1000); const s = await page.evaluate(() => { const w = window.__arena.snapshot(); return { agents: w.agents.map((a) => [a.id, a.x, a.z, a.presence, a.venue]), live: w.matches.filter((m) => !['lobby', 'finished', 'void'].includes(m.phase)).map((m) => m.mode) }; });
  s.live.forEach((m) => modes.add(m)); maxLive = Math.max(maxLive, s.live.length); if (s.live.length) lastLive = Date.now(); gap = Math.max(gap, Date.now() - lastLive);
  for (const [id, x, z, p, v] of s.agents) { if (v) venues.add(v); const k = `${x.toFixed(1)},${z.toFixed(1)}`; if (last[id]?.k !== k || p === 'in_match') last[id] = { k, t: Date.now() }; idle[id] = Math.max(idle[id] ?? 0, Date.now() - last[id].t); longestStill = Math.max(longestStill, idle[id]); }
}
const r = await page.evaluate(() => ({ simMs: window.__arena.snapshot().time, completed: window.__arena.completed(), stats: window.__arena.stats(), heap: performance.memory?.usedJSHeapSize }));
const out = { minutes, simulatedSeconds: Math.round((r.simMs - t0) / 1000), matchesCompleted: r.completed, modesSeen: [...modes], mostMatchesAtOnce: maxLive, longestGapWithoutLiveMatchSeconds: Math.round(gap / 1000), longestStandingStillOutsideMatchSeconds: Math.round(longestStill / 1000), heapMB: Math.round((r.heap ?? 0) / 1e6), graphics: r.stats, errors };
console.log(JSON.stringify(out, null, 2)); await browser.close(); server.kill(); process.exit(errors.length || modes.size < 10 || r.completed < Math.min(5, 2 * minutes) ? 1 : 0);
