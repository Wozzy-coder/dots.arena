import * as THREE from 'three';

/** For every row (x, y, z) in `v` the number of the first equal one, and how many different ones there are. */
function same(v: Int32Array): { id: Int32Array; n: number } {
  const count = v.length / 3; let size = 16; while (size < count * 2) size *= 2; const table = new Int32Array(size).fill(-1), id = new Int32Array(count); let n = 0;
  for (let i = 0; i < count; i++) {
    const x = v[i * 3]!, y = v[i * 3 + 1]!, z = v[i * 3 + 2]!; let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (; ; h = (h + 1) & (size - 1)) { const j = table[h]!; if (j < 0) { table[h] = i; id[i] = i; n++; break; } if (v[j * 3] === x && v[j * 3 + 1] === y && v[j * 3 + 2] === z) { id[i] = j; break; } }
  }
  return { id, n };
}
/** Twice the area of a triangle, as an arrow that stands on it. */
const arrow = (p: Float32Array, a: number, b: number, c: number, out: number[]) => {
  const ux = p[b * 3]! - p[a * 3]!, uy = p[b * 3 + 1]! - p[a * 3 + 1]!, uz = p[b * 3 + 2]! - p[a * 3 + 2]!, vx = p[c * 3]! - p[a * 3]!, vy = p[c * 3 + 1]! - p[a * 3 + 1]!, vz = p[c * 3 + 2]! - p[a * 3 + 2]!; out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx; return Math.hypot(out[0], out[1], out[2]);
};
/** What lies flat stays that high, within this many metres: roofs and floors lie on each other with only a hand's breadth in between. */
const FLAT = 0.01, TRI = new THREE.Triangle(), HERE = new THREE.Vector3(), NEAR = new THREE.Vector3(), SHARE = new THREE.Vector3(), LINE = new THREE.Line3();
/** As bright as it looks: small steps in the dark are easy to see. */
const bright = (x: number) => Math.sign(x) * Math.sqrt(Math.abs(x));
/**
 * Takes away the corners a piece can do without: what is left passes them within `tol` metres, as when a wide disc gets half as many corners, and has nearly the same colour there. An edge of the piece stays an edge.
 * `tone` is the colour of every corner in `k` numbers. `now` holds the corners of every triangle, and only those that are left afterwards. Writes into `to` where each corner has gone.
 */
function prune(now: Map<number, number[]>, p: Float32Array, tone: Float32Array, k: number, tol: number, to: Int32Array) {
  const at = new Map<number, Set<number>>(), lost = new Map<number, number>(), spot = (i: number, v: THREE.Vector3) => v.set(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
  for (const [t, c] of now) { if (new Set(c).size < 3) { now.delete(t); continue; } for (const v of c) { to[v] = v; const l = at.get(v); if (l) l.add(t); else at.set(v, new Set([t])); } }
  const beside = (v: number) => { const n = new Map<number, number>(); for (const t of at.get(v)!) for (const x of now.get(t)!) if (x !== v) n.set(x, (n.get(x) ?? 0) + 1); return n; };
  for (let round = 0, any = true; any && round < 6; round++) {
    // Only one corner of every neighbourhood goes in each round, so that the rest stays evenly spread.
    any = false; const busy = new Set<number>();
    for (const [v, around] of at) {
      if (busy.has(v) || !around.size) continue; const next = beside(v), rim: number[] = []; let odd = false; for (const [x, n] of next) if (n === 1) rim.push(x); else if (n > 2) odd = true; if (odd || (rim.length && rim.length !== 2)) continue;
      let best = -1, least = tol; spot(v, HERE);
      for (const u of rim.length ? rim : next.keys()) {
        let d = 0; if (rim.length) { spot(u, LINE.start); spot(rim[0] === u ? rim[1]! : rim[0]!, LINE.end); d = LINE.closestPointToPoint(HERE, true, NEAR).distanceTo(HERE); } const more = lost.get(v) ?? 0; if (d + more >= least) continue;
        let both = 0, near = Infinity, off = 0, grow = 0, room = 0, good = true; for (const x of beside(u).keys()) if (next.has(x)) both++; if (both !== next.get(u)) continue;
        for (const t of around) { const c = now.get(t)!, was = arrow(p, c[0]!, c[1]!, c[2]!, U); room += was; grow -= was; if (c.includes(u)) continue; const [a, b, e] = c.map((x) => (x === v ? u : x)) as [number, number, number], is = arrow(p, a, b, e, V); grow += is; if (U[0]! * V[0]! + U[1]! * V[1]! + U[2]! * V[2]! <= 0.85 * was * is) { good = false; break; } if (Math.abs((p[u * 3]! - p[v * 3]!) * U[0]! + (p[u * 3 + 1]! - p[v * 3 + 1]!) * U[1]! + (p[u * 3 + 2]! - p[v * 3 + 2]!) * U[2]!) > was * (Math.abs(U[1]!) > 0.98 * was ? FLAT : 2 * tol)) { good = false; break; } spot(a, TRI.a); spot(b, TRI.b); spot(e, TRI.c); const far = TRI.closestPointToPoint(HERE, NEAR).distanceTo(HERE); if (far < near && TRI.getBarycoord(NEAR, SHARE)) { near = far; off = 0; for (let i = 0; i < k; i++) off = Math.max(off, Math.abs(bright(tone[a * k + i]! * SHARE.x + tone[b * k + i]! * SHARE.y + tone[e * k + i]! * SHARE.z) - bright(tone[v * k + i]!))); } }
        if (!good || /* a skin between a hanging rope and its ends */ grow > 0.15 * room) continue; d = Math.max(d, near < Infinity ? near : 0) + off + more; if (d < least) { least = d; best = u; }
      }
      if (best < 0) continue; for (const t of around) { const c = now.get(t)!; if (c.includes(best)) { now.delete(t); for (const x of c) if (x !== v) at.get(x)!.delete(t); } else { c[c.indexOf(v)] = best; at.get(best)!.add(t); } }
      around.clear(); to[v] = best; for (const x of next.keys()) { busy.add(x); lost.set(x, Math.max(lost.get(x) ?? 0, least)); } any = true;
    }
  }
  for (const v of at.keys()) { let o = v; while (to[o] !== o) o = to[o]!; to[v] = o; }
}
const U: number[] = [], V: number[] = [];
/**
 * The same thing with fewer corners, to be seen from far away. Every piece that hangs together is treated on its own: its corners move to the nearest point of a grid of about `cell` metres, and what falls together goes away.
 * A piece that would lose more than a quarter of its surface, e.g. a rail, or grow, e.g. a glass that becomes a barrel, or get a hole because a part of it turns its back, tries a finer grid and else only loses corners it can do without, so nothing disappears. Returns null when little would be saved.
 */
export function thin(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry | null {
  const at = g.attributes.position as THREE.BufferAttribute, index = g.index, corners = index ? index.count : at.count, tris = Math.floor(corners / 3), corner = (i: number) => (index ? index.getX(i) : i); if (tris < 40) return null;
  // Pieces longer than this only lose corners nobody misses: their form is easy to see, and painted ground and buildings lie in layers that would cut into each other. On a fine grid that shows later.
  const large = cell < 0.5 ? 1.8 : 0.8, p = new Float32Array(at.count * 3), q = new Int32Array(at.count * 3); for (let i = 0; i < at.count; i++) { p[i * 3] = at.getX(i); p[i * 3 + 1] = at.getY(i); p[i * 3 + 2] = at.getZ(i); } for (let i = 0; i < p.length; i++) q[i] = Math.round(p[i]! * 1000);
  // What touches is one piece only if it has the same colour; and two arms can have the same corners, each as its own bone sees them.
  const bone = g.attributes.skinIndex, tones = Object.entries(g.attributes).filter(([n]) => !['position', 'normal', 'skinIndex', 'skinWeight'].includes(n)).map(([, a]) => a), k = tones.reduce((n, a) => n + a.itemSize, 0), tone = new Float32Array(at.count * k); let n = 0; for (const a of tones) for (let c = 0; c < a.itemSize; c++, n++) for (let i = 0; i < at.count; i++) tone[i * k + n] = a.getComponent(i, c);
  const { color } = g.attributes; for (let i = 0; i < at.count; i++) { let mark = (bone?.getX(i) ?? 0) * 211; for (let c = 0; c < (color?.itemSize ?? 0); c++) mark += Math.round(color!.getComponent(i, c) * 255) * [7, 89, 443, 1021][c]!; q[i * 3]! += (mark % 1999) * 1e6; }
  const { id } = same(q), up = Int32Array.from(id), root = (i: number) => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]!; } return i; };
  for (let t = 0; t < tris; t++) { const a = root(id[corner(t * 3)]!), b = root(id[corner(t * 3 + 1)]!), c = root(id[corner(t * 3 + 2)]!); up[b] = a; up[root(c)] = a; }
  const pieces = new Map<number, number[]>(); for (let t = 0; t < tris; t++) { const r = root(id[corner(t * 3)]!), l = pieces.get(r); if (l) l.push(t); else pieces.set(r, [t]); }
  const to = new Int32Array(at.count), left = new Uint8Array(tris), nor = g.attributes.normal, twins = new Map<number, number[]>(); if (nor) for (let i = 0; i < at.count; i++) { const l = twins.get(id[i]!); if (l) l.push(i); else twins.set(id[i]!, [i]); }
  // A round thing stays round to the light: a moved corner takes the light of the place it moves to, unless an edge lies between. Then it keeps its own.
  const lit = (c: number, o: number) => { if (o === c || o === id[c]) return c; let best = -1, most = 0.8; for (const i of (nor && twins.get(o)) ?? []) { const d = nor!.getX(i) * nor!.getX(c) + nor!.getY(i) * nor!.getY(c) + nor!.getZ(i) * nor!.getZ(c); if (d > most) { most = d; best = i; } } return best; };
  const spare = (list: number[]) => { const now = new Map(list.map((t) => [t, [id[corner(t * 3)]!, id[corner(t * 3 + 1)]!, id[corner(t * 3 + 2)]!]])); prune(now, p, tone, k, cell * 0.1, to); for (const t of now.keys()) left[t] = 2; };
  for (const list of pieces.values()) {
    if (list.length < 13) { for (const t of list) left[t] = 1; continue; }
    const own = [...new Set(list.flatMap((t) => [id[corner(t * 3)]!, id[corner(t * 3 + 1)]!, id[corner(t * 3 + 2)]!]))], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const i of own) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[i * 3 + k]!); hi[k] = Math.max(hi[k]!, p[i * 3 + k]!); }
    if (hi[1]! - lo[1]! < 0.02 || Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) > large) { spare(list); continue; }
    const full = list.reduce((s, t) => s + arrow(p, corner(t * 3), corner(t * 3 + 1), corner(t * 3 + 2), U), 0), wide = Math.max(...hi.map((h, k) => h - lo[k]!)), tiny = wide < cell; let best: number[] | null = null;
    for (const fine of [1, 0.6, 0.36]) {
      const steps = [0, 1, 2].map((k) => { const d = hi[k]! - lo[k]!; return d < 0.004 ? 0 : Math.max(1, Math.round(d / (cell * fine))); }), node = new Int32Array(own.length * 3), off = new Float32Array(own.length);
      own.forEach((i, n) => { for (let k = 0; k < 3; k++) { const d = hi[k]! - lo[k]!, u = steps[k] ? ((p[i * 3 + k]! - lo[k]!) / d) * steps[k]! : 0, r = Math.round(u); node[n * 3 + k] = r; off[n]! += steps[k] ? (((u - r) * d) / steps[k]!) ** 2 : 0; } });
      // The corner nearest to a point of the grid stands for all of them, so boxes stay boxes.
      const { id: group } = same(node), near = new Map<number, number>(); own.forEach((_, n) => { const o = near.get(group[n]!); if (o === undefined || off[n]! < off[o]! - 1e-9) near.set(group[n]!, n); }); own.forEach((i, n) => { to[i] = own[near.get(group[n]!)!]!; });
      const seen = new Set<string>(), some: number[] = []; let rest = 0, back = 0;
      for (const t of list) { const a = to[id[corner(t * 3)]!]!, b = to[id[corner(t * 3 + 1)]!]!, c = to[id[corner(t * 3 + 2)]!]!; if (a === b || b === c || c === a) continue; const key = a < b && a < c ? `${a},${b},${c}` : b < c ? `${b},${c},${a}` : `${c},${a},${b}`; if (seen.has(key)) continue; seen.add(key); some.push(t); const s = arrow(p, a, b, c, U); rest += s; arrow(p, corner(t * 3), corner(t * 3 + 1), corner(t * 3 + 2), V); if (U[0]! * V[0]! + U[1]! * V[1]! + U[2]! * V[2]! < 0) back += s; }
      if (some.length > list.length * 0.85) break;
      // A stalk that falls together would leave a gap between what it carries and the ground.
      const spans = tiny || [0, 1, 2].every((k) => { let a = Infinity, b = -Infinity; for (const t of some) for (let i = 0; i < 3; i++) { const x = p[to[id[corner(t * 3 + i)]!]! * 3 + k]!; a = Math.min(a, x); b = Math.max(b, x); } return b - a >= 0.6 * (hi[k]! - lo[k]!); }); if (!spans) continue;
      if (tiny ? rest > 0.5 * full : rest > 0.75 * full && rest < 1.2 * full && back < 0.01 * full) { best = some; break; }
    }
    if (best) for (const t of best) left[t] = 2; else spare(list);
  }
  // In the old order, because what is painted on the ground covers what comes before it.
  const keep: number[] = [], own: number[] = [], sun: number[] = []; for (let t = 0; t < tris; t++) if (left[t]) for (let i = t * 3; i < t * 3 + 3; i++) { const c = corner(i), o = left[t] === 2 ? to[id[c]!]! : c, l = lit(c, o); keep.push(o); own.push(l < 0 ? o : l); sun.push(l < 0 ? c : l); }
  if (keep.length > corners * 0.9) return null; const out = new THREE.BufferGeometry();
  const pick = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, take: number[]) => { const s = a.itemSize, src = a as THREE.BufferAttribute, arr = new (src.array.constructor as Float32ArrayConstructor)(take.length * s); take.forEach((c, i) => { for (let k = 0; k < s; k++) arr[i * s + k] = src.array[c * s + k]!; }); return new THREE.BufferAttribute(arr, s, src.normalized); };
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, pick(a, name === 'position' ? keep : name === 'normal' ? sun : own));
  // A cape bends when somebody sits down or runs.
  for (const [name, list] of Object.entries(g.morphAttributes)) out.morphAttributes[name as 'position'] = list!.map((a) => pick(a, name === 'normal' ? sun : keep)); out.morphTargetsRelative = g.morphTargetsRelative;
  return out;
}
/** The full shape behind a thin one. */
export const full = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.userData.full as THREE.BufferGeometry | undefined) ?? g;
/** The thin shape is made once and goes away together with the full one. A shape can bring its own way to make it as `userData.make`, or forbid it with `userData.thin = null`. */
function twin(g: THREE.BufferGeometry, cell: number) {
  let t = g.userData.thin as THREE.BufferGeometry | null | undefined; if (t !== undefined) return t; const make = g.userData.make as (() => THREE.BufferGeometry | null) | undefined; t = g.groups.length && !make ? null : make ? make() : thin(g, cell); g.userData.thin = t;
  if (t) { t.userData.full = g; if (g.userData.shared) t.userData.shared = true; g.addEventListener('dispose', () => t.dispose()); } return t;
}
/** The shape to draw a thing with from far away. */
function simple(m: THREE.Mesh, cell: number) {
  // Pictures would slide on a surface whose corners move.
  const g = full(m.geometry); return !g.userData.make && (g instanceof THREE.InstancedBufferGeometry || [m.material].flat().some((x) => (x as { map?: unknown }).map) || Object.values(g.attributes).some((a) => a instanceof THREE.InstancedBufferAttribute)) ? g : twin(g, cell) ?? g;
}
/** Draws everything below `root` with the thin shapes, or with the full ones again. What is hidden can be left out when it will not be shown. */
export function slim(root: THREE.Object3D, on: boolean, cell = 0.8, hidden = true) {
  const swap = (o: THREE.Object3D) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry = on ? simple(m, cell) : full(m.geometry); }; if (on && !hidden) root.traverseVisible(swap); else root.traverse(swap);
}
/** Makes the thin shapes of all that is visible one after the other. On a weak phone that takes a second or two, and meanwhile the page must not stand still. */
export async function prepare(root: THREE.Object3D, cell = 0.8) {
  const all: THREE.Mesh[] = []; root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh); }); for (const m of all) { await new Promise((r) => setTimeout(r)); simple(m, cell); }
}
