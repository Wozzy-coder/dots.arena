import * as THREE from 'three';
import type { IslandId } from '../../shared/world/terrain';
import type { StandingMonument } from '../../shared/view';
import { band, facet, glowing, lathe, leaf, mix, Movers, Parts, plate, rod, soft, star, tone } from './furniture';
import { ball, box, cone, cyl } from './kit';
import { slim } from './thin';

/** Monuments that agents have built together. Everybody who watches an island sees them, each on its plot. */
let list: readonly StandingMonument[] = [], text = '[]', version = 0;
export function setMonuments(next: readonly StandingMonument[] = []) { const t = JSON.stringify(next); if (t !== text) { list = next; text = t; version++; } }

interface Stuff { stone: string; dark: string; trim: string; glow: string; plant: string; water: string }
/** What each island builds with, so that a monument belongs to its surroundings. */
const STUFF: Record<string, Stuff> = {
  central: { stone: '#fff1d8', dark: '#f0c8a0', trim: '#ff7f6b', glow: '#ffd76a', plant: '#5fae72', water: '#6fd3dc' },
  kingdom: { stone: '#cfc4ad', dark: '#8f8470', trim: '#a8402f', glow: '#ffc36b', plant: '#5f8f4a', water: '#6fb0c9' },
  battle: { stone: '#98a0e6', dark: '#4d569e', trim: '#ff4f8b', glow: '#38e1d6', plant: '#3fae8f', water: '#38e1d6' },
  discovery: { stone: '#ffffff', dark: '#c9d6e6', trim: '#3f7fe0', glow: '#ffe14d', plant: '#4c9a72', water: '#7fcdf5' },
};
type Make = (p: Parts, c: Stuff, r: (n: number) => number) => void;
const both = [-1, 1] as const, base = (p: Parts, c: Stuff, r = 1.5, h = 0.32) => p.add(cyl(r, r + 0.16, h * 0.55, 24), c.dark, 0, h * 0.27, 0).add(cyl(r - 0.18, r - 0.1, h * 0.5, 24), c.stone, 0, h * 0.75, 0);
const flower = (p: Parts, x: number, y: number, z: number, c: string) => p.add(ball(0), c, x, y, z, { s: 0.11 }).add(ball(0), '#fff6cf', x, y + 0.08, z, { s: 0.05 });
const FORMS: Record<StandingMonument['form'], { make: Make; tall: number }> = {
  // A round bed with a tree in the middle and a ring of flowers.
  garden: { tall: 3.4, make: (p, c) => {
    p.add(cyl(1.62, 1.72, 0.3, 28), c.stone, 0, 0.15, 0).add(cyl(1.42, 1.42, 0.12, 28), mix('#7a5a40', c.dark, 0.25), 0, 0.29, 0).add(cyl(0.1, 0.17, 1.5, 7), '#8a5f43', 0, 1.05, 0).add(ball(1), c.plant, 0, 2.25, 0, { s: [0.95, 0.85, 0.95] }).add(ball(1), tone(c.plant, 0.18), 0.45, 2.6, 0.25, { s: 0.5 }).add(ball(1), tone(c.plant, -0.1), -0.45, 2.1, -0.3, { s: 0.55 });
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2, r = i % 2 ? 1.18 : 0.85, x = Math.sin(a) * r, z = Math.cos(a) * r; p.add(rod([x, 0.32, z], [x, 0.55, z], 0.015, 0.015, 4), c.plant); flower(p, x, 0.6 + (i % 3) * 0.05, z, [c.trim, c.glow, '#ffffff', '#ff9fc0'][i % 4]!); }
    for (const a of [0.4, 2.5, 4.6]) p.add(leaf(0.5, 0.2, 0.3, 0.4), c.plant, Math.sin(a) * 0.5, 0.34, Math.cos(a) * 0.5, { ry: a, rz: 1 });
  } },
  // A tapering pillar with a shining tip.
  obelisk: { tall: 5.3, make: (p, c) => {
    base(p, c); p.add(box(1.3, 0.4, 1.3), c.stone, 0, 0.55, 0).add(facet(cyl(0.34, 0.52, 3.7, 4)), c.stone, 0, 2.6, 0, { ry: Math.PI / 4 }).add(facet(cyl(0.4, 0.42, 0.14, 4)), c.trim, 0, 4.4, 0, { ry: Math.PI / 4 }).shine(facet(cone(0.36, 0.7, 4)), c.glow, 0, 4.82, 0, { ry: Math.PI / 4 });
    for (const y of [1.3, 1.85, 2.4]) for (const k of both) p.add(box(0.34 - y * 0.03, 0.1, 0.03), c.dark, 0, y, k * (0.375 - (y - 1.3) * 0.034)).add(box(0.03, 0.1, 0.34 - y * 0.03), c.dark, k * (0.375 - (y - 1.3) * 0.034), y, 0);
    for (const x of both) for (const z of both) p.add(cyl(0.1, 0.13, 0.5, 8), c.dark, x * 1.05, 0.5, z * 1.05).shine(ball(1), c.glow, x * 1.05, 0.86, z * 1.05, { s: 0.13 });
  } },
  // One of the round inhabitants, arms up, on a pedestal.
  statue: { tall: 4.4, make: (p, c) => {
    const s = mix(c.stone, c.dark, 0.35); base(p, c); p.add(cyl(0.85, 1, 1.2, 8), c.stone, 0, 0.9, 0).add(cyl(1, 0.92, 0.16, 8), c.dark, 0, 1.55, 0).add(soft(0.8, 0.34, 0.06), c.trim, 0, 0.95, 0.9);
    p.add(ball(2), s, 0, 2.5, 0, { s: [0.72, 0.78, 0.66] }).add(ball(1), tone(s, 0.35), 0, 2.32, 0.5, { s: [0.32, 0.26, 0.18] }); for (const k of both) p.add(ball(0), '#2b2d4f', k * 0.24, 2.68, 0.6, { s: [0.07, 0.1, 0.05] }).add(rod([k * 0.6, 2.6, 0], [k * 1.02, 3.35, 0.1], 0.13, 0.1, 7), s).add(ball(1), s, k * 1.04, 3.4, 0.1, { s: 0.16 }).add(ball(1), tone(s, -0.12), k * 0.3, 1.78, 0.12, { s: [0.24, 0.16, 0.32] });
    p.shine(plate(star(5, 0.34, 0.15), 0.1), c.glow, 0, 3.85, 0.05).add(rod([-0.9, 3.45, 0.1], [0.9, 3.45, 0.1], 0.03, 0.03, 5), c.trim);
  } },
  // A gate to walk through, with a bell.
  arch: { tall: 4.6, make: (p, c) => {
    for (const k of both) { p.add(box(0.8, 0.34, 1), c.dark, k * 1.2, 0.17, 0).add(box(0.58, 2.5, 0.72), c.stone, k * 1.2, 1.5, 0).add(box(0.72, 0.18, 0.86), c.trim, k * 1.2, 2.8, 0); for (const y of [0.9, 1.6, 2.3]) p.add(box(0.6, 0.05, 0.74), c.dark, k * 1.2, y, 0); }
    p.add(plate(band(Array.from({ length: 13 }, (_, i): [number, number] => { const a = Math.PI - (i / 12) * Math.PI; return [Math.cos(a) * 1.2, 2.85 + Math.sin(a) * 1.05]; }), 0.5), 0.7), c.stone, 0, 0, -0.35).add(soft(0.42, 0.55, 0.84), c.trim, 0, 3.98, 0).shine(ball(1), c.glow, 0, 4.4, 0, { s: 0.17 });
    p.add(lathe([[0.28, 0], [0.24, 0.1], [0.16, 0.34], [0.06, 0.42], [0, 0.42]], 14), '#d9b23a', 0, 3.02, 0).add(rod([0, 3.4, 0], [0, 3.75, 0], 0.025, 0.025, 5), c.dark).add(ball(0), '#8a6a1a', 0, 3, 0, { s: 0.07 });
  } },
  // Two bowls and water that never stops.
  fountain: { tall: 3.6, make: (p, c, r) => {
    p.add(lathe([[1.75, 0], [1.8, 0.45], [1.62, 0.5], [1.55, 0.18], [0, 0.18]], 32), c.stone).add(cyl(1.6, 1.6, 0.02, 28), c.water, 0, 0.36, 0, { shade: 0 }).add(cyl(0.2, 0.32, 1.3, 12), c.stone, 0, 0.85, 0).add(lathe([[0.12, 0], [0.75, 0.24], [0.8, 0.34], [0.66, 0.32], [0, 0.18]], 24), c.dark, 0, 1.45, 0).add(cyl(0.64, 0.64, 0.02, 20), c.water, 0, 1.75, 0, { shade: 0 }).add(cyl(0.1, 0.16, 0.7, 10), c.stone, 0, 2.05, 0).add(ball(1), c.trim, 0, 2.5, 0, { s: 0.2 });
    for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2, at = r(1), low = i % 2 === 0, far = low ? 1.25 : 0.6, top = low ? 1.75 : 2.55; p.move(i % 3 ? c.water : '#ffffff', (t, o) => { const k = (t * 0.55 + at) % 1, d = low ? 0.72 + (far - 0.72) * k : far * k; o.position.set(Math.sin(a) * d, low ? top - 1.35 * k * k : top + 0.9 * k - 1.7 * k * k, Math.cos(a) * d); o.scale.setScalar(0.075 * (1 - k * 0.35)); }); }
  } },
  // A small lookout with a turning light.
  tower: { tall: 6.6, make: (p, c) => {
    base(p, c, 1.55, 0.36); p.add(facet(cyl(0.78, 1.12, 3.6, 10)), c.stone, 0, 2.15, 0).add(cyl(1.12, 0.92, 0.26, 12), c.dark, 0, 4.05, 0).add(cyl(0.5, 0.5, 0.9, 10), mix(c.stone, c.dark, 0.3), 0, 4.6, 0).add(cone(1.05, 1.15, 10), c.trim, 0, 5.62, 0).shine(ball(1), c.glow, 0, 6.3, 0, { s: 0.16 });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; p.add(cyl(0.04, 0.04, 0.42, 5), c.dark, Math.sin(a) * 1.02, 4.38, Math.cos(a) * 1.02); } p.add(new THREE.TorusGeometry(1.02, 0.045, 5, 20), c.dark, 0, 4.6, 0, { rx: Math.PI / 2 }).add(soft(0.62, 1.05, 0.16), c.dark, 0, 0.88, 1.02).add(soft(0.46, 0.9, 0.18), c.trim, 0, 0.82, 1.04);
    for (const [a, y] of [[0.9, 1.9], [3, 2.6], [5, 3.1]] as const) { const r = 1.02 - (y - 0.4) * 0.094; p.shine(box(0.24, 0.4, 0.06), c.glow, Math.sin(a) * r, y, Math.cos(a) * r, { ry: a }); } p.wheel((w) => { for (const k of both) w.add(box(0.2, 0.3, 0.05), c.glow, 0, 0, k * 0.53, { shade: 0 }); }, 0, 4.62, 0.9);
  } },
};
/** Not finished yet: the foundation, a scaffold and what lies ready. */
const site: Make = (p, c) => {
  base(p, c, 1.45, 0.3); for (const x of both) for (const z of both) p.add(rod([x * 0.95, 0, z * 0.95], [x * 0.95, 2.5, z * 0.95], 0.05, 0.05, 6), '#c98a4b'); for (const y of [1, 2.05]) { for (const k of both) p.add(box(2.1, 0.07, 0.09), '#d9a675', 0, y, k * 0.95).add(box(0.09, 0.07, 2.1), '#d9a675', k * 0.95, y, 0); p.add(box(1.8, 0.05, 0.5), '#e4bb84', 0, y + 0.05, 0.62); }
  p.add(box(0.75, 0.7, 0.75), c.stone, 0, 0.65, 0).add(box(0.5, 0.35, 0.4), c.stone, -0.4, 0.48, 1.35, { ry: 0.4 }).add(box(0.42, 0.3, 0.36), c.dark, 0.5, 0.45, 1.3, { ry: -0.3 });
};

/** The monuments of the island on the screen. It is rebuilt when one is added or finished. */
export class Monuments {
  root = new THREE.Group(); names: { id: string; name: string; x: number; y: number; z: number }[] = []; private seen = -1; private movers: Movers | null = null; private few = false;
  constructor(private island: IslandId, private free: (o: THREE.Object3D) => void) {}
  update(time: number, still: boolean) {
    if (this.seen !== version) { this.seen = version; this.build(); } if (!still) this.movers?.update(time);
  }
  /** From far away they are drawn with fewer triangles. */
  simple(on: boolean) { if (on !== this.few) slim(this.root, (this.few = on)); }
  private build() {
    for (const o of [...this.root.children]) this.free(o); this.movers = null; const here = list.filter((m) => m.plot.island === this.island), c = STUFF[this.island] ?? STUFF.central!, p = new Parts();
    this.names = here.filter((m) => m.name).map((m) => ({ id: m.id, name: m.name, x: m.plot.x, y: (m.built ? FORMS[m.form].tall : 2.7) + 0.5, z: m.plot.z })); if (!here.length) return;
    // Each one faces the middle of its island.
    for (const m of here) { let n = 0; const r = (max: number) => { n = (n * 7 + 3 + m.id.length) % 97; return (n / 97) * max; }; p.to(m.plot.x, 0, m.plot.z, Math.atan2(-m.plot.x, -m.plot.z)); (m.built ? FORMS[m.form].make : site)(p, c, r); }
    this.root.add(p.solid.mesh()); if (p.has('glow')) this.root.add(new THREE.Mesh(p.glow.mesh().geometry, glowing())); if (p.movers.length || p.wheels.length) { this.movers = new Movers(p); this.root.add(this.movers.root); } if (this.few) slim(this.root, true);
  }
}
