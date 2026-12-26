import type { Locale, LocalText } from '../types';
import type { Msg, MsgParam } from '../view';
import { en as coreEn } from './en';
import { ja as coreJa } from './ja';
import * as parts from './parts';

type Parts = typeof parts;
export type Key = keyof typeof coreEn | { [P in keyof Parts]: keyof Parts[P]['en'] & string }[keyof Parts];
const merge = (l: Locale, core: Record<string, string>) => Object.assign({}, core, ...Object.values(parts).map((p) => p[l])) as Record<string, string>;
/** To add a language: extend LOCALES in types.ts, add a dictionary here and a column in every part. Game logic does not change. */
const DICTS: Record<Locale, Record<string, string>> = { en: merge('en', coreEn), ja: merge('ja', coreJa) };
export const LOCALE_LABEL: Record<Locale, { short: string; name: string }> = { ja: { short: 'JA', name: '日本語' }, en: { short: 'EN', name: 'English' } };
export const hasKey = (k: string): k is Key => Object.hasOwn(DICTS.en, k);
export const allKeys = () => Object.keys(DICTS.en) as Key[];
/** Everything in one language, parts included. For tests and tools. */
export const dictionary = (l: Locale): Readonly<Record<string, string>> => DICTS[l];
/** First supported language wins; anything unsupported falls back to English. */
export function pickLocale(prefs: readonly string[]): Locale { for (const p of prefs) { const l = p.toLowerCase().split('-')[0]!; if (Object.hasOwn(DICTS, l)) return l as Locale; } return 'en'; }

const param = (l: Locale, v: MsgParam): string => (typeof v === 'object' ? ('key' in v ? translate(l, v.key) : (v as LocalText)[l]) : String(v));
export function translate(l: Locale, key: string, params?: Msg['params']): string {
  const s = hasKey(key) ? DICTS[l][key]! : key;
  return params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] === undefined ? m : param(l, params[k]))) : s;
}
export const say = (l: Locale, m: Msg) => translate(l, m.key, m.params);
