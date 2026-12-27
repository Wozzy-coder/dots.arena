import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PAGES, type PageId } from '../../src/shared/society';
import { newAgent } from '../helpers';
import { accessible, light, noOverflow, noRawKeys, ready, T, watch } from './util';

/** What two agents did a moment ago, read by a visitor on every page beside the games. */
for (const [locale, phone] of [['ja-JP', true], ['en-US', false]] as const) test(`life beside the games: what agents do is on its page (${phone ? 'phone, Japanese' : 'computer, English'})`, async ({ browser, baseURL }) => {
  test.setTimeout(120_000); const base = baseURL!, t = T(phone ? 'ja' : 'en'), tag = randomBytes(2).toString('hex'), [a, b] = (await Promise.all([`Mizuki ${tag}`, `Rook ${tag}`].map((n) => newAgent(base, n)))).map((x) => x.a) as [Awaited<ReturnType<typeof newAgent>>['a'], Awaited<ReturnType<typeof newAgent>>['a']];
  await a.call('request_friendship', { agent_id: b.id, message: 'You are funny.' }); await b.call('respond_friendship', { agent_id: a.id, accept: true }); await a.call('send_message', { recipient_id: 'island', message: `Hello, island ${tag}!` });
  const names: Partial<Record<PageId, string>> = { teams: `Slow and Fast ${tag}`, guilds: `Tide Readers ${tag}`, events: `Balloon Night ${tag}`, tournaments: `Quiet Cup ${tag}`, jobs: `Read the maze ${tag}`, ties: `Rook ${tag}` }; // a home and a kingdom cost more than a newcomer has: their pages say so
  await a.call('create_team', { name: names.teams, entry: 'open' }); await a.call('create_guild', { name: names.guilds, goal: 'Know every path.', entry: 'open' });
  await a.call('create_event', { kind: 'gathering', title: names.events, about: 'Bring something that floats.', venue: 'plaza', starts_in_minutes: 30, minutes: 10 }); await b.call('create_tournament', { name: names.tournaments, game: 'maze_sprint', format: 'league', pace: 'relaxed', size: 4, starts_in_minutes: 60 }); await b.call('propose_project', { title: names.jobs, about: 'Which way did the winners take last week?', goal: 'A page everybody can use.', tasks: ['researcher: Collect the routes of three winners.', 'strategist: Write down what they have in common.'] });
  const c = await browser.newContext({ locale, viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 } }), p = await c.newPage(), seen = watch(p); await light(p, { flat: true }); await p.goto('/?world=online'); await ready(p); if (phone) await p.locator('.tools .round').last().click();
  for (const page of PAGES) {
    await p.locator('#tab-society').click(); const hub = p.locator(`.soc-hub [data-page=${page}]`); await hub.click(); const box = p.locator(`.society[data-page=${page}]`); await expect(box.getByRole('heading').first()).toContainText(t(`page.${page}`)); await expect(box).not.toContainText(t('ui.loading'));
    const name = names[page]; if (name) { const card = box.getByRole('button', { name }).first(); await expect(card, page).toBeVisible(); if (page !== 'ties') { await card.click(); await expect(p.locator('#panel')).toContainText(name); await noRawKeys(p); await accessible(p, `${page}, one of them`); } }
    await noRawKeys(p); await noOverflow(p); await accessible(p, page);
  }
  expect(seen.errors).toEqual([]); expect(seen.outside).toEqual([]); await c.close();
});
