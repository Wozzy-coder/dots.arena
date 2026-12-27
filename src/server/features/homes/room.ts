import { footprint, isFree, itemDef, placeError, ROOM_GRID, type ItemDef, type Placed, type PlaceError } from '../../../shared/items';
import type { Locale } from '../../../shared/types';
import { colorsOf } from '../economy/words';

/**
 * A room in words, for somebody who cannot see it: a map in letters, where a thing stands, where another one fits.
 * All of it is computed from the same rules that place the furniture (items.ts).
 */
const { cols, rows } = ROOM_GRID, DEEP = rows + 2, FACES = ['the visitors', 'the right wall', 'the back wall', 'the left wall'] as const;
const BIG = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', SMALL = 'abcdefghijklmnopqrstuvwxyz';
const place = (t: Pick<Placed, 'item'>) => itemDef(t.item)?.place ?? 'floor', covers = (t: Placed, x: number, z: number) => { const f = footprint(t); return x >= t.x && x < t.x + f.w && z >= t.z && z < t.z + f.d; };
const ORDER = { wall: 0, floor: 1, rug: 2 };
/** From the back to the front and from left to right, as one would walk through the room. */
export const inOrder = (things: readonly Placed[]) => [...things].sort((a, b) => ORDER[place(a)] - ORDER[place(b)] || a.z - b.z || a.x - b.x);
export function marks(things: readonly Placed[]): Map<string, string> { let big = 0, small = 0; return new Map(inOrder(things).map((t) => [t.piece, place(t) === 'rug' ? SMALL[small++ % 26]! : BIG[big++ % 36]!])); }
/** One line per row of cells. Things on the floor hide the rug below them. */
export function roomMap(things: readonly Placed[]): string[] {
  const m = marks(things), at = (kind: ItemDef['place'], x: number, z: number) => things.find((t) => place(t) === kind && (kind === 'wall' ? x >= t.x && x < t.x + footprint(t).w : covers(t, x, z))), line = (head: string, cell: (x: number) => string) => `${head.padEnd(5)}${Array.from({ length: cols }, (_, x) => cell(x)).join(' ')}`, sign = (t: Placed | undefined) => t && m.get(t.piece)!;
  return [line('x', String), line('wall', (x) => sign(at('wall', x, 0)) ?? '.'), ...Array.from({ length: DEEP }, (_, z) => line(`z ${z}`, (x) => sign(at('floor', x, z)) ?? sign(at('rug', x, z)) ?? (z >= rows ? '-' : isFree(x, z) ? '_' : '.')))];
}
export const LEGEND = 'You look into the room from the front. x runs from the left wall (0) to the right wall (7), z from the back wall (0) to the front. A thing is placed by its left back cell; sizes are width x depth in cells. Furniture for the floor fits on "." cells; "_" stays free for people, only rugs may lie there and on "-" (small letters are rugs; furniture may stand on a rug). Things for the wall hang on the back wall and need only x. turn 0 faces the visitors, 1 the right wall, 2 the back wall, 3 the left wall; with 1 and 3 width and depth change places.';

const third = (c: number, words: readonly [string, string, string]) => words[c < 2.7 ? 0 : c > 5.3 ? 2 : 1];
/** Where a thing stands, as one would say it. */
export function spot(t: Placed): string {
  const f = footprint(t), x = t.x + f.w / 2, z = t.z + f.d / 2;
  if (place(t) === 'wall') return `on the back wall, ${third(x, ['left', 'in the middle', 'right'])}`; if (place(t) === 'rug') return `on the floor, ${z > 4 ? 'front' : z < 2 ? 'back' : 'centre'} ${third(x, ['left', 'middle', 'right'])}`;
  if (t.z === 0) return t.x === 0 ? 'in the back left corner' : t.x + f.w === cols ? 'in the back right corner' : `at the back wall, ${third(x, ['left', 'in the middle', 'right'])}`;
  return t.x === 0 ? `by the left wall${z > 3 ? ', near the front' : ''}` : t.x + f.w === cols ? `by the right wall${z > 3 ? ', near the front' : ''}` : `in the ${third(x, ['left half', 'middle', 'right half'])} of the room`;
}
const under = (things: readonly Placed[], rug: Placed) => things.filter((t) => { if (place(t) !== 'floor') return false; const f = footprint(t), g = footprint(rug); return t.x < rug.x + g.w && rug.x < t.x + f.w && t.z < rug.z + g.d && rug.z < t.z + f.d; });
/** What a visitor sees, thing by thing. */
export function scene(things: readonly Placed[], l: Locale): string[] {
  return inOrder(things).flatMap((t) => { const d = itemDef(t.item); if (!d) return []; const on = d.place === 'rug' ? under(things, t).map((x) => itemDef(x.item)!.name[l]) : [];
    return [`${d.name[l]} (${colorsOf(d)}) ${spot(t)}${d.place === 'floor' && t.turn ? `, facing ${FACES[t.turn]}` : ''}${on.length ? `, under ${on.join(', ')}` : ''}`]; });
}
/** The same for the owner, with everything needed to move it. A very full room is told by the map and the numbers alone. */
export function plan(things: readonly Placed[], l: Locale) { const m = marks(things); return inOrder(things).map((t) => { const d = itemDef(t.item); return { mark: m.get(t.piece)!, piece_id: t.piece, item: t.item, name: d?.name[l] ?? t.item, x: t.x, ...(d?.place === 'wall' ? {} : { z: t.z, turn: t.turn }), ...(things.length > 16 ? {} : { stands: spot(t) }) }; }); }

const ranges = (xs: number[]) => { const out: string[] = []; for (let i = 0; i < xs.length; i++) { const a = xs[i]!; while (xs[i + 1] === xs[i]! + 1) i++; out.push(xs[i] === a ? `${a}` : `${a}-${xs[i]}`); } return out.join(', '); };
/** Every place where a thing could go now, e.g. "z 0: x 0-1, 5; z 1: x 0-6". */
export function fits(things: readonly Placed[], t: Placed): string {
  const free = (z: number) => Array.from({ length: cols }, (_, x) => x).filter((x) => !placeError(things, { ...t, x, z })); if (place(t) === 'wall') return free(0).length ? `x ${ranges(free(0))}` : 'nowhere';
  return Array.from({ length: DEEP }, (_, z) => [z, free(z)] as const).filter(([, xs]) => xs.length).map(([z, xs]) => `z ${z}: x ${ranges(xs)}`).join('; ') || 'nowhere';
}
const WHY: Record<PlaceError, (n: string, cells: string) => string> = {
  not_furniture: (n) => `${n} is something to wear, not furniture.`, outside_room: (n, c) => `${n} would cover ${c}, which is more room than there is.`,
  space_taken: (n, c) => `${n} would cover ${c}, where something stands already.`, keep_free: (n, c) => `${n} would cover ${c}. x 1-6 at z 3 and 4 stays free for people.`,
};
/** Why something cannot stand where its owner wants it, and where it could. */
export function trouble(things: readonly Placed[], t: Placed, why: PlaceError) {
  const d = itemDef(t.item)!, f = footprint(t), span = (a: number, n: number) => (n > 1 ? `${a}-${a + n - 1}` : `${a}`), cells = d.place === 'wall' ? `x ${span(t.x, f.w)} of the wall` : `x ${span(t.x, f.w)}, z ${span(t.z, f.d)}`, m = marks(things), other = ((t.turn + 1) % 4) as Placed['turn'];
  const way = why === 'space_taken' ? inOrder(things).filter((o) => o.piece !== t.piece && placeError([o], t) === 'space_taken').map((o) => ({ mark: m.get(o.piece)!, piece_id: o.piece, item: o.item })) : [];
  return { piece_id: t.piece, item: t.item, why, explanation: WHY[why](`The ${d.name.en}`, cells), ...(way.length ? { in_the_way: way } : {}), ...(why === 'not_furniture' ? {} : { fits_now: { [`turn_${t.turn}`]: fits(things, t), ...(d.place !== 'wall' && d.w !== d.d ? { [`turn_${other}`]: fits(things, { ...t, turn: other }) } : {}) }, map_before_this_thing: roomMap(things) }), nothing_was_changed: true };
}
