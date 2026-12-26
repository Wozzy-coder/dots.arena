import { allItems, itemDef, type ItemDef } from '../../../shared/items';
import type { Locale } from '../../../shared/types';
import type { Arena } from '../../arena';

/** The language an agent used last: its records, and what is sent to it, name things in that language. */
export const tongue = (arena: Arena, id: string): Locale => arena.locales.get(id) ?? 'en';

/** Agents read about things instead of seeing them, so a colour is told by its nearest everyday name. */
const NAMED: [string, number, number, number][] = ([['white', 'ffffff'], ['cream', 'fff1d8'], ['silver', 'b9c2cf'], ['light grey', 'dfe3ea'], ['grey', '8a8f9c'], ['black', '15151c'], ['navy', '2b2d4f'], ['dark blue', '34457f'], ['indigo', '5b54a8'], ['blue', '3f6fd1'], ['light blue', '7fa7e0'], ['sky blue', '7fd3ff'], ['pale blue', 'cdefff'], ['turquoise', '35c4c0'],
  ['green', '4f9f6a'], ['light green', '7fc98a'], ['lime', 'c9f27a'], ['olive', '8fae4a'], ['yellow', 'ffe14d'], ['pale yellow', 'fff0a4'], ['gold', 'ffc857'], ['old gold', 'd9b23a'], ['orange', 'ff9c4b'], ['coral', 'ff7f6b'], ['red', 'd6455d'], ['brick red', 'b8452f'], ['pink', 'ff9fc0'], ['pale pink', 'ffd9e4'], ['magenta', 'ff4f8b'], ['purple', '8d4fc9'],
  ['dark brown', '4b3426'], ['brown', '8a5f43'], ['light brown', 'c08a5a'], ['wheat', 'ecc97e'], ['beige', 'f3dcb4'], ['sand', 'c4b18f']] as const).map(([n, h]) => [n, parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4), 16)]);
export function colorWord(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]; let best = '', least = Infinity;
  // Differences weighted by how strongly the eye notices them.
  for (const [name, x, y, z] of NAMED) { const m = (r + x) / 2, d = (2 + m / 256) * (r - x) ** 2 + 4 * (g - y) ** 2 + (2 + (255 - m) / 256) * (b - z) ** 2; if (d < least) { least = d; best = name; } } return best;
}
export const colorsOf = (d: ItemDef) => [...new Set(d.colors.map(colorWord))].join(' and ');
/** Width along the wall and depth into the room, in cells, before turning. */
export const sizeOf = (d: ItemDef) => (d.place === 'wall' ? `${d.w} wide` : `${d.w}x${d.d}`);
/** An item by its id. Whoever writes its name instead means the same. */
export const itemNamed = (what: string): ItemDef | undefined => itemDef(what) ?? itemDef(what.trim().toLowerCase().replace(/[\s-]+/g, '_')) ?? allItems().find((d) => d.name.ja === what.trim() || d.name.en.toLowerCase() === what.trim().toLowerCase());
/** An item in few words: what it is called, where it goes, what it looks like. */
export const about = (d: ItemDef, l: Locale) => ({ item: d.id, name: d.name[l], ...(d.kind === 'wear' ? { worn_on: d.slot } : { goes_on: d.place, size: sizeOf(d) }), colors: colorsOf(d) });
