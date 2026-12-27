import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../src/shared/i18n';
import { LOCALES, type Locale } from '../src/shared/types';

vi.mock('react', async (load) => { const r = await load<typeof import('react')>(); return { ...r, useSyncExternalStore: (on: never, now: () => unknown) => r.useSyncExternalStore(on, now, now) }; });
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
/** A browser with these languages that has opened this address. */
function browser(languages: string[], search = '', kept = { localStorage: store(), sessionStorage: store() }) {
  const none = () => undefined; vi.resetModules(); for (const [k, v] of Object.entries({ matchMedia: () => ({ matches: false, addEventListener: none }), ...kept, document: { documentElement: {} }, addEventListener: none, location: { search, origin: 'http://localhost' }, navigator: { languages } })) vi.stubGlobal(k, v); return kept;
}
const load = () => import('../src/client/store');
afterEach(() => vi.unstubAllGlobals());

describe('the language of a page', () => {
  it('is the one of the link, unless somebody has switched', async () => {
    browser(['en-US']); expect((await load()).localeCell.get()).toBe('en'); const kept = browser(['en-US'], '?lang=ja'); expect((await load()).localeCell.get()).toBe('ja');
    // The page of an agent tidies up its address. The next look in the same tab is in the same language, another tab is not.
    browser(['en-US'], '', kept); const page = await load(); expect(page.localeCell.get()).toBe('ja'); page.setLocale('en'); browser(['ja'], '?lang=ja', kept); expect((await load()).localeCell.get()).toBe('en');
    browser(['en-US'], '', { ...kept, localStorage: store(), sessionStorage: store() }); expect((await load()).localeCell.get()).toBe('en');
  });
  it('stays the one of the browser when the link says nothing that is known', async () => { for (const search of ['?lang=xx', '?lang=', '?x=1']) { browser(['ja-JP'], search); expect([search, (await load()).localeCell.get()]).toEqual([search, 'ja']); } });
});

describe('the connections of an agent', () => {
  const now = Date.UTC(2026, 11, 27, 12), HOUR = 3_600_000, plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const grant = (o: object) => ({ id: 'grt_1', scopes: ['observe', 'play'], dailyActions: 10, source: 'invite', clientName: null, createdAt: now - HOUR, expiresAt: now + 700 * HOUR, connected: false, ...o }), ended = (why: string | null, source = 'invite') => ({ at: now - 5 * HOUR, why, source, clientName: 'My app' });
  const show = async (l: Locale, a: object) => { browser([l]); const { Connections } = await import('../src/client/pages/trainer/Connections'), { useT } = await load(), html = renderToStaticMarkup(createElement(Connections, { a: { id: 'agt_1', status: 'active', grants: [], ended: null, settings: { daily_spend: 0, off: [], romance: false }, ...a } as never, reload: () => undefined, onEnd: () => undefined, onInvite: () => undefined, now })); let date = (_: number) => ''; renderToStaticMarkup(createElement(() => { ({ date } = useT()); return null; })); return { html, text: plain(html), date, t: (k: string, p?: Record<string, string>) => translate(l, k, p) }; };
  for (const l of LOCALES) {
    it(`say how long an invitation can be opened, and offer a new one afterwards (${l})`, async () => {
      const until = now + 3 * HOUR, fresh = await show(l, { grants: [grant({ inviteExpiresAt: until })] }); expect(fresh.text).toContain(fresh.t('trainer.unused')); expect(fresh.text).toContain(fresh.t('trainer.inviteUntil', { date: fresh.date(until) })); expect(fresh.text).not.toContain(fresh.date(now + 700 * HOUR)); expect(fresh.text).not.toContain(fresh.t('trainer.inviteAgain'));
      const late = await show(l, { grants: [grant({ inviteExpiresAt: now - HOUR })] }); expect(late.text).toContain(late.t('trainer.inviteExpired')); expect(late.text).not.toContain(late.t('trainer.unused')); expect(late.text).not.toContain(late.date(now + 700 * HOUR)); expect(late.html).toContain(`>${late.t('trainer.inviteAgain')}</button>`);
      const on = await show(l, { grants: [grant({ connected: true })] }); expect(on.text).toContain(on.t('trainer.until', { date: on.date(now + 700 * HOUR) })); expect(on.html).not.toContain('data-testid="ended"');
    });
    it(`say when and why the last one ended, and that a new invitation is needed (${l})`, async () => {
      for (const why of ['revoked', 'stopped', 'left', 'reused', 'expired', 'idle', null, 'something new']) {
        const x = await show(l, { ended: ended(why, why === 'reused' ? 'oauth' : 'invite') }), key = `trainer.ended.${why && why !== 'something new' ? why : 'unknown'}`; expect([why, x.text.includes(x.t(key, { date: x.date(now - 5 * HOUR) }))]).toEqual([why, true]); expect(x.text).toContain(x.t('trainer.ended.next')); expect(x.text).not.toContain(x.t('ui.none')); expect(x.html).toContain(`>${x.t('trainer.inviteAgain')}</button>`); expect(x.text).not.toMatch(/undefined|\{|trainer\./);
      }
      const never = await show(l, {}); expect(never.text).toContain(never.t('ui.none'));
      // A stopped agent cannot be invited, and one invitation at a time is enough.
      for (const a of [{ status: 'stopped' }, { grants: [grant({ inviteExpiresAt: now + HOUR })] }]) { const x = await show(l, { ended: ended('stopped'), ...a }); expect(x.html).toContain('data-testid="ended"'); expect(x.html).not.toContain(x.t('trainer.inviteAgain')); }
    });
  }
});
