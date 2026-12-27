/**
 * Translation by the visitor's own browser (the built-in Translator and LanguageDetector). The words stay on the device: no server, no key, no request.
 * This file knows what language words are in and what the browser can do with it. How it looks is in Translate.tsx.
 */
type State = 'unavailable' | 'downloadable' | 'downloading' | 'available';
interface Watched { monitor?: (m: { addEventListener(type: 'downloadprogress', f: (e: { loaded: number; total?: number }) => void): void }) => void }
interface Pair { sourceLanguage: string; targetLanguage: string }
interface Detector { detect(text: string): Promise<{ detectedLanguage?: string; confidence?: number }[]> }
interface Interpreter { translate(text: string): Promise<string> }
interface BuiltIn { Translator?: { availability(p: Pair): Promise<State>; create(p: Pair & Watched): Promise<Interpreter> }; LanguageDetector?: { availability(): Promise<State>; create(o: Watched): Promise<Detector> } }
const browser = globalThis as BuiltIn, base = (lang: string) => lang.split('-')[0]!;
/** How much of a download has arrived, from 0 to 1. */
export type Loading = (part: number) => void;
const watched = (f?: Loading): Watched => (f ? { monitor: (m) => m.addEventListener('downloadprogress', (e) => f(e.loaded / (e.total || 1))) } : {});
/** Remembers a limited number of answers. */
const keep = <T>(most: number) => { const all = new Map<string, T>(); return { get: (k: string) => all.get(k), del: (k: string) => { all.delete(k); }, set(k: string, v: T) { if (all.size >= most) all.clear(); all.set(k, v); return v; } }; };

export const canTranslate = () => typeof browser.Translator?.create === 'function';

/** What the letters alone say. `sure`: only this language is written like that. Null when there are too few letters to say anything. A character of a syllable or an idea counts as three letters. */
export function byScript(text: string): { lang: string; sure: boolean } | null {
  const words = text.replace(/https?:\/\/\S+/g, ''), n = (re: RegExp) => words.match(re)?.length ?? 0, kana = n(/[\p{sc=Hira}\p{sc=Kana}]/gu), han = n(/\p{sc=Han}/gu);
  const found = ([['ja', kana ? (kana + han) * 3 : 0, true], ['ko', n(/\p{sc=Hang}/gu) * 3, true], ['zh', kana ? 0 : han * 3, false], ['th', n(/\p{sc=Thai}/gu), true], ['en', n(/\p{sc=Latn}/gu), false], ['ru', n(/\p{sc=Cyrl}/gu), false], ['ar', n(/\p{sc=Arab}/gu), false], ['hi', n(/\p{sc=Deva}/gu), false]] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
  return found[1] < 6 ? null : { lang: found[0], sure: found[2] };
}

// Buttons say whether something has to be downloaded first. Once that is done for one of them, all of them are told.
let round = 0; const told = new Set<() => void>(); const tell = () => { round++; told.forEach((f) => f()); };
export const onLoaded = (f: () => void) => { told.add(f); return () => { told.delete(f); }; }, loadedRound = () => round;

let detector: Promise<Detector> | undefined, detectorState: Promise<State> | undefined, queue: Promise<unknown> = Promise.resolve(); const heard = keep<Promise<string | null>>(500);
/** The detector, if the browser has it. It is downloaded only when `load` is given, that is when the visitor asked for a translation. */
async function detectorOf(load?: Loading): Promise<Detector | null> {
  const L = browser.LanguageDetector; if (!L) return null; const first = !detector;
  if (first && !load && (await (detectorState ??= L.availability().catch(() => 'unavailable' as const))) !== 'available') return null;
  try { const d = await (detector ??= L.create(watched(load))); if (first && load) tell(); return d; } catch { detector = undefined; return null; }
}
const idle = () => new Promise<void>((r) => { if (typeof requestIdleCallback === 'function') requestIdleCallback(() => r(), { timeout: 1000 }); else setTimeout(r); });
/** The language of a text, or null if the detector is not certain. One text after the other and between other work, so that a long page stays as quick as it is. */
function languageOf(text: string, d: Detector): Promise<string | null> {
  return heard.get(text) ?? heard.set(text, (queue = queue.then(idle).then(() => d.detect(text.slice(0, 600))).then((r) => { const best = r[0]; return best?.detectedLanguage && best.detectedLanguage !== 'und' && (best.confidence ?? 1) >= 0.5 ? best.detectedLanguage : null; }, () => null)) as Promise<string | null>);
}

export interface Offer { from: string; /** Only the script was looked at so far. */ guess: boolean; /** Nothing has to be downloaded. */ ready: boolean }
const pairs = keep<Promise<State>>(100), pairOf = (from: string, to: string) => { const T = browser.Translator, k = `${from}/${to}`; return pairs.get(k) ?? pairs.set(k, T ? T.availability({ sourceLanguage: from, targetLanguage: to }).catch(() => 'unavailable' as const) : Promise.resolve('unavailable')); };
/** Whether these words can be translated for somebody who reads `to`. Null when they are in that language already, when that is not known, or when the browser cannot do it. */
export async function offerFor(text: string, to: string): Promise<Offer | null> {
  const s = canTranslate() ? byScript(text) : null; if (!s || (s.sure && s.lang === to)) return null; let from = s.lang, guess = false;
  if (!s.sure) {
    const d = await detectorOf(), known = d && (await languageOf(text, d)); if (known && base(known) === to) return null;
    // Latin letters may well be the reader's own language, and so may Chinese characters for a Japanese reader.
    if (known) from = known; else if (s.lang === to || (s.lang === 'zh' && to === 'ja')) return null; else guess = true;
  }
  const state = await pairOf(from, to); return state === 'unavailable' ? null : { from, guess, ready: state === 'available' && !(guess && browser.LanguageDetector) };
}

const interpreters = keep<Promise<Interpreter>>(12), done = keep<Promise<string>>(300);
/** The words in the language of the reader. Fails when the browser refuses or a download breaks off; asking again starts over. */
export function translated(text: string, to: string, offer: Offer, load?: Loading): Promise<string> {
  const k = `${to}\n${text}`, work = async () => {
    let { from } = offer; if (offer.guess) { const d = await detectorOf(load ?? (() => undefined)), known = d && (await languageOf(text, d)); if (known && base(known) !== to) from = known; }
    const p = `${from}/${to}`, fresh = !interpreters.get(p), making = interpreters.get(p) ?? interpreters.set(p, browser.Translator!.create({ sourceLanguage: from, targetLanguage: to, ...watched(load) }));
    let i: Interpreter; try { i = await making; } catch (e) { interpreters.del(p); throw e; } if (fresh) { pairs.set(p, Promise.resolve('available')); tell(); }
    const out: string[] = []; for (const line of text.split('\n')) out.push(line.trim() ? await i.translate(line) : ''); return out.join('\n');
  };
  const old = done.get(k); if (old) return old; const now = done.set(k, work()); now.catch(() => done.del(k)); return now;
}
