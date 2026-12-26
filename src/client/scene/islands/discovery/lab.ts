import * as THREE from 'three';
import { ENGINE } from '../../../../shared/world/land/discovery';
import type { Venue } from '../../../../shared/world/terrain';
import { ball, Batch, box, cyl } from '../../kit';
import { gearFloor } from './floors';
import { hedge, lavender } from './garden';
import { arc, arch, arched, band, belt, D, deg, disc, hoop, lit, polar, towards, tube, turned, type Layers, type V3 } from './parts';

const HALL = { x: 0, z: -43.4 }, R = 7.2, TOP = 5.4, FRONT = -35.98;

/** The laboratory: a round hall with a garden under glass, a wing on each side, and a front like a rising sun. */
export function lab(L: Layers) {
  const { props: b, deco, ground: g } = L, c = HALL;
  b.add(turned([[R + 0.3, 0], [R + 0.3, 0.4], [R, 0.4], [R, TOP], [R + 0.4, TOP + 0.2], [R + 0.4, TOP + 0.62], [R + 0.1, TOP + 0.62], [R + 0.1, TOP + 0.5], [0, TOP + 0.5]], 44), D.white, c.x, 0, c.z).add(belt(R + 0.44, TOP + 0.24, 0.14, 44), D.copper, c.x, 0, c.z, { shade: 0 }).add(new THREE.CircleGeometry(6.1, 40), D.leaf, c.x, TOP + 0.56, c.z, { rx: -Math.PI / 2, shade: 0 });
  // tall windows all the way round, except where the wings and the portal are
  for (let i = -11; i <= 12; i++) { const a = i * 0.262 + Math.PI / 2, p = polar(R + 0.02, a, c), ry = Math.PI / 2 - a, to = Math.abs(i) > 7 ? deco : b; if (Math.abs(i) < 2 || (Math.abs(p.x) > 5.9 && Math.abs(p.z - c.z) < 4.2)) continue; to.add(arched(1.24, 3.5, 0.16, 5), D.white, p.x, 1.02, p.z, { ry }).add(arched(0.98, 3.2, 0.24, 5), D.window, p.x, 1.16, p.z, { ry, shade: 0.35 }); deco.add(box(0.05, 2.9, 0.28), D.white, p.x, 2.6, p.z, { ry, shade: 0 }); }
  // the portal: a round window with rays, and the door in it
  const z = FRONT, mid = 2.5; b.add(turned([[2.72, 0], [2.95, 0.1], [2.95, 1.9], [0, 1.9]], 36), D.white, 0, mid, z, { rx: -Math.PI / 2, shade: 0 }).add(new THREE.TorusGeometry(2.72, 0.17, 5, 40), D.copper, 0, mid, z).add(new THREE.CircleGeometry(2.72, 36), D.window, 0, mid, z, { shade: 0.35 });
  for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; b.add(box(1.5, 0.09, 0.1), D.white, Math.cos(a) * 1.88, mid + Math.sin(a) * 1.88, z + 0.04, { rz: a, shade: 0 }); } b.add(arch(1.12, 0.08, 14), D.white, 0, mid, z + 0.04, { shade: 0 }).add(new THREE.CircleGeometry(1.08, 18, 0, Math.PI), '#ffe08a', 0, mid, z + 0.03, { shade: 0 }).add(box(5.3, 0.14, 0.16), D.white, 0, mid, z + 0.05, { shade: 0 });
  b.add(box(1.9, mid, 0.14), D.white, 0, mid / 2, z + 0.02).add(box(1.56, mid - 0.2, 0.2), D.blue, 0, mid / 2 - 0.1, z + 0.03, { shade: 0.2 }).add(box(0.05, mid - 0.2, 0.24), D.white, 0, mid / 2 - 0.1, z + 0.03, { shade: 0 }); for (const k of [-1, 1]) deco.add(cyl(0.05, 0.05, 0.6, 5), D.gold, k * 0.18, 1.1, z + 0.18).add(new THREE.CircleGeometry(0.24, 14), D.window, k * 0.4, 1.7, z + 0.14, { shade: 0 });
  garden(L); for (const k of [-1, 1]) wing(L, k); roofs(L);
  // a terrace that goes around the hall, and the forecourt with the machine in its middle
  band(g, HALL, 8, 13.35, 0.02, D.white, 44, deg(15), deg(165)); band(g, HALL, 8, 13.05, 0.03, D.gravel, 44, deg(15.8), deg(164.2)); disc(g, { x: 0, z: -29.6 }, 8.7, 0.024, D.white, 60); band(g, HALL, 8, 13.05, 0.03, D.gravel, 20, deg(50), deg(130)); disc(g, { x: 0, z: -29.6 }, 8.35, 0.036, D.gravel, 60); gearFloor(g, ENGINE); disc(g, { x: 0, z: -35.6 }, 3.3, 0.05, D.white, 32); disc(g, { x: 0, z: -35.6 }, 2.8, 0.06, D.stone, 32);
  L.shapes.push({ k: 'post', x: c.x, z: c.z, r: R + 0.5, y0: 0, y1: TOP + 1 }, { k: 'ball', x: c.x, y: TOP + 0.55, z: c.z, r: 6.4 }, { k: 'box', x0: -3.1, x1: 3.1, y0: 0, y1: 5.6, z0: -38, z1: -35.7 }, { k: 'box', x0: -13.4, x1: -5, y0: 0, y1: 5, z0: -48.2, z1: -39.6 }, { k: 'box', x0: 5, x1: 13.4, y0: 0, y1: 5, z0: -48.2, z1: -39.6 }, { k: 'post', x: -9.6, z: -45.4, r: 2, y0: 4, y1: 7.5 }, { k: 'post', x: 9.6, z: -44.6, r: 1.8, y0: 4, y1: 7.8 });
}

/** The glass dome of the hall and what grows under it. */
function garden(L: Layers) {
  const { props: b, glass, deco } = L, c = HALL, r = 6, y = TOP + 0.55, up = 0.92, s: [number, number, number] = [1, up, 1];
  glass.add(new THREE.SphereGeometry(r, 32, 9, 0, Math.PI * 2, 0, Math.PI / 2), D.sky, c.x, y, c.z, { shade: 0, s });
  for (let k = 0; k < 6; k++) (k % 2 ? deco : b).add(arch(r + 0.02, 0.09, 20), D.white, c.x, y, c.z, { ry: (k * Math.PI) / 6, shade: 0, s }); for (const e of [0.42, 0.84, 1.22]) deco.add(hoop((r + 0.02) * Math.cos(e), 0.08, 32), D.white, c.x, y + r * up * Math.sin(e), c.z, { shade: 0 });
  b.add(turned([[0.9, 0], [0.7, 0.25], [0.14, 0.4], [0.1, 1.1], [0, 1.1]], 12), D.copper, c.x, y + r * up - 0.12, c.z).add(ball(1), D.gold, c.x, y + r * up + 1.15, c.z, { s: 0.28 });
  b.add(tube([[0, y - 0.1, c.z], [0.15, y + 1.1, c.z], [0, y + 2, c.z]], 0.24, 5), D.trunk).add(ball(2), D.leaf, c.x, y + 3.1, c.z, { s: 1.5, shade: 0.3 }); for (const [u, h, w, k] of [[1.25, 2.5, 0.5, 1.05], [-1.2, 2.6, 0.3, 1.1], [0.1, 2.3, -1.2, 1]] as const) deco.add(ball(1), D.leafLight, c.x + u, y + h, c.z + w, { s: k, shade: 0.3 });
  for (let i = 0; i < 11; i++) { const p = polar(4.6, i * 0.571, c); deco.add(ball(1), [D.leafLight, D.violet, D.leaf, '#ff9db4'][i % 4]!, p.x, y + 0.35, p.z, { s: i % 2 ? 0.55 : 0.75, shade: 0.3 }); }
}

/** One wing with a round end and round windows; `k` = 1 to the right, -1 to the left. */
function wing(L: Layers, k: number) {
  const { props: b, glass, deco } = L, w = { x: k * 9.05, z: -43.9 }, r = 3.9, h = 3.9, part = (rr: number, y: number, hh: number, color: string, shade?: number) => { b.add(cyl(rr, rr, hh, 28), color, w.x, y + hh / 2, w.z, { shade }).add(box(5, hh, rr * 2), color, w.x - k * 2.5, y + hh / 2, w.z, { shade }); };
  part(r + 0.12, 0, 0.4, D.stone); part(r, 0.4, h - 0.4, D.white); part(r + 0.2, h, 0.34, D.white, 0); part(r - 0.35, h + 0.3, 0.08, D.leafLight, 0); b.add(belt(r + 0.23, h + 0.02, 0.12), D.copper, w.x, 0, w.z, { shade: 0 });
  for (const a of [90, 58, 26, -6, -38, -70]) { const q = deg(k > 0 ? a : 180 - a), p = polar(r + 0.02, q, w), ry = Math.PI / 2 - q; (a > 0 ? b : deco).add(new THREE.CircleGeometry(0.72, 18), D.window, p.x + Math.cos(q) * 0.03, 2.25, p.z + Math.sin(q) * 0.03, { ry, shade: 0.35 }).add(new THREE.CircleGeometry(0.86, 18), D.copper, p.x + Math.cos(q) * 0.02, 2.25, p.z + Math.sin(q) * 0.02, { ry, shade: 0.1 }); }
  for (const x of [0, 1.9]) { glass.add(new THREE.SphereGeometry(0.75, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2), D.sky, w.x - k * x, h + 0.36, w.z + 1.6, { shade: 0 }); deco.add(hoop(0.76, 0.07, 14), D.white, w.x - k * x, h + 0.38, w.z + 1.6); }
  // rows of flowers that follow the wall of the hall, and a slim tree beside the portal
  const side = (a0: number, a1: number) => (k > 0 ? [a0, a1] : [180 - a1, 180 - a0]) as [number, number]; hedge(b, arc(12.35, ...(side(20, 34).map(deg) as [number, number]), HALL, 1.4)); lavender(deco, [[9.6, ...side(29, 43)], [11, ...side(24, 38)]], HALL);
  b.add(turned([[0, 0.05], [0.5, 0.2], [0.55, 0.7], [0.3, 2.4], [0, 3.4]], 12, true), D.leafDark, k * 5.1, 0, -36.9, { shade: 0.3 });
}

/** On the roofs: a dish that listens to the sky, and a pipe that makes small clouds. */
function roofs(L: Layers) {
  const { props: b, deco } = L, dish = new Batch().add(turned([[0.2, 0], [0.9, 0.16], [1.5, 0.62], [1.56, 0.62], [0.95, 0.06], [0, -0.1]], 20, true), D.white, 0, 0, 0, { shade: 0.1 }).add(cyl(0.05, 0.05, 1.2, 4), D.copper, 0, 0.6, 0).add(ball(0), D.copper, 0, 1.2, 0, { s: 0.18 }).mesh(), mast = new THREE.Group();
  dish.matrixAutoUpdate = true; dish.position.y = 0.95; dish.rotation.x = 0.85; mast.position.set(-9.6, 4.3, -45.4); mast.add(dish); L.root.add(mast); L.moves.push((t) => { mast.rotation.y = 0.5 + t * 0.16; }); b.add(turned([[0.5, 0], [0.3, 0.3], [0.16, 0.95], [0, 0.95]], 10), D.stone, -9.6, 4.2, -45.4);
  deco.add(tube([[8.4, 4.1, -45.6], [8.4, 6.2, -45.6], [9.3, 6.9, -45.6], [10.2, 6.3, -45.6], [10.2, 4.1, -45.6]], 0.2, 16, 6), D.copper); b.add(turned([[0.34, 0], [0.34, 2.7], [0.62, 3.1], [0.62, 3.25], [0.4, 3.1], [0, 3]], 12), D.copper, 10.6, 4.2, -43.6);
  deco.add(ball(2), D.copper, 5.6, 2.3, -49.2, { s: 1.35, shade: 0.2 }); for (const [u, w] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]] as const) deco.add(cyl(0.08, 0.08, 1.6, 4), D.white, 5.6 + u, 0.8, -49.2 + w); deco.add(tube([[5.6, 3.6, -49.2], [5.6, 4.6, -49], [7.2, 4.9, -47.8], [8.2, 4.3, -46.8]], 0.12, 10), D.copper);
  const puff = new THREE.InstancedMesh(ball(1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }), 7), M = new THREE.Matrix4(); puff.frustumCulled = false; L.root.add(puff); L.extras.push(puff);
  L.moves.push((t) => { for (let i = 0; i < 7; i++) { const k = (t * 0.07 + i / 7) % 1, s = 0.3 + Math.sin(Math.min(1, k * 1.15) * Math.PI) * 0.85; puff.setMatrixAt(i, M.makeScale(s, s * 0.8, s).setPosition(10.6 + k * 2.6 + Math.sin(k * 7 + i) * 0.25, 7.5 + k * 5.2, -43.6 - k * 1.2)); } puff.instanceMatrix.needsUpdate = true; });
}

/** The thinking machine: a round fellow with gears for ears and copper pipes around the belly, with a desk for everybody who thinks along. */
export function engine(L: Layers, v: Venue) {
  const { props: b, ground: g, glow } = L, { x, z } = ENGINE;
  b.add(turned([[1.7, 0], [1.7, 0.22], [1.45, 0.3], [1.45, 0.55], [1.2, 0.62]], 24), D.white, x, 0, z).add(hoop(1.46, 0.08, 24, 4), D.copper, x, 0.42, z).add(turned([[1, 0.6], [1.28, 0.95], [1.36, 1.35], [1.3, 1.7], [0, 1.72]], 24, true), D.blue, x, 0, z, { shade: 0.25 }).add(hoop(1.35, 0.09, 24, 4), D.copper, x, 1.66, z);
  for (let i = 0; i < 12; i++) { const p = polar(1.33, (i / 12) * Math.PI * 2, ENGINE); glow.add(ball(0), i % 2 ? '#ffe9a6' : '#d9f6ff', p.x, 1.28, p.z, { s: 0.11, shade: 0 }); }
  for (const a of [35, 145, 215, 325]) { const o = (r: number, y: number, turn = 0): V3 => { const p = polar(r, deg(a + turn), ENGINE); return [p.x, y, p.z]; }; b.add(tube([o(1.5, 0.2), o(1.66, 0.6), o(1.68, 1.05, 5), o(1.5, 1.45, 9), o(1.1, 1.5, 11)], 0.085, 9, 5), D.copper); }
  // The head looks around; its face is a screen.
  const head = new Batch().add(turned([[1.24, 0], [1.4, 0.35], [1.38, 0.95], [1.05, 1.55], [0.5, 1.86], [0, 1.92]], 26, true), D.white, 0, 0, 0, { shade: 0.18 }).add(new THREE.SphereGeometry(1, 22, 6, 0, Math.PI * 2, 0, Math.PI / 2), D.ink, 0, 0.84, 1.08, { rx: Math.PI / 2 - 0.12, s: [0.98, 0.42, 0.76], shade: 0 }).add(new THREE.TorusGeometry(1, 0.09, 4, 30), D.copper, 0, 0.86, 1.1, { rx: -0.12, s: [1, 0.78, 1] }).add(cyl(0.03, 0.03, 0.42, 4), D.copper, 0, 2.05, 0).add(hoop(0.3, 0.05, 14), D.copper, 0, 1.8, 0).mesh();
  const face = lit(new Batch().add(ball(1), '#8ff3ff', -0.36, 0.95, 1.46, { s: [0.15, 0.24, 0.07], shade: 0 }).add(ball(1), '#8ff3ff', 0.36, 0.95, 1.46, { s: [0.15, 0.24, 0.07], shade: 0 }).add(new THREE.TorusGeometry(0.2, 0.035, 3, 10, Math.PI), '#8ff3ff', 0, 0.62, 1.47, { rz: Math.PI, shade: 0 }).add(ball(1), '#ffe08a', 0, 2.3, 0, { s: 0.17, shade: 0 }));
  const turn = new THREE.Group(), gears = new THREE.InstancedMesh(cog(), new THREE.MeshStandardMaterial({ color: D.copper, roughness: 0.55 }), 2), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1); gears.castShadow = true; turn.position.set(x, 1.72, z); turn.add(head, face, gears); L.root.add(turn);
  L.moves.push((t) => { // it looks from one to the next and rests on each for a while
    const k = t / 5, i = Math.floor(k), u = Math.min(1, (k - i) * 4), look = (n: number) => Math.sin(n * 2.4) * 0.75; turn.rotation.y = look(i) + (look(i + 1) - look(i)) * u * u * (3 - 2 * u);
    for (const s of [0, 1]) gears.setMatrixAt(s, M.compose(P.set(s ? 1.42 : -1.42, 0.8, -0.05), Q.setFromEuler(E.set(t * (s ? 0.5 : -0.5), 0, Math.PI / 2)), S)); gears.instanceMatrix.needsUpdate = true;
  });
  for (const p of v.players) {
    const a = towards(p, ENGINE), d = { x: p.x + Math.sin(a) * 1.14, z: p.z + Math.cos(a) * 1.14 }; disc(g, p, 0.92, 0.05, D.white, 24); band(g, p, 0.76, 0.86, 0.06, D.sky, 24); b.add(turned([[0.36, 0], [0.36, 0.07], [0.09, 0.16], [0.07, 0.84]], 8), D.white, d.x, 0, d.z).add(box(1, 0.07, 0.52), D.white, d.x, 0.88, d.z, { ry: a }).add(box(0.86, 0.03, 0.4), D.sky, d.x, 0.93, d.z, { ry: a, shade: 0 });
  }
  L.shapes.push({ k: 'post', x, z, r: 1.8, y0: 0, y1: 4.1 });
}
/** A gear that lies flat. */
function cog(r = 0.52, teeth = 9, thick = 0.2) { const s = new THREE.Shape(); for (let i = 0; i < teeth; i++) for (const [q, w] of [[0, 1], [0.4, 1], [0.5, 1.26], [0.9, 1.26]] as const) { const a = ((i + q) / teeth) * Math.PI * 2; if (i || q) s.lineTo(Math.cos(a) * r * w, Math.sin(a) * r * w); else s.moveTo(r * w, 0); } s.closePath(); const h = new THREE.Path(); h.absarc(0, 0, r * 0.4, 0, Math.PI * 2, true); s.holes.push(h); return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 7 }).translate(0, 0, -thick / 2).rotateX(Math.PI / 2); }
