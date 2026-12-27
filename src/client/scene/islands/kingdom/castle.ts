import * as THREE from 'three';
import type { Rng } from '../../../../shared/rng';
import { ball, box, circle, cone, cyl } from '../../kit';
import { ashlars, chimney, crenels, door, flowers, gable, hipped, lantern, mast, pane, roof, spire, tower } from './parts';
import { arch, facet, K, leafy, lump, plank, slab, tone, type Works } from './works';

/** The castle: a curtain wall with towers of different height, a gate at the end of the road, and the keep on its rock behind a courtyard. Fills CASTLE (x -15..15, z -51..-28). */
export function castle(w: Works, rng: Rng) {
  const s = w.site(0, 0), front = -30.4;
  // --- courtyard
  s.add(new THREE.PlaneGeometry(26, 19), '#cdb893', 0, 0.045, -39.5, { rx: -Math.PI / 2, to: 'flat' }).add(new THREE.PlaneGeometry(3.4, 11), '#e2d3b2', 0, 0.055, -33.4, { rx: -Math.PI / 2, to: 'flat' });
  // --- curtain walls: z is the outer side
  const wall = (x: number, z: number, a: number, len: number, h: number) => { const p = s.sub(x, 0, z, a); p.add(box(len, h, 1.3), K.stone, 0, h / 2, -0.65, { shade: 0.16 }).add(box(len, 0.7, 1.7), K.stoneDark, 0, 0.35, -0.65).add(box(len, 0.2, 1.5), K.stoneDark, 0, h - 0.5, -0.65).add(box(len, 0.34, 0.4), K.stone, 0, h + 0.12, -0.2); crenels(p, len, h + 0.26, -0.2); ashlars(p, len, h, Math.round(len * 0.7), rng, 0.8); return p; };
  for (const k of [-1, 1]) wall(k * 8.1, front + 0.65, 0, 5.4, 5.6);
  wall(-13.6, -39.4, -Math.PI / 2, 13.6, 5.2); wall(13.6, -39.4, Math.PI / 2, 13.6, 5.2); wall(0, -49.6, Math.PI, 21, 5.2);
  // --- towers
  tower(s, -12.5, -30.6, { r: 2.3, h: 10.6, roof: { h: 6, color: K.royal }, slits: [0.5, -0.9], windows: [[0.1, 7.6]], flag: K.gold }, rng);
  tower(s, 12.6, -30.5, { r: 2.15, h: 8.2, crown: false, roof: { h: 5, color: K.royal, out: 1.22 }, slits: [-0.4, 0.9], windows: [[0, 5.9]] }, rng);
  tower(s, -12.2, -47.8, { r: 2.2, h: 9.4, roof: { h: 5.4, color: K.royal }, slits: [-1.2, 2.4] }, rng);
  tower(s, 12.4, -47.6, { r: 2.4, h: 11.6, slits: [1.4, 2.6], flag: K.royal }, rng);
  // --- gatehouse
  const g = s.sub(0, 0, -28.7), hole = new THREE.Path([[-1.55, -0.1], [-1.55, 2.9], ...Array.from({ length: 9 }, (_, i) => [Math.cos(Math.PI - (i / 8) * Math.PI) * 1.55, 2.9 + Math.sin((i / 8) * Math.PI) * 1.55]), [1.55, -0.1]].map(([x, y]) => new THREE.Vector2(x, y)));
  g.add(slab([[-2.7, -0.2], [2.7, -0.2], [2.7, 8.2], [-2.7, 8.2]], 3.2, hole), K.stone, 0, 0, -3.2, { shade: 0.14 });
  for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI; g.add(box(0.5, 0.62, 0.16), i % 2 ? K.stoneLight : K.stoneDark, Math.cos(a) * 1.86, 2.9 + Math.sin(a) * 1.86, 0.02, { rz: a - Math.PI / 2 }); }
  for (const x of [-1.2, -0.6, 0, 0.6, 1.2]) g.add(box(0.1, 2.1, 0.1), K.iron, x, 4.2, -0.75).add(cone(0.09, 0.28, 4), K.iron, x, 3.02, -0.75, { rx: Math.PI }); for (const y of [3.35, 3.95]) g.add(box(3, 0.1, 0.12), K.iron, 0, y, -0.75);
  for (const k of [-1, 1]) g.add(box(0.14, 4, 1.5), K.wood, k * 1.46, 2, -2.35, { ry: k * 0.12 }).add(box(0.16, 0.12, 1.45), K.iron, k * 1.43, 1.1, -2.35, { ry: k * 0.12 }).add(box(0.16, 0.12, 1.45), K.iron, k * 1.43, 2.8, -2.35, { ry: k * 0.12 });
  g.add(box(5.6, 0.3, 0.7), K.stoneDark, 0, 7.5, 0.15); for (let i = 0; i < 6; i++) g.add(box(0.34, 0.5, 0.5), K.stoneDark, -2.25 + i * 0.9, 7.15, 0.2); g.add(box(5.6, 0.9, 0.36), K.stone, 0, 8.05, 0.32); crenels(g, 5.6, 8.5, 0.32, { w: 0.62, d: 0.36 });
  for (const k of [-1, 1]) tower(s, k * 4.05, -29.9, { r: 1.75, h: 10.4, slits: [k * 0.75], windows: [[0, 8.5]], flag: k > 0 ? K.royal : K.gold }, rng);
  // the crest over the arch: a golden sun
  g.add(cyl(0.95, 0.95, 0.16, 20), K.gold, 0, 5.85, 0.06, { rx: Math.PI / 2, shade: 0 }).add(cyl(0.8, 0.8, 0.2, 20), K.royalDark, 0, 5.85, 0.07, { rx: Math.PI / 2, shade: 0 }).add(cyl(0.34, 0.34, 0.24, 14), K.gold, 0, 5.85, 0.08, { rx: Math.PI / 2, shade: 0 }); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.add(cone(0.12, 0.3, 3), K.gold, Math.sin(a) * 0.55, 5.85 + Math.cos(a) * 0.55, 0.16, { rz: -a, s: [1, 1, 0.4], shade: 0 }); }
  // banners beside the gate, fire bowls in front
  for (const k of [-1, 1]) {
    w.cloth.add({ x: k * 4.05, y: 7.2, z: -27.98, a: 0, w: 1.7, h: 4.3, color: K.royal, trim: K.gold, sign: 'sun', hold: 'top', tail: 'point', phase: k }); s.add(cyl(0.05, 0.05, 2.1, 5), K.woodDark, k * 4.05, 7.25, -28, { rz: Math.PI / 2 });
    w.cloth.add({ x: k * 8.6, y: 4.7, z: front + 0.82, a: 0, w: 1.3, h: 3, color: K.gold, trim: K.royal, sign: 'tree', hold: 'top', tail: 'swallow', phase: 2 + k }); s.add(cyl(0.045, 0.045, 1.7, 5), K.woodDark, k * 8.6, 4.75, front + 0.8, { rz: Math.PI / 2 });
    s.add(cyl(0.12, 0.2, 1.1, 7), K.iron, k * 2.75, 0.55, -27.5).add(cyl(0.48, 0.26, 0.36, 10), K.iron, k * 2.75, 1.25, -27.5).add(cyl(0.4, 0.4, 0.05, 10), K.paneDeep, k * 2.75, 1.42, -27.5, { to: 'glow' }); w.fires.push({ x: k * 2.75, y: 1.4, z: -27.5, s: 0.55 }); w.soft.spot(k * 2.75, -27.3, 2.4, { color: '#ffc163', alpha: 0.34, sx: 1 });
  }
  // --- the keep on its rock
  const rock = facet(cyl(6.3, 7.9, 2.4, 11)); s.add(rock, K.rock, -2.6, 1.15, -43.4, { s: [1, 1, 0.86], shade: 0.2 }).add(cyl(6.25, 6.35, 0.3, 11), K.moss, -2.6, 2.4, -43.4, { s: [1, 1, 0.86] });
  const k = s.sub(-2.6, 2.4, -43.6), H = 10.6; k.add(box(8, H, 7), K.stone, 0, H / 2, 0, { shade: 0.16 }).add(box(8.5, 0.9, 7.5), K.stoneDark, 0, 0.4).add(box(8.3, 0.22, 7.3), K.stoneDark, 0, 5).add(box(9, 0.5, 8), K.stoneDark, 0, H - 0.1).add(box(9, 0.6, 8), K.stone, 0, H + 0.42, 0, { shade: 0 });
  for (const [ry, len, off] of [[0, 9, 4], [Math.PI, 9, 4], [Math.PI / 2, 8, 4.5], [-Math.PI / 2, 8, 4.5]] as const) crenels(k.sub(Math.sin(ry) * off, 0, Math.cos(ry) * off, ry), len, H + 0.7, -0.22, { w: 0.78, h: 0.8 });
  for (const [ry, wd, off] of [[0, 8, 3.5], [Math.PI / 2, 7, 4], [-Math.PI / 2, 7, 4], [Math.PI, 8, 3.5]] as const) { const f = k.sub(Math.sin(ry) * off, 0, Math.cos(ry) * off, ry); ashlars(f, wd, H, 9, rng, 1); if (ry) for (const [x, y] of [[-1.6, 7.4], [1.6, 7.4], [0, 3]] as const) pane(f, x, y, 0.85, 1.7, { round: true, frame: K.stoneDark, bars: [1, 1] }); else for (const x of [-2.55, 2.55]) for (const y of [3, 7.5]) pane(f, x, y, 0.95, 1.9, { round: true, frame: K.stoneDark, bars: [1, 2] }); }
  for (const [x, z] of [[-4.4, 3.9], [4.4, 3.9], [-4.4, -3.9], [4.4, -3.9]] as const) { const b = k.sub(x, H - 1.4, z); b.add(cone(0.95, 1.5, 10), K.stoneDark, 0, -0.75, 0, { rx: Math.PI }).add(cyl(0.95, 0.95, 3, 10), K.stone, 0, 1.4).add(plank(0.14, 0.7, 0.05), K.ink, 0, 1.7, 0.94, { shade: 0 }); spire(b, 1.25, 2.9, 3.05, K.royal); }
  k.add(hipped(7.6, 6.6, 5.2, 3.4), K.royal, 0, H + 0.62, 0, { shade: 0.24 }).add(cyl(0.12, 0.12, 3.6, 6), K.gold, 0, H + 5.84, 0, { rz: Math.PI / 2 }); for (const x of [-1.7, 1.7]) k.add(ball(1), K.gold, x, H + 6.05, 0, { s: 0.22 }).add(cone(0.08, 0.9, 5), K.gold, x, H + 6.6, 0);
  mast(k, H + 5.7, 3.4, K.gold, 0, 0, 2.8); k.add(box(2.5, 3.2, 0.5), K.stoneDark, 0, 1.6, 3.46).add(box(2.8, 0.22, 0.75), K.stoneLight, 0, 3.3, 3.5); door(k.sub(0, 0.2, 3.71), 0, 1.5, 2.5, { color: K.wood }); w.cloth.add({ x: -2.6, y: 2.4 + 9.4, z: -39.74, a: 0, w: 2.6, h: 5.4, color: K.royal, trim: K.gold, sign: 'sun', hold: 'top', tail: 'point' }); k.add(cyl(0.06, 0.06, 3.1, 5), K.gold, 0, 9.46, 3.82, { rz: Math.PI / 2 });
  // stairs from the yard to the door: they lean on the rock and stand on the ground
  for (let i = 0; i < 6; i++) { const y = 2.5 - i * 0.42; s.add(lump(2.3, y, 0.6), i % 2 ? K.stoneLight : K.stone, -2.6, y / 2, -37.75 + i * 0.58); } s.add(box(1.9, 0.12, 2.2), K.stone, -2.6, 2.54, -38.7);
  // stair tower: the highest point of the island
  const t = s.sub(2.6, 0, -46.2); tower(t, 0, 0, { r: 1.5, h: 18.4, roof: { h: 5.6, color: K.royal, out: 1.24 }, crown: false, windows: [[0.3, 16.2], [0.6, 11.6], [0.2, 7.6]], flag: K.royal }, rng);
  // --- great hall with its tall window
  const h = s.sub(7.7, 0, -42.6), look = { half: 3.7, rise: 4.4, len: 10.4, y: 5.2, color: '#5c7fa3', bell: 0.2, trim: K.stoneLight }; h.add(box(6, 5.4, 9.4), K.stoneLight, 0, 2.7, 0, { shade: 0.16 }).add(box(6.4, 0.7, 9.8), K.stoneDark, 0, 0.35); gable(h, look, 9.4, K.stoneLight, 0.7); roof(h, look);
  const hf = h.sub(0, 0, 4.7); hf.add(slab(arch(2.3, 4.9), 0.12), K.stoneDark, 0, 1.5).add(slab(arch(1.9, 4.5), 0.03), K.pane, 0, 1.66, 0.12, { to: 'glow' }); for (const [x, y, c] of [[-0.5, 3, '#7fb4e8'], [0.5, 3, '#f0785a'], [-0.5, 4.3, '#f0785a'], [0.5, 4.3, '#7fb4e8'], [0, 5.35, '#ffe9a8']] as const) hf.add(facet(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 4)), c, x, y, 0.17, { rx: Math.PI / 2, to: 'glow' }); for (const x of [-0.95, 0, 0.95]) hf.add(plank(0.09, 3.6, 0.07), K.stoneDark, x, 3.4, 0.17); for (const y of [2.4, 3.65, 4.95]) hf.add(plank(1.9, 0.09, 0.07), K.stoneDark, 0, y, 0.17);
  for (const z of [-3.2, -0.8, 1.6]) for (const e of [-1, 1]) { const p = h.sub(e * 3, 0, z, (e * Math.PI) / 2); pane(p, 0, 3.4, 0.8, 1.9, { round: true, frame: K.stoneDark, bars: [1, 2] }); p.add(box(0.6, 4.4, 0.5), K.stoneDark, 1.2, 2.2, 0.2); }
  chimney(h, -1.4, -2.6, 7, 11.2, 0.8); const hb = h.sub(0, 0, -4.7, Math.PI); pane(hb, 0, 7, 1.3, 1.5, { round: true, frame: K.stoneDark, bars: [2, 1] }); for (const x of [-1.3, 1.3]) pane(hb, x, 3.6, 0.8, 2, { round: true, frame: K.stoneDark, bars: [1, 2] });
  const north = s.sub(0, 0, -49.6, Math.PI); for (const x of [-6.6, -2.2, 2.2, 6.6]) north.add(lump(1.1, 4.1, 0.7), K.stoneDark, x, 2.05, 0.3).add(lump(1.1, 0.5, 0.45), K.stone, x, 4.3, 0.2); door(north, 0, 1.2, 2.1, { color: K.woodDark });
  // --- life in the courtyard
  const stable = s.sub(-11.2, 0, -39.6, Math.PI / 2); stable.add(box(8, 0.18, 3), tone(K.brick, 0.9), 0, 3, 0.2, { rx: 0.3 }).add(box(8, 2.4, 0.2), K.wood, 0, 1.2, -1.1); for (const x of [-3.8, -1.3, 1.3, 3.8]) stable.add(cyl(0.1, 0.12, 2.6, 6), K.woodDark, x, 1.3, 1.5); for (const x of [-2.6, 0.2, 2.7]) stable.add(leafy(), K.straw, x, 0.4, 0.2, { s: [0.9, 0.6, 0.7], to: 'deco' });
  s.add(cyl(1.35, 1.5, 0.6, 14), K.stoneLight, 5.2, 0.3, -34.6).add(circle(1.15, 14), K.water, 5.2, 0.62, -34.6, { rx: -Math.PI / 2 }).add(cyl(0.16, 0.24, 1.3, 8), K.stoneLight, 5.2, 0.9, -34.6).add(ball(1), K.gold, 5.2, 1.7, -34.6, { s: 0.26 }); lantern(s, -5.6, 2.6, -34, 1.2); s.add(cyl(0.07, 0.1, 2.5, 6), K.woodDark, -5.6, 1.25, -34); flowers(s.sub(-6.2, 0, -31.8), 0, 0.3, 0, 2.6, rng); flowers(s.sub(6.2, 0, -31.8), 0, 0.3, 0, 2.6, rng);
  // --- shade at the foot, shapes for the camera
  w.soft.skirt(0, -39.8, 28, 20.4, 0, 2.2, 0.42).skirt(0, -30, 11.4, 3.6, 0, 1.2, 0.3);
  w.block(-15, -1.6, -51, -28.2, 6.8); w.block(1.6, 15, -51, -28.2, 6.8); w.block(-1.7, 1.7, -51, -28.2, 9.6, 4.4); w.block(-15, 15, -51, -33, 6.8); w.block(-7.4, 2.2, -48, -39, 20); w.block(3.8, 11.6, -48, -37, 10.6);
  for (const [x, z, r, y] of [[-12.5, -30.6, 2.9, 17.4], [12.6, -30.5, 2.9, 13.8], [-12.2, -47.8, 2.8, 15.6], [12.4, -47.6, 2.9, 14], [-4.05, -29.9, 2.2, 13], [4.05, -29.9, 2.2, 13], [2.6, -46.2, 2, 25]] as const) w.post(x, z, r, y);
}
