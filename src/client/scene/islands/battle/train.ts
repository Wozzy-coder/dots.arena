import * as THREE from 'three';
import { Batch, ball, box, cyl } from '../../kit';
import { N, type City } from './city';
import { along, sheet, type Edge, type P3 } from './shapes';

/** The line of the sky train: out of the west behind the island, around the east coast, along the station in the south, and back to where the sun went down. */
const R = 72, FAR = 340, TURN = Math.PI * R, STOP = FAR + TURN, TOP = 6.5;
const at = (d: number) => { if (d < FAR) return { x: d - FAR, z: -R, h: Math.PI / 2 }; if (d < STOP) { const a = (d - FAR) / R - Math.PI / 2; return { x: Math.cos(a) * R, z: Math.sin(a) * R, h: -a }; } return { x: STOP - d, z: R, h: -Math.PI / 2 }; };

/** The beam on its supports in the sea. */
export function rail(c: City) {
  const l: Edge[] = [0, ...Array.from({ length: 49 }, (_, i) => FAR + (i / 48) * TURN), STOP + FAR].map((d) => { const { x, z, h } = at(d); return { x, z, nx: -Math.cos(h), nz: Math.sin(h) }; }), w = 0.55;
  for (const [p, q, col] of [[[-w, TOP - 0.1], [-w + 0.12, TOP], N.white], [[-w + 0.12, TOP], [w - 0.12, TOP], N.paleDark], [[w - 0.12, TOP], [w, TOP - 0.1], N.white], [[w, TOP - 0.1], [w * 0.5, TOP - 0.62], N.pale], [[w * 0.5, TOP - 0.62], [-w * 0.5, TOP - 0.62], N.slate], [[-w * 0.5, TOP - 0.62], [-w, TOP - 0.1], N.pale]] as const) c.props.add(along(l, p, q), col, 0, 0, 0, { shade: 0 });
  c.lamp.add(along(l, [w, TOP - 0.16], [w - 0.08, TOP - 0.34]), N.cyan, 0, 0, 0, { shade: 0 }).add(along(l, [-w + 0.08, TOP - 0.34], [-w, TOP - 0.16]), N.cyan, 0, 0, 0, { shade: 0 }); c.haze.line(l, 2.6, N.cyan, 0.2, TOP - 0.2); c.haze.line(l, 6, N.cyan, 0.028, -0.5);
  for (const d of [...[34, 70, 110, 160, 220, 290].flatMap((x) => [FAR - x, STOP + x]), ...Array.from({ length: 9 }, (_, i) => FAR + (i / 8) * TURN)]) { const { x, z } = at(d); c.props.add(new THREE.CylinderGeometry(0.24, 0.46, TOP, 7, 1, true), N.pale, x, TOP / 2 - 0.7, z).add(cyl(0.9, 1, 0.5, 9), N.slate, x, -0.5, z); c.lamp.add(new THREE.CylinderGeometry(0.94, 0.94, 0.1, 9, 1, true), N.cyan, x, -0.22, z, { shade: 0 }); }
}
/** Three cars, one after the other. Where they are follows from the clock alone; at the start they stand at the station. */
export class Train {
  readonly root = new THREE.Group(); private cars: THREE.InstancedMesh[]; private m = new THREE.Matrix4(); private last = -1;
  constructor(shine: THREE.Material) {
    const body = new Batch(), light = new Batch(), put = (g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, s: number | P3 = 1) => light.add(g, color, x, y, z, { s, shade: 0 }), soft = (x: number) => Math.sign(x) * Math.sqrt(Math.abs(x));
    // windows with round corners that follow the round hull
    const pane = (k: number, z: number, w: number) => sheet(16, 1, (u, v) => { const a = u * 2 * Math.PI, y = 0.24 + soft(Math.sin(a)) * 0.33 * v, d = soft(Math.cos(a)) * w * v; return [k * Math.sqrt(1.14 ** 2 - y * y), 1.36 + y, z + k * d]; });
    const front = (k: number) => sheet(16, 1, (u, v) => { const a = u * 2 * Math.PI, y = 0.36 + soft(Math.sin(a)) * 0.26 * v, x = soft(Math.cos(a)) * 0.62 * v; return [-k * x, 1.36 + y, k * (1.55 + Math.sqrt(Math.max(0, 1.14 ** 2 - x * x - y * y)))]; });
    body.add(new THREE.CapsuleGeometry(1.12, 3.1, 4, 14).rotateX(Math.PI / 2), N.white, 0, 1.36, 0, { shade: 0.25 }).add(box(1.3, 0.3, 3.4), N.deep, 0, 0.22, 0); put(box(0.9, 0.08, 3.2), N.cyan, 0, 0.07, 0);
    for (const k of [-1, 1]) { for (const i of [-1, 0, 1]) put(pane(k, i * 1.2, 0.48), i ? N.amber : '#fff0c8'); put(box(0.05, 0.1, 3.7), N.magenta, k * 1.13, 1.06, 0); for (const x of [-0.42, 0.42]) put(ball(0), N.white, x, 1.12, k * 2.52, [0.17, 0.17, 0.12]); put(front(k), '#8fe9ff'); }
    this.cars = [body, light].map((b, i) => { const x = b.mesh(); if (i) (x.material as THREE.Material).dispose(); const m = new THREE.InstancedMesh(x.geometry, i ? shine : x.material, 3); m.frustumCulled = false; m.castShadow = !i; this.root.add(m); return m; });
  }
  /** One round: it comes in and slows down, waits nine seconds, leaves, and for a while the line is empty. */
  update(t: number) {
    if (t === this.last) return; this.last = t; const p = (t + 33) % 74, d = p < 34 ? STOP - (STOP - 30) * (1 - p / 34) ** 2.3 : p < 43 ? STOP : p < 62 ? STOP + (FAR - 30) * ((p - 43) / 19) ** 2.1 : -1; this.root.visible = d >= 0; if (d < 0) return;
    for (let i = 0; i < 3; i++) { const { x, z, h } = at(d + (1 - i) * 5.55); this.m.makeRotationY(h).setPosition(x, TOP + 0.05, z); for (const c of this.cars) c.setMatrixAt(i, this.m); } for (const c of this.cars) c.instanceMatrix.needsUpdate = true;
  }
}
