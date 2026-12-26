import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { FAST } from './tests/e2e/env';

const port = Number(process.env.E2E_PORT ?? 4310), local = '/opt/pw-browsers/chromium';
export default defineConfig({
  testDir: 'tests/e2e', timeout: 90_000, expect: { timeout: 15_000 }, fullyParallel: true, workers: process.env.CI ? 2 : 3, retries: 0, reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${port}`, locale: 'en-US', viewport: { width: 1366, height: 768 }, launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], ...(existsSync(local) && process.env.PW_LOCAL ? { executablePath: local } : {}) } },
  // The production bundle with an in-memory database. Run `npm run build` first.
  webServer: { command: 'node dist/server/index.js', url: `http://127.0.0.1:${port}/healthz`, reuseExistingServer: false, env: { ...FAST, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`, ARENA_DB: ':memory:' } },
});
