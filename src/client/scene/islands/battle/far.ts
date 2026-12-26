import type { Rng } from '../../../../shared/rng';
import { ball } from '../../kit';
import { N, type City } from './city';
import { area, lathe, sheet, type P3 } from './shapes';

const HAZE = ['#a659a6', '#984fa3', '#8a489f'], PANE = ['#ffe1a6', '#ffd08a', '#ffc3d8'];
/** What lies across the water, in the colours of the evening haze: the big city the sky train comes from, two small islands, the young moon, and thin clouds. */
export function horizon(c: City, rng: Rng) {
  const put = (g: Parameters<City['spark']['add']>[0], color: string, x: number, y: number, z: number, s: number | P3 = 1, shade = 0) => c.spark.add(g, color, x, y, z, { s, shade }), hill = (x: number, z: number, w: number, h: number) => { const a = Math.atan2(-x, -z); c.spark.add(ball(2), HAZE[0]!, x, -2, z, { ry: a, s: [w, h, w * 0.4], shade: 0 }); };
  const house = (x: number, z: number, r: number, h: number, i: number) => {
    const away = Math.atan2(-z, -x); put(lathe([[r, 0], [r, h - r], [r * 0.86, h - r * 0.45], [r * 0.5, h - r * 0.12], [0, h]], 9), HAZE[i % 3]!, x, 0, z);
    for (let y = 5; y < h - r; y += 4.2) for (let k = -1; k <= 1; k++) { if (rng.chance(0.4)) continue; const a = away + k * 0.55; put(sheet(1, 1, (u, v) => { const w = a + (0.5 - u) * 0.36; return [Math.cos(w) * r * 1.03, v * 1.7, Math.sin(w) * r * 1.03]; }), rng.pick(PANE), x, y, z); }
  };
  hill(-345, 0, 120, 8); for (let i = 0; i < 15; i++) { const z = -98 + i * 14 + rng.next() * 6; house(-322 - rng.next() * 26, z, 3.6 + rng.next() * 2.6, 13 + 26 * Math.exp(-(((z + 8) / 42) ** 2)) + rng.next() * 9, i); }
  for (const [x, z, w] of [[250, -205, 46], [205, 262, 38]] as const) { hill(x, z, w, 13); for (let i = 0; i < 3; i++) house(x + (i - 1) * 11, z + (i - 1) * 8, 3, 17 + i * 5, i); }
  const moon = c.site(-318, 44, Math.atan2(318, -44), 122), edge = (t: number, k: number) => { const u = Math.cos(1.75 * t), w = Math.sin(1.75 * t) * 9, b = (k * (u + 0.178) - 0.178) * 9; return { x: -0.5 * b - 0.866 * w, z: 0.866 * b - 0.5 * w }; };
  moon.add(area([...Array.from({ length: 17 }, (_, i) => edge(1 - i / 8, 1)), ...Array.from({ length: 15 }, (_, i) => edge((i + 1) / 8 - 1, 0.42))]).rotateX(Math.PI / 2), '#fff0dc', 0, 0, 0, { to: 'spark' }).halo(0, 0, 4, 34, '#ffd3e4', 0.3);
  for (let i = 0; i < 16; i++) { const a = -2.6 + i * 0.39 + rng.next() * 0.2, y = 34 + rng.next() * 62, r = 62 + rng.next() * 60; c.haze.halo(Math.cos(a) * 345, y, Math.sin(a) * 345, r, i % 3 ? '#ff9fc0' : N.amber, 0.2 + rng.next() * 0.16, 0.05 + rng.next() * 0.05); }
}
