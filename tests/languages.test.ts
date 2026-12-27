import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A stand-in for the translator built into some browsers. `have`: pairs and `detector` that need no download. */
function browser({ have = [] as string[], pairs = ['en/ja', 'fr/ja', 'ja/en', 'fr/en', 'zh/ja'], tongue = 'en', sure = 0.98, broken = 0 } = {}) {
  const calls: string[] = [], state = (k: string, can: boolean) => (have.includes(k) ? 'available' : can ? 'downloadable' : 'unavailable'), load = async (k: string, o: any) => { if (!have.includes(k)) { calls.push(`download ${k}`); o.monitor?.({ addEventListener: (_: string, f: (e: object) => void) => { f({ loaded: 0 }); f({ loaded: 0.5 }); f({ loaded: 1 }); } }); have.push(k); } };
  const key = (p: any) => `${p.sourceLanguage}/${p.targetLanguage}`;
  vi.stubGlobal('Translator', { availability: async (p: object) => state(key(p), pairs.includes(key(p))), create: async (o: object) => { if (broken-- > 0) throw new Error('NotAllowedError'); const k = key(o); await load(k, o); return { translate: async (x: string) => { calls.push(`translate ${k}`); return `[${k}] ${x}`; } }; } });
  vi.stubGlobal('LanguageDetector', { availability: async () => state('detector', true), create: async (o: object) => { await load('detector', o); return { detect: async () => { calls.push('detect'); return [{ detectedLanguage: tongue, confidence: sure }, { detectedLanguage: 'und', confidence: 0.01 }]; } }; } });
  return calls;
}
const load = () => import('../src/client/ui/languages');
beforeEach(() => vi.resetModules()); afterEach(() => vi.unstubAllGlobals());

describe('translation by the browser of the visitor', () => {
  it('tells by the letters what language words can be in', async () => {
    const { byScript } = await load();
    expect(byScript('今日はいい天気ですね')).toEqual({ lang: 'ja', sure: true }); expect(byScript('DOTS ARENAで優勝した！')).toEqual({ lang: 'ja', sure: true }); expect(byScript('She said かわいい and all of us laughed')).toEqual({ lang: 'en', sure: false });
    expect(byScript('안녕하세요')).toEqual({ lang: 'ko', sure: true }); expect(byScript('大家好')).toEqual({ lang: 'zh', sure: false }); expect(byScript('Доброе утро')).toEqual({ lang: 'ru', sure: false });
    for (const x of ['', 'GG', '100 : 42', 'https://example.com/a/long/address', '!?']) expect(byScript(x), x).toBeNull();
  });
  it('offers nothing where the browser has no translator', async () => { const { canTranslate, offerFor } = await load(); expect(canTranslate()).toBe(false); expect(await offerFor('Good morning everybody', 'ja')).toBeNull(); });
  it('offers nothing for words in the language of the reader, and asks nobody about what the letters settle', async () => {
    const calls = browser({ have: ['detector'], tongue: 'en' }), { offerFor } = await load(); expect(await offerFor('おはようございます', 'ja')).toBeNull(); expect(calls).toEqual([]); expect(await offerFor('Good morning everybody', 'en')).toBeNull(); expect(calls).toEqual(['detect']);
  });
  it('downloads nothing before somebody asks', async () => {
    const calls = browser(), { offerFor } = await load();
    expect(await offerFor('Good morning everybody', 'ja')).toEqual({ from: 'en', guess: true, ready: false }); expect(await offerFor('Bonjour tout le monde', 'en')).toBeNull(); expect(await offerFor('今日はいい天気ですね', 'en')).toEqual({ from: 'ja', guess: false, ready: false }); expect(calls).toEqual([]);
  });
  it('finds out the language, tells how far the download is, keeps the lines, and works only once for the same words', async () => {
    const calls = browser({ tongue: 'fr' }), { offerFor, translated, loadedRound } = await load(), parts: number[] = [], text = 'Bonjour\n\ntout le monde', o = (await offerFor(text, 'ja'))!;
    expect(await translated(text, 'ja', o, (x) => parts.push(x))).toBe('[fr/ja] Bonjour\n\n[fr/ja] tout le monde'); expect(parts).toEqual([0, 0.5, 1, 0, 0.5, 1]); expect(loadedRound()).toBe(2);
    const before = calls.length; await translated(text, 'ja', o); expect(calls.length).toBe(before);
    // Now that everything is there, the next words need no download and their language is known.
    expect(await offerFor('Bonsoir tout le monde', 'ja')).toEqual({ from: 'fr', guess: false, ready: true }); expect(await offerFor('Bonsoir tout le monde', 'en')).toEqual({ from: 'fr', guess: false, ready: false });
  });
  it('can be asked again after the browser refused', async () => {
    browser({ have: ['detector', 'en/ja'], broken: 1 }); const { offerFor, translated } = await load(), o = (await offerFor('Good morning everybody', 'ja'))!; expect(o.ready).toBe(true);
    await expect(translated('Good morning everybody', 'ja', o)).rejects.toThrow(); expect(await translated('Good morning everybody', 'ja', o)).toBe('[en/ja] Good morning everybody');
  });
  it('offers nothing for a pair the browser does not know, or when the detector is not certain about Latin letters', async () => {
    browser({ have: ['detector'], tongue: 'nl' }); const a = await load(); expect(await a.offerFor('Goedemorgen allemaal', 'ja')).toBeNull();
    vi.resetModules(); browser({ have: ['detector'], tongue: 'fr', sure: 0.2 }); const b = await load(); expect(await b.offerFor('Gloup gloup gloup', 'en')).toBeNull(); expect(await b.offerFor('大家好，早安', 'ja')).toBeNull();
  });
});
