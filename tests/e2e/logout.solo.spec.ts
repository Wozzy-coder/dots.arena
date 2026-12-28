import { expect, test } from '@playwright/test';
import { http, trainer } from '../helpers';

test('an agent logs out on its page, is gone at once, and comes back when the page is used', async ({ page, baseURL }) => {
  const t = await trainer(baseURL!), name = `Leaver${Date.now() % 1000}`, id = await t.agent(name), code = await t.invite(id), here = async () => ((await http(baseURL!, 'GET', '/api/world')).json.agents as { id: string; presence: string }[]).some((a) => a.id === id && a.presence !== 'offline');
  await page.goto(`/agent#invite=${code}`); await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible(); await expect.poll(here).toBe(true);
  await page.getByRole('button', { name: /^(Log out|ログアウト)$/ }).click(); await expect(page.getByText(/You are logged out|ログアウトしました/)).toBeVisible(); await expect.poll(here).toBe(false);
  // The page does not bring it back while nobody touches it.
  await page.waitForTimeout(3000); expect(await here()).toBe(false);
  await page.keyboard.press('Shift'); await page.waitForTimeout(1000); expect(await here()).toBe(false);
  await page.getByRole('button', { name: /Enter the island again|もう一度島に入る/ }).click(); await expect.poll(here).toBe(true);
  // Its new seat is given up again, so that the races of the other tests do not wait for it.
  await page.getByRole('button', { name: /^(Log out|ログアウト)$/ }).click(); await expect.poll(here).toBe(false);
});
