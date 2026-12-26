import type { Cut } from './cutout';

/** Where things to wear go on a picture that nobody has described to us. In pixels of the picture, y downwards. */
export interface Outline {
  /** Middle and top of the head (between two ears, below an antenna) and its radius. */
  x: number; top: number; r: number;
  /** Below the face, or where the head meets the body: the place for a scarf. */
  neck: number;
  /** Two eyes, only when there is hardly a doubt: the point between them and their distance. */
  eyes: { x: number; y: number; gap: number } | null;
  /** Left and right end at a height: of everything there, and of the unbroken piece around the middle. */
  span(y: number): [number, number]; body(y: number): [number, number];
}
const known = new WeakMap<Uint8Array, Outline>();
export function outline(c: Pick<Cut, 'px' | 'w' | 'h'>): Outline { let o = known.get(c.px); if (!o) known.set(c.px, (o = measure(c))); return o; }

function measure({ px, w, h }: Pick<Cut, 'px' | 'w' | 'h'>): Outline {
  const full = (x: number, y: number) => px[(y * w + x) * 4 + 3]! > 127, big = Math.max(w, h);
  const ends: [number, number][] = []; for (let y = 0; y < h; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (full(x, y)) { if (a < 0) a = x; b = x; } ends.push(a < 0 ? (ends[y - 1] ?? [w * 0.4, w * 0.6]) : [a, b]); }
  const row = (y: number) => ends[Math.max(0, Math.min(h - 1, Math.round(y)))]!;
  /** The unbroken piece of a row around a column, as its two ends. */
  const run = (x: number, y: number): [number, number] => { let a = Math.round(x), b = a; if (y < 0 || y >= h || !full(Math.max(0, Math.min(w - 1, a)), y)) return [x, x]; while (a > 0 && full(a - 1, y)) a--; while (b < w - 1 && full(b + 1, y)) b++; return [a, b]; }, wide = (x: number, y: number) => { const [a, b] = run(x, y); return b - a; };
  // Thin things on top (antennas, tufts) are skipped; between two ears or raised hands the head is further down.
  let y0 = 0; while (y0 < h * 0.6 && row(y0)[1] - row(y0)[0] < big * 0.14) y0++; let x = (row(y0)[0] + row(y0)[1]) / 2, top = y0; while (top < h * 0.7 && wide(x, top) < big * 0.09) top++;
  const [l0, r0] = run(x, Math.min(h - 1, top + Math.round(big * 0.05))); if (r0 > l0 && r0 - l0 < w * 0.8) x = (l0 + r0) / 2;
  // A head is about as wide as it is high: its radius is where half its width equals the way down from the top.
  let r = Math.round(big * 0.1); while (top + r < h - 1 && wide(x, top + r) / 2 > r) r++; r = Math.max(r, 0.3 * Math.max(...ends.map(([a, b]) => (b - a) / 2)));
  let max = 0, min = Infinity, waist = 0, neck = 0; for (let y = top; y < h * 0.8; y++) { const d = wide(x, y); if (d >= max) { max = d; min = Infinity; } if (y < top + r * 0.8) continue; if (d < min) { min = d; waist = y; } if (min < max * 0.72 && d > min * 1.15 + 2) { neck = waist; break; } }
  const eyes = findEyes(px, w, h, (y) => run(x, Math.round(y)), top, neck || h * 0.74);
  return { x, top, r, eyes, neck: neck || (eyes ? Math.max(eyes.y + eyes.gap * 0.75, Math.min(h * 0.84, eyes.y + eyes.gap * 1.2)) : Math.max(h * 0.74, Math.min(h * 0.8, top + r * 1.35))), span: row, body: (y) => { const q = run(x, Math.max(0, Math.min(h - 1, Math.round(y)))); return q[1] > q[0] ? q : row(y); } };
}

interface Spot { x: number; y: number; n: number; w: number; h: number; d: number; cells: Set<number> }
/** Two small spots of the same form, side by side around the middle, clearly darker or lighter than what surrounds them. */
function findEyes(px: Uint8Array, w: number, h: number, body: (y: number) => [number, number], top: number, bottom: number): Outline['eyes'] {
  const f = Math.max(w, h) / 96, W = Math.floor(w / f), H = Math.floor(h / f), L = new Float32Array(W * H), sum = [new Float32Array((W + 1) * (H + 1)), new Float32Array((W + 1) * (H + 1))] as const, solid = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let l = 0, a = 0, n = 0; for (let v = Math.floor(y * f); v < Math.max((y + 1) * f, y * f + 1) && v < h; v++) for (let u = Math.floor(x * f); u < Math.max((x + 1) * f, x * f + 1) && u < w; u++) { const k = (v * w + u) * 4; l += px[k]! * 0.3 + px[k + 1]! * 0.59 + px[k + 2]! * 0.11; a += px[k + 3]! > 200 ? 1 : 0; n++; }
    const i = y * W + x, j = (y + 1) * (W + 1) + x + 1; L[i] = l / n / 255; solid[i] = a / n > 0.9 ? 1 : 0; for (const [s, v] of [[sum[0], solid[i] ? L[i] : 0], [sum[1], solid[i]]] as const) s[j] = v + s[j - 1]! + s[j - W - 1]! - s[j - W - 2]!;
  }
  const R = 9, around = (x: number, y: number) => { const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1), q = (s: Float32Array) => s[y1 * (W + 1) + x1]! - s[y0 * (W + 1) + x1]! - s[y1 * (W + 1) + x0]! + s[y0 * (W + 1) + x0]!; return q(sum[0]) / Math.max(1, q(sum[1])); };
  const area = solid.reduce((s, v) => s + v, 0); let best: Outline['eyes'] = null, score = 0.3;
  for (const sign of [-1, 1]) {
    const on = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (solid[i] && (L[i]! - around(x, y)) * sign > 0.12) on[i] = 1; }
    const spots: Spot[] = []; for (let s = 0; s < W * H; s++) {
      if (!on[s]) continue; const todo = [s], cells = new Set<number>(); on[s] = 0; let sx = 0, sy = 0, d = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, rim = false;
      while (todo.length) { const i = todo.pop()!, x = i % W, y = (i / W) | 0; cells.add(i); sx += x; sy += y; d += Math.abs(L[i]! - around(x, y)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const [u, v] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]] as const) { const p = x + u, q = y + v, j = q * W + p; if (p < 0 || q < 0 || p >= W || q >= H || !solid[j]) { rim = true; continue; } if (on[j]) { on[j] = 0; todo.push(j); } } }
      const n = cells.size, bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (!rim && n > 3 && n < area * 0.06 && bw < bh * 3.5 && bh < bw * 3.5) spots.push({ x: sx / n, y: sy / n, n, w: bw, h: bh, d: d / n, cells });
    }
    if (spots.length > 60) continue; const like = (a: number, b: number) => Math.min(a, b) / Math.max(a, b);
    for (const a of spots) for (const b of spots) {
      const dx = b.x - a.x, y = (a.y + b.y) / 2, [l, r] = body((y + 0.5) * f), wide = (r - l) / f, off = Math.abs((a.x + b.x + 1) / 2 - (l + r) / 2 / f); if (dx < wide * 0.1 || dx > wide * 0.78 || dx < Math.max(a.w, b.w) * 1.15 || Math.abs(a.y - b.y) > Math.max(1.2, dx * 0.16) || off > wide * 0.14 || (y + 0.5) * f < top + (h - top) * 0.08 || (y + 0.5) * f > bottom) continue;
      const size = like(a.n, b.n) * like(a.w, b.w) * like(a.h, b.h); if (size < 0.3) continue; let same = 0; for (const i of a.cells) { const x = Math.round(a.x + b.x - (i % W)), q = Math.round(((i / W) | 0) + b.y - a.y); if (b.cells.has(q * W + x)) same++; }
      const s = (size ** 0.5) * (same / (a.n + b.n - same)) * (1 - off / wide / 0.28) * Math.min(1, (a.d + b.d) / 0.5) * Math.min(1.2, 0.55 + Math.sqrt((a.n + b.n) / area) * 3); if (s > score) { score = s; best = { x: ((a.x + b.x + 1) / 2) * f, y: (y + 0.5) * f, gap: dx * f }; }
    }
  }
  return best;
}
