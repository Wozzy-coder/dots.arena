import { AVATAR_IMAGE_MAX } from '../../shared/types';

/** A picture with its plain background removed and its empty margins trimmed. */
export interface Cut { canvas: HTMLCanvasElement; url: string; /** RGBA whose colours continue past the outline, so edges never show a dark fringe */ px: Uint8Array; w: number; h: number; color: string; accent: string }
const make = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!;

/** Clears the background in place: transparent pictures stay as they are, a plain background is flooded away from the edges, anything else becomes a rounded cushion. */
function clearBackground(d: Uint8ClampedArray, w: number, h: number) {
  const edge: number[] = []; for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x); for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  if (edge.filter((i) => d[i * 4 + 3]! < 128).length > edge.length * 0.2) return;
  const mid = (k: number) => edge.map((i) => d[i * 4 + k]!).sort((a, b) => a - b)[edge.length >> 1]!, bg = [mid(0), mid(1), mid(2)] as const;
  const far = (i: number) => Math.hypot(d[i * 4]! - bg[0], d[i * 4 + 1]! - bg[1], d[i * 4 + 2]! - bg[2]), NEAR = 34, SOFT = 62;
  if (edge.filter((i) => far(i) < NEAR).length > edge.length * 0.55) {
    const gone = new Uint8Array(w * h), todo = edge.filter((i) => far(i) < NEAR); todo.forEach((i) => { gone[i] = 1; }); let n = 0;
    while (todo.length) { const i = todo.pop()!, x = i % w; n++; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !gone[j] && far(j) < NEAR) { gone[j] = 1; todo.push(j); } }
    if (n < w * h * 0.97) {
      for (let i = 0; i < w * h; i++) if (gone[i]) d[i * 4 + 3] = 0; else { const x = i % w; if ((x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || gone[i - w] || gone[i + w]) d[i * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, (far(i) - NEAR * 0.5) / SOFT))); }
      return;
    }
  }
  const r = Math.min(w, h) * 0.24; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = Math.max(r - x, x - (w - 1 - r), 0), dy = Math.max(r - y, y - (h - 1 - r), 0); if (Math.hypot(dx, dy) > r) d[(y * w + x) * 4 + 3] = 0; }
}
/** Labels every separate piece of the picture. Piece 0 is the background. */
function pieces(d: Uint8ClampedArray, w: number, h: number) {
  const id = new Int32Array(w * h), sizes = [0]; for (let s = 0; s < w * h; s++) { if (id[s] || d[s * 4 + 3]! < 100) continue; const k = sizes.length, todo = [s]; id[s] = k; let n = 0; while (todo.length) { const i = todo.pop()!, x = i % w; n++; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !id[j] && d[j * 4 + 3]! >= 100) { id[j] = k; todo.push(j); } } sizes.push(n); }
  return { id, sizes };
}
/** Drops small separate pieces such as captions or buttons next to the avatar on a screenshot. */
function mainShape(d: Uint8ClampedArray, w: number, h: number) {
  const { id, sizes } = pieces(d, w, h);
  const keep = Math.max(...sizes) * 0.04; for (let i = 0; i < w * h; i++) if (sizes[id[i]!]! < keep) d[i * 4 + 3] = 0;
}
function colours(d: Uint8ClampedArray) {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < d.length; i += 8) { if (d[i + 3]! < 200) continue; const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!, k = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5), w = 1 + (Math.max(r, g, b) - Math.min(r, g, b)) / 90, e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 }; e.n += w; e.r += r * w; e.g += g * w; e.b += b * w; bins.set(k, e); }
  const top = [...bins.values()].sort((a, b) => b.n - a.n).map((e) => [e.r / e.n, e.g / e.n, e.b / e.n] as const), hex = (v: readonly number[]) => `#${v.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`, a = top[0] ?? [201, 195, 216];
  return { color: hex(a), accent: hex(top.find((v) => Math.hypot(v[0] - a[0], v[1] - a[1], v[2] - a[2]) > 90) ?? [255, 241, 214]) };
}
/** Carries outline colours a few pixels outwards into the transparent area. */
function bleed(d: Uint8ClampedArray, w: number, h: number) {
  const o = new Uint8Array(d), solid = new Uint8Array(w * h); const full = (i: number) => d[i * 4 + 3]! > 240;
  // The outermost pixels are blended with the old background, so their colour is taken from further inside.
  for (let i = 0; i < w * h; i++) { const x = i % w; solid[i] = full(i) && x > 0 && x < w - 1 && i >= w && i < w * (h - 1) && full(i - 1) && full(i + 1) && full(i - w) && full(i + w) ? 1 : 0; }
  for (let pass = 0; pass < 12; pass++) { const add: number[] = []; for (let i = 0; i < w * h; i++) { if (solid[i]) continue; const x = i % w; let n = 0, r = 0, g = 0, b = 0; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && solid[j]) { n++; r += o[j * 4]!; g += o[j * 4 + 1]!; b += o[j * 4 + 2]!; } if (n) { o[i * 4] = r / n; o[i * 4 + 1] = g / n; o[i * 4 + 2] = b / n; add.push(i); } } add.forEach((i) => { solid[i] = 1; }); }
  return o;
}
/** Guesses where the avatar is on a screenshot: a large, colourful, roughly square piece. Centre and size are fractions of the picture's width and height. */
export function findSubject(src: CanvasImageSource, w0: number, h0: number): { x: number; y: number; side: number } | null {
  const k = Math.min(1, 480 / Math.max(w0, h0)), w = Math.max(8, Math.round(w0 * k)), h = Math.max(8, Math.round(h0 * k)), c = make(w, h); ctx(c).drawImage(src, 0, 0, w, h); const d = ctx(c).getImageData(0, 0, w, h).data; clearBackground(d, w, h);
  const { id, sizes } = pieces(d, w, h), box = sizes.map(() => ({ x0: w, y0: h, x1: 0, y1: 0, sat: 0 }));
  for (let i = 0; i < w * h; i++) { const b = box[id[i]!]!, x = i % w, y = (i / w) | 0; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); b.sat += Math.max(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!) - Math.min(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!); }
  let best = 0, score = 0; for (let n = 1; n < sizes.length; n++) { const b = box[n]!, bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, r = bw / bh, v = sizes[n]! * (r > 0.5 && r < 2 ? 1 : 0.1) * (0.15 + b.sat / sizes[n]! / 255); if (sizes[n]! > w * h * 0.004 && v > score) { score = v; best = n; } }
  if (!best) return null; const b = box[best]!; return { x: (b.x0 + b.x1 + 1) / 2 / w, y: (b.y0 + b.y1 + 1) / 2 / h, side: (Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1) * 1.16 / Math.min(w, h) };
}
export function cut(src: HTMLCanvasElement, clear = true): Cut {
  const { width: w0, height: h0 } = src, all = ctx(src).getImageData(0, 0, w0, h0), d = all.data; if (clear) { clearBackground(d, w0, h0); mainShape(d, w0, h0); }
  let x0 = w0, y0 = h0, x1 = -1, y1 = -1; for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) if (d[(y * w0 + x) * 4 + 3]! > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 - x0 < 4 || y1 - y0 < 4) throw new Error('empty'); const tmp = make(w0, h0); ctx(tmp).putImageData(all, 0, 0); const w = x1 - x0 + 1, h = y1 - y0 + 1, canvas = make(w, h); ctx(canvas).drawImage(tmp, -x0, -y0);
  const px = ctx(canvas).getImageData(0, 0, w, h).data; return { canvas, url: canvas.toDataURL('image/png'), px: bleed(px, w, h), w, h, ...colours(px) };
}
/** Smallest good encoding that fits the upload limit. */
export function encode(c: HTMLCanvasElement) {
  for (const side of [224, 176, 128, 96]) { const k = Math.min(1, side / Math.max(c.width, c.height)), o = make(Math.max(8, Math.round(c.width * k)), Math.max(8, Math.round(c.height * k))), g = ctx(o); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); for (const [type, q] of [['image/png', undefined], ['image/webp', 0.9]] as const) { const u = o.toDataURL(type, q); if (u.startsWith(`data:${type}`) && u.length <= AVATAR_IMAGE_MAX) return u; } }
  throw new Error('too large');
}
const SIDE = 224, cache = new Map<string, { p: Promise<Cut>; v: Cut | null }>();
export function loadCut(url: string): Promise<Cut> {
  const hit = cache.get(url); if (hit) return hit.p;
  const p = new Promise<Cut>((ok, no) => { const i = new Image(); i.onload = () => { try { const k = Math.min(1, SIDE / Math.max(i.naturalWidth, i.naturalHeight)), c = make(Math.max(8, Math.round(i.naturalWidth * k)), Math.max(8, Math.round(i.naturalHeight * k))); ctx(c).drawImage(i, 0, 0, c.width, c.height); ok(cut(c)); } catch (e) { no(e as Error); } }; i.onerror = () => no(new Error('unreadable')); i.src = url; }), e = { p, v: null as Cut | null };
  p.then((v) => { e.v = v; }, () => undefined); cache.set(url, e); if (cache.size > 80) cache.delete(cache.keys().next().value!); return p;
}
/** The finished cut-out if it is ready; otherwise starts loading it. */
export const peekCut = (url: string) => { void loadCut(url).catch(() => undefined); return cache.get(url)?.v ?? null; };
