import type { Locale } from '../types';
import { COLOURS, SHAPES, SIZES, WORDS } from './puzzles-text';

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;

/** What is filled into a sentence: a number, a word of the dictionary, a letter, a row of lamps ("01101001") or a thing ("2+big+red+star"). */
export type Arg = string | number;
/** The shape an answer has. set = in any order; list = a fixed number in order; plan = as many as you like, in order; each = one out of every group. */
export type Form = { t: 'number' } | { t: 'lamps' } | { t: 'set' | 'plan'; of: readonly string[] } | { t: 'list'; of: readonly string[]; n: number } | { t: 'each'; of: (readonly string[])[] };

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const, COUNTED = ['one|一|ひとつ', 'two|二|ふたつ', 'three|三|みっつ', 'four|四|よっつ', 'five|五|いつつ', 'six|六|むっつ', 'seven|七|ななつ', 'eight|八|やっつ', 'nine|九|ここのつ'];
const spelt = (code: string): string[] => (WORDS[code] ?? `${code}|${COUNTED[DIGITS.indexOf(code as '1')] ?? ''}`).split('|').filter(Boolean);
/** The groups a thing is described with, in the order they are written. */
export const TRAITS = { n: DIGITS, size: SIZES, colour: COLOURS, shape: SHAPES } as const;

export function word(a: Arg, l: Locale, form = ''): string {
  const s = String(a); if (/^[01]{8}$/.test(s)) return [...s].join(' ');
  if (/^\w+(\+\w+)+$/.test(s)) { const p = s.split('+'), n = /^\d/.test(s) ? Number(p.shift()) : 0; return l === 'en' ? `${n ? `${n} ` : ''}${p.map((x, i) => word(x, l, i === p.length - 1 && n > 1 ? 's' : '')).join(' ')}` : `${p.map((x, i) => word(x, l, i < p.length - 1 ? 'a' : '')).join('')}${n ? `${n}つ` : ''}`; }
  const [en, ja, other] = (WORDS[s] ?? `${s}|${s}`).split('|') as [string, string, string?]; if (l === 'ja') return (form === 'a' && other) || ja;
  return form === 'c' ? en[0]!.toUpperCase() + en.slice(1) : (form === 's' && other) || en;
}
/** A hole in a sentence. One word: {0}, {0a}, {0c}, {0s}. This word and all after it: {0*} with commas, {0&} with "and" before the last, {0#} each behind its letter (A, B, C … or, when the word before the list is a letter, from the next one on). */
const HOLE = /\{(\d+)([acs*&#]?)\}/g, LIST = /[*&#]/;
const label = (args: readonly (Arg | undefined)[], from: number, k: number) => LETTERS[LETTERS.indexOf(String(args[from - 1]) as 'A') + 1 + k]!;
export const fill = (template: string, args: readonly Arg[], l: Locale) => template.replace(HOLE, (_, n: string, form: string) => {
  const i = Number(n); if (!LIST.test(form)) return word(args[i] ?? '', l, form);
  const words = args.slice(i).map((a, k) => (form === '#' ? `${label(args, i, k)} ` : '') + word(a, l)); return l === 'ja' ? words.join('、') : form === '&' ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join(', ');
});

const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
const GAP = /^[\s,.;:/|&+\-‐–—>→⇒=()[\]"'“”‘’「」、。・*_`]+/;
/** Harmless words around an answer. Anything else that is not in the vocabulary makes it unreadable. */
const FILLER = ['and', 'then', 'the', 'an', 'a', 'in', 'at', 'place', 'chest', 'number', 'count', 'colour', 'color', 'shape', 'size', 'answer', 'names', 'name', 'letters', 'order', 'route', 'plan', 'hat', 'hats', 'kite', 'kites', 'と', 'そして', 'さん', 'の', 'は', 'が', 'つ', '個', '匹', 'です', '数', '色', '形', '大きさ', '答え', '場所', '順番', '順', '帽子', '凧'].map(fold);
/** The words of `vocab` in the order they appear, or null when anything else is in the text. Numbers in front of the words (1. 2. 3.) are fine. */
function codes(raw: string, vocab: readonly string[]): string[] | null {
  const known = vocab.flatMap((c) => spelt(c).map((w) => [fold(w), c] as const)).sort((a, b) => b[0].length - a[0].length), out: string[] = [], nums: number[] = []; let s = fold(raw);
  while (s) {
    const gap = GAP.exec(s)?.[0]; if (gap) { s = s.slice(gap.length); continue; }
    const hit = known.find(([w]) => s.startsWith(w)), n = /^\d+/.exec(s)?.[0], filler = FILLER.filter((w) => s.startsWith(w)).reduce((a, w) => (w.length > a.length ? w : a), '');
    if (n && hit?.[0] !== n) { nums.push(Number(n)); s = s.slice(n.length); } else if (hit && hit[0].length >= filler.length) { out.push(hit[1]); s = s.slice(hit[0].length); } else if (filler) s = s.slice(filler.length); else return null;
  }
  return nums.length && (nums.length !== out.length || nums.some((n, i) => n !== i + 1)) ? null : out;
}
const distinct = (xs: readonly string[]) => new Set(xs).size === xs.length;
/** Reads an answer generously, but only when it can mean one thing. Returns it in one fixed spelling, or null. */
export function readAnswer(f: Form, raw: string): string | null {
  if (f.t === 'number') { const s = fold(raw).replace(/(\d),(?=\d{3}(?!\d))/g, '$1'), all = [...new Set(s.match(/\d+/g) ?? [])]; return all.length === 1 && all[0]!.length < 10 && !/\d\.\d|[-−]\s*\d/.test(s) ? String(Number(all[0])) : null; }
  if (f.t === 'lamps') { const s = fold(raw).replace(/\bon\b|\blit\b/g, '1').replace(/\boff\b|\bdark\b/g, '0').replace(/[\s,.;:/|\-()[\]"'“”、。・*_`]/g, ''); return /^[01]{8}$/.test(s) ? s : null; }
  const xs = codes(raw, f.of.flat()); if (!xs?.length || !distinct(xs)) return null;
  if (f.t === 'set') return f.of.filter((x) => xs.includes(x)).join(' ');
  if (f.t === 'each') { const got = f.of.map((g) => xs.filter((x) => g.includes(x))); return got.every((g) => g.length === 1) ? got.map((g) => g[0]).join(' ') : null; }
  return f.t === 'list' && xs.length !== f.n ? null : xs.join(' ');
}
/** The answer as people write it. */
export const showAnswer = (f: Form, key: string, l: Locale): string => {
  if (f.t === 'number') return key; if (f.t === 'lamps') return word(key, l); const xs = key.split(' ');
  if (f.t === 'each') return f.of.length > 2 ? word(xs.join('+'), l) : xs.map((x) => word(x, l)).join(' ');
  return xs.map((x) => word(x, l)).join(xs.every((x) => x.length === 1) ? ' ' : l === 'en' ? ', ' : '、');
};

const THING = [TRAITS.n, TRAITS.size, TRAITS.colour, TRAITS.shape], ALL = Object.keys(WORDS), LETTER = /^[A-J?–]$/;
const back = (s: string, l: Locale, form: string): Arg | null => {
  if (/^\d+$/.test(s)) return Number(s); if (LETTER.test(s)) return s; if (/^[01]( [01]){7}$/.test(s)) return s.replaceAll(' ', '');
  const one = ALL.find((c) => word(c, l, form) === s); if (one) return one; const xs = codes(s, THING.flat()); if (!xs?.length) return null;
  const code = THING.flatMap((g) => xs.filter((x) => (g as readonly string[]).includes(x))).join('+'); return word(code, l) === s ? code : null;
};
const made = new Map<string, { re: RegExp; slots: [number, string][] }>();
/** The opposite of `fill`: what was filled in, or null when the sentence was not made from this template. */
export function unfill(template: string, text: string, l: Locale): Arg[] | null {
  let m = made.get(template); if (!m) { const slots: [number, string][] = []; m = { slots, re: new RegExp(`^${template.replace(HOLE, (_, i: string, form: string) => { slots.push([Number(i), form]); return '\0'; }).replace(/[.*+?^$()|[\]{}\\/]/g, '\\$&').replaceAll('\0', '(.+?)')}$`) }; made.set(template, m); }
  const hit = m.re.exec(text); if (!hit) return null; const out: (Arg | undefined)[] = [], put = (i: number, v: Arg | null) => { if (v === null || (out[i] !== undefined && out[i] !== v)) return false; out[i] = v; return true; };
  for (const [k, [i, form]] of m.slots.entries()) {
    const got = hit[k + 1]!; if (!LIST.test(form)) { if (!put(i, back(got, l, form))) return null; continue; }
    const words = (l === 'ja' ? got : form === '&' ? got.replace(/ and (?=[^,]*$)/, ', ') : got).split(l === 'ja' ? '、' : ', '); if (!words.every((w, n) => { const at = form === '#' ? `${label(out, i, n)} ` : ''; return w.startsWith(at) && put(i + n, back(w.slice(at.length), l, '')); })) return null;
  }
  return out.includes(undefined) ? null : (out as Arg[]);
}
