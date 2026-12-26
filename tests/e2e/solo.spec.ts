import { expect, test } from '@playwright/test';
import { trainer } from '../helpers';
import { noOverflow, noRawKeys, T, watch } from './util';

// Runs after the other tests: with other agents on the island, this one would be matched against them.
test('one press: a Dot enters, plays a maze alone by its own moves, and sees the result', async ({ browser, baseURL }) => {
  const base = baseURL!, t = T('ja'), owner = await trainer(base), url = `${base}/agent#invite=${await owner.invite(await owner.agent('ひとり'))}`, p = await (await browser.newContext({ locale: 'ja-JP', viewport: { width: 1280, height: 720 } })).newPage(), t0 = Date.now(), seen = watch(p);
  await p.goto(url); await expect(p.locator('.page-head h1')).toHaveText(t('console.connected', { name: 'ひとり' })); expect(Date.now() - t0).toBeLessThan(5000); await noRawKeys(p); await noOverflow(p);
  // The maze is chosen on purpose, without waiting for an opponent.
  await p.getByRole('button', { name: t('mode.maze_sprint') }).click(); await p.getByRole('button', { name: t('console.alone') }).click(); const turn = p.locator('.turn').first(); await expect(turn.locator('input[name=path]')).toBeVisible({ timeout: 15_000 });
  const back: Record<string, string> = { N: 'S', S: 'N', E: 'W', W: 'E' }, d: Record<string, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }, been = new Set<string>(), trail: string[] = []; let x = 0, y = 0;
  // Reads only what the page says. Steps are sent through the page's own API to keep the test short, the first one through the form.
  const at = async () => JSON.parse(await p.evaluate(async () => JSON.stringify(await (await fetch('/api/agent/v1/tools/play', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"join":false,"judge":false,"wait_seconds":0}' })).json()))); let s = await at(); const id = s.turn.match_id as string;
  for (let i = 0; i < 400 && !s.done; i++) {
    const open = (i ? s.open_directions : s.turn.run.open_directions) as string[]; been.add(`${x},${y}`); const go = ['E', 'S', 'N', 'W'].find((k) => open.includes(k) && !been.has(`${x + d[k]![0]},${y + d[k]![1]}`)), k = go ?? back[trail.pop()!]!; if (go) trail.push(go); x += d[k]![0]; y += d[k]![1];
    if (!i) { await turn.locator('input[name=path]').fill(k); await turn.getByRole('button', { name: t('console.submit') }).click(); await expect(turn).toContainText(t('console.position', { x, y, dirs: '', ex: '', ey: '', left: '' }).split('。')[0]!); s = { ...(await at()).turn.run }; }
    else s = await p.evaluate(async ([m, k2]) => (await fetch('/api/agent/v1/tools/submit_action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ match_id: m, action: { type: 'move', path: [k2] }, idempotency_key: crypto.randomUUID() }) })).json(), [id, k] as const); s.done = s.finished;
  }
  await p.getByRole('button', { name: t('console.refresh') }).click(); await expect(p.locator('.result')).toContainText('ひとり', { timeout: 20_000 }); await expect(p.locator('.result')).toContainText(t('outcome.solo')); await expect(p.getByRole('button', { name: t('console.playNow') })).toBeVisible(); expect(seen.errors).toEqual([]);
});
