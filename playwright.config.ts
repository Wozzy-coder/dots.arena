import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import { FAST } from './tests/e2e/env';

const port = Number(process.env.E2E_PORT ?? 4310), local = '/opt/pw-browsers/chromium';
export default defineConfig({
  testDir: 'tests/e2e', timeout: 90_000, expect: { timeout: 15_000 }, fullyParallel: true, workers: process.env.CI ? 2 : 3, retries: 0, reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${port}`, locale: 'en-US', viewport: { width: 1366, height: 768 }, launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], ...(existsSync(local) && process.env.PW_LOCAL ? { executablePath: local } : {}) } },
  projects: [{ name: 'main', testIgnore: /solo/ }, { name: 'solo', testMatch: /solo/, dependencies: ['main'] }],
  // The production bundle with an in-memory database. Run `npm run build` first.
  // E2E_SERVER=worker runs the same tests against the Cloudflare build in its local runtime.
  webServer: process.env.E2E_SERVER === 'worker'
    ? { command: `npx wrangler dev --local --ip 127.0.0.1 --port ${port} --inspector-port ${port + 1000} --persist-to ${mkdtempSync(join(tmpdir(), 'dots-arena-'))} --show-interactive-dev-session=false ${Object.entries(FAST).map(([k, v]) => `--var ${k}:${v}`).join(' ')}`, url: `http://127.0.0.1:${port}/healthz`, reuseExistingServer: false, timeout: 90_000, env: { WRANGLER_SEND_METRICS: 'false', CI: '1' } }
    : { command: 'node dist/server/index.js', url: `http://127.0.0.1:${port}/healthz`, reuseExistingServer: false, env: { ...FAST, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`, ARENA_DB: ':memory:' } },
});
