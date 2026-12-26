import { createRng, type Rng } from '../rng';
import type { Locale, LocalText } from '../types';
import type { Asked, Kind, Line } from './puzzles-kind';
import { chests, liars, who } from './puzzles-logic';
import { code, ferry, press, shop, stairs, switches } from './puzzles-numbers';
import { hats, line, photo, ring } from './puzzles-orders';
import { belt, gate, grid, lamps, mill } from './puzzles-patterns';
import { cargo, jobs, oven, route, shows } from './puzzles-plans';
import { TEXT, type KindId, type KindText, type Skin } from './puzzles-text';
import { fill, unfill, type Arg } from './puzzles-words';

export const KINDS: Record<KindId, Kind> = { liars, who, chests, code, ferry, shop, press, switches, photo, stairs, grid, gate, lamps, mill, belt, route, cargo, shows, jobs, oven, line, ring, hats };
/** The number that every question about a number gives as an example. It is never right. */
const EXAMPLE = '42';
/** What Q1 … Q5 are made of. */
export const FAMILIES: readonly KindId[][] = [['liars', 'who', 'chests'], ['code', 'ferry', 'shop', 'press', 'switches', 'photo', 'stairs'], ['grid', 'gate', 'lamps', 'mill', 'belt'], ['route', 'cargo', 'shows', 'jobs', 'oven'], ['line', 'ring', 'hats']];
/** A sound puzzle with its answer. `form` is filled into the sentence about the form of the answer, `best` is what the best plan brings. */
export interface Puzzle extends Asked { level: number; form: Arg[]; key: string; best?: number }

/** For Q1, Q2, Q3 and Q5 in any order. The plan of Q4 is always a big one: a good plan earns something as well, and the better one decides a tie. */
const LEVELS = [0, 1, 1, 2], PLAN = 3;
/** Five puzzles from a seed. Whatever has more than one right answer, a clue too many or is too easy is thrown away and drawn again. */
export function makePuzzles(seed: string): Puzzle[] {
  const r = createRng(`${seed}/puzzles`), levels = r.shuffle(LEVELS); levels.splice(PLAN, 0, 2);
  return FAMILIES.map((kinds, q) => { const kind = r.pick(kinds); return makePuzzle(r, kind, levels[q]!, r.int(TEXT[kind].skins.length)); });
}
export function makePuzzle(r: Rng, kind: KindId, level: number, skin: number): Puzzle {
  for (;;) {
    const d = KINDS[kind].make(r, level, skin); if (!d) continue;
    const p: Asked = { kind, skin, lines: d.lines, ask: d.ask ?? [] }, key = KINDS[kind].solve(p)[0]!, best = KINDS[kind].value?.(p)(key.split(' ')); if (key !== EXAMPLE) return { ...p, level, form: d.form ?? [], key, ...(best === undefined ? {} : { best }) };
  }
}

const skinOf = (p: { kind: KindId; skin: number }): Skin => TEXT[p.kind].skins[p.skin]!, template = (p: { kind: KindId; skin: number }, op: string): LocalText => skinOf(p).ops?.[op] ?? (TEXT[p.kind] as KindText).ops![op]!;
export const tellLine = (p: { kind: KindId; skin: number }, [op, ...args]: Line, l: Locale) => fill(template(p, op)[l], args, l);
/** The puzzle in words. */
export interface Told { title: string; story: string; clues: string[]; question: string; answer_form: string }
export const tell = (p: Puzzle, l: Locale): Told => { const s = skinOf(p), [story, ...clues] = p.lines as [Line, ...Line[]]; return { title: s.title[l], story: fill(s.story[l], story.slice(1), l), clues: clues.map((c) => tellLine(p, c, l)), question: fill(s.ask[l], p.ask, l), answer_form: fill(TEXT[p.kind].form[l], p.form, l) }; };
/** Reads a puzzle back from its words. This is how scripted players get to know it: from the same text as everybody. */
export function recall(t: Told, l: Locale): Asked | null {
  for (const kind of Object.keys(TEXT) as KindId[]) for (const [skin, s] of TEXT[kind].skins.entries()) {
    if (s.title[l] !== t.title) continue; const story = unfill(s.story[l], t.story, l), ask = unfill(s.ask[l], t.question, l), ops: Record<string, LocalText> = { ...(TEXT[kind] as KindText).ops, ...(s as Skin).ops };
    const clues = t.clues.map((c) => { for (const [op, text] of Object.entries(ops)) { const args = op.startsWith('why') ? null : unfill(text[l], c, l); if (args) return [op, ...args] as Line; } return null; });
    if (story && ask && !clues.includes(null)) return { kind, skin, lines: [['story', ...story], ...(clues as Line[])], ask };
  }
  return null;
}
