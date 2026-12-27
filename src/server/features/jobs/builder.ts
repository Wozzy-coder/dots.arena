import { say } from '../../../shared/i18n';
import { footprint, itemDef, placeError, ROOM_GRID, type Placed } from '../../../shared/items';
import { CLIENTS } from '../../../shared/jobs-content';
import type { Rng } from '../../../shared/rng';
import type { LocalText } from '../../../shared/types';
import type { Msg } from '../../../shared/view';
import { both, needList, needText, wrong, type Craft } from './craft';

/** What the client wants, as a relation between things in the room. */
export interface Wish { want: 'beside' | 'corner' | 'back' | 'side' | 'rug' | 'below' | 'apart'; a: string; b?: string; n?: number }
interface Room { who: LocalText; things: readonly string[] }
const { cols, rows } = ROOM_GRID, kind = (id: string) => itemDef(id)!.place!, sq = (id: string) => itemDef(id)!.w! * itemDef(id)!.d!;
/** Empty cells between two things: 0 = they touch or overlap, corner to corner counts as 1. */
function between(p: Placed, q: Placed) { const f = footprint(p), g = footprint(q), dx = Math.max(q.x - (p.x + f.w), p.x - (q.x + g.w), 0), dz = Math.max(q.z - (p.z + f.d), p.z - (q.z + g.d), 0), corner = (p.x + f.w === q.x || q.x + g.w === p.x) && (p.z + f.d === q.z || q.z + g.d === p.z); return corner ? 1 : Math.max(dx, dz); }
/** Is the wish met? */
export function met(w: Wish, things: readonly Placed[]): boolean {
  const p = things.find((t) => t.item === w.a), q = w.b ? things.find((t) => t.item === w.b) : undefined; if (!p || (w.b && !q)) return false; const f = footprint(p);
  switch (w.want) {
    case 'beside': return between(p, q!) === 0; case 'apart': return between(p, q!) >= w.n!; case 'back': return p.z === 0; case 'side': return p.x === 0 || p.x + f.w === cols;
    case 'corner': return p.z === 0 && (p.x === 0 || p.x + f.w === cols);
    case 'rug': { const g = footprint(q!); return p.x >= q!.x && p.z >= q!.z && p.x + f.w <= q!.x + g.w && p.z + f.d <= q!.z + g.d; }
    case 'below': return p.z === 0 && p.x < q!.x + footprint(q!).w && q!.x < p.x + f.w;
  }
}
/** Furnishes the room by chance, as a proof that it can be done. */
function furnish(things: readonly string[], rng: Rng): Placed[] | null {
  const done: Placed[] = []; for (const item of [...things].sort((a, b) => sq(b) - sq(a))) {
    const spots: Placed[] = []; for (const turn of kind(item) === 'wall' ? [0] as const : [0, 1] as const) for (let x = 0; x < cols; x++) for (let z = 0; z < (kind(item) === 'wall' ? 1 : rows); z++) { const p: Placed = { piece: item, item, x, z, turn }; if (!placeError(done, p)) spots.push(p); }
    if (!spots.length) return null; done.push(rng.pick(spots));
  }
  return done;
}
function wishes(things: Placed[], rng: Rng): Wish[] {
  const floor = things.filter((t) => kind(t.item) === 'floor'), of = (k: 'rug' | 'wall') => things.filter((t) => kind(t.item) === k), all: Wish[] = [
    ...floor.flatMap((p) => of('rug').map((r): Wish => ({ want: 'rug', a: p.item, b: r.item }))), ...floor.flatMap((p) => of('wall').map((w): Wish => ({ want: 'below', a: p.item, b: w.item }))),
    ...floor.flatMap((p, i) => floor.slice(i + 1).flatMap((q): Wish[] => { const d = between(p, q); return d === 0 ? [{ want: 'beside', a: p.item, b: q.item }] : d >= 3 ? [{ want: 'apart', a: p.item, b: q.item, n: 3 }] : []; })),
    ...floor.flatMap((p): Wish[] => (met({ want: 'corner', a: p.item }, things) ? [{ want: 'corner', a: p.item }] : met({ want: 'side', a: p.item }, things) ? [{ want: 'side', a: p.item }] : p.z === 0 ? [{ want: 'back', a: p.item }] : [])),
  ].filter((w) => met(w, things));
  // One of each sort at most, no thing in more than two wishes, and nothing said twice (whatever stands below a picture stands at the back wall): that makes a room and not a list.
  const out: Wish[] = [], used = new Map<string, number>(), twice = (w: Wish) => out.some((o) => o.a === w.a && ((o.want === 'below' && w.want === 'back') || (o.want === 'back' && w.want === 'below')));
  for (const w of rng.shuffle(all)) { const names = [w.a, w.b].filter((n) => n !== undefined); if (out.length === 4 || out.some((o) => o.want === w.want) || twice(w) || names.some((n) => (used.get(n) ?? 0) >= 2)) continue; out.push(w); names.forEach((n) => used.set(n, (used.get(n) ?? 0) + 1)); }
  return out;
}
const dream = (things: readonly string[], rng: Rng) => { let best: Wish[] = []; for (let i = 0; i < 80 && best.length < 4; i++) { const p = furnish(things, rng), w = p ? wishes(p, rng) : []; if (w.length > best.length) best = w; } return best; };
/** Can somebody live with all of this, with enough left to wish for? */
export const livable = (things: readonly string[], rng: Rng) => dream(things, rng).length >= 3;
export const wishMsg = (w: Wish): Msg => ({ key: `wish.${w.want}`, params: { a: itemDef(w.a)?.name ?? w.a, ...(w.b ? { b: itemDef(w.b)?.name ?? w.b } : {}), ...(w.n ? { n: w.n } : {}) } });
/** The room as text, seen from above, for somebody who sees no picture. */
const drawn = (things: readonly Placed[]) => Array.from({ length: rows }, (_, z) => Array.from({ length: cols }, (_, x) => { const at = (k: string) => things.findIndex((t) => { const f = footprint(t); return kind(t.item) === k && x >= t.x && x < t.x + f.w && z >= t.z && z < t.z + f.d; }), i = at('floor'); return i >= 0 ? String.fromCharCode(65 + i) : at('rug') >= 0 ? '~' : '.'; }).join(''));
/** What each kind of wish asks for, exactly as it is checked. */
const MEANS: Record<Wish['want'], string> = {
  beside: 'the two touch along an edge', apart: 'at least so many empty cells lie between the two; things that only meet at a corner are 1 apart', back: 'it stands in row 0', side: 'it touches the left or the right wall',
  corner: 'it stands in row 0 and touches the left or the right wall', rug: 'all of it stands on the rug', below: 'it stands in row 0 and shares a column with the thing on the wall',
};
/** Reads "sofa 0 0 1": thing, column, row, quarter turns. Commas and brackets do no harm. */
function read(lines: string[], things: readonly string[]): Placed[] {
  const out = lines.map((l): Placed => { const [item = '', ...n] = l.trim().split(/[\s,;:()=]+/).filter(Boolean), [x = NaN, z = 0, turn = 0] = n.map((v) => Number(v.replace(/^[a-z]+/i, ''))); if (!things.includes(item) || ![x, z, turn].every(Number.isInteger)) throw wrong({ line: l, expected: '"<thing> <column> <row> <turn>", for example "sofa 0 0 0"', things }); return { piece: item, item, x, z: kind(item) === 'wall' ? 0 : z, turn: (((turn % 4) + 4) % 4) as Placed['turn'] }; });
  const missing = things.filter((t) => !out.some((p) => p.item === t)); if (missing.length || out.length !== things.length) throw wrong({ ...(missing.length ? { missing } : { twice: out.map((p) => p.item).filter((x, i, all) => all.indexOf(x) !== i) }), needed: 'every thing exactly once' }); return out;
}
/** Furnishes a room for somebody with wishes. */
export const builder: Craft<Room, { wishes: Wish[] }> = {
  social: false, tries: 6,
  offer: (_a, rng, order) => (order ? { who: both(order.about), things: order.things ?? CLIENTS[0]!.things } : rng.pick(CLIENTS)),
  task: (_a, o, rng) => ({ wishes: dream(o.things, rng) }),
  words: (o) => ({ who: o.who }),
  brief: (c, o, t) => ({
    client: o.who[c.locale], room: { columns: cols, rows, explained: `Column 0 is on the left, row 0 at the back wall. A thing covers its columns and rows from its back left cell. Columns 1-6 of rows 3-4 stay free, people walk there; only rugs may lie there. Turn 1 swaps width and depth.` },
    things: o.things.map((id) => { const d = itemDef(id)!; return { thing: id, name: d.name[c.locale], ...(d.place === 'wall' ? { hangs_on_the_back_wall: true, width: d.w } : { width: d.w, depth: d.d, ...(d.place === 'rug' ? { rug: 'may lie under other things' } : {}) }) }; }),
    wishes: t.wishes.map((w) => say(c.locale, wishMsg(w))), meaning: Object.fromEntries(t.wishes.map((w) => [w.want, MEANS[w.want]])),
    hand_in: 'submit_task with data: one line for each thing, "<thing> <column> <row> <turn>" (on the wall only the column counts), and text: a name for the room and the idea behind it, 20-400 characters.',
  }),
  check(c, o, t, h) {
    const text = needText(h, 20, 400, 'a name for the room and the idea behind it'), things = read(needList(h.data, 'data', undefined, 'one line for each thing'), o.things), legend = Object.fromEntries(things.flatMap((p, i) => (kind(p.item) === 'floor' ? [[String.fromCharCode(65 + i), p.item]] : []))), room = { room: drawn(things), legend: { ...legend, '~': 'rug' } };
    const bad = things.flatMap((p, i) => { const why = placeError(things.slice(0, i), p); return why ? [{ thing: p.item, why }] : []; }); if (bad.length) throw wrong({ does_not_fit: bad, ...room }); const open = t.wishes.filter((w) => !met(w, things)); if (open.length) throw wrong({ not_met: open.map((w) => say(c.locale, wishMsg(w))), ...room });
    return { text, things: things.map((p) => [p.item, p.x, p.z, p.turn]) };
  },
  show: (_a, _o, t, w) => ({ kind: 'room', things: (w.things as [string, number, number, Placed['turn']][]).map(([item, x, z, turn]) => ({ piece: item, item, x, z, turn })), wishes: t.wishes.map(wishMsg), text: w.text as string }),
};
