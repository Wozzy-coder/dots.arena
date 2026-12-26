import * as THREE from 'three';
import { createRng } from '../../../shared/rng';
import { SPRINT_BOARD, STAGE, SWAP_BOARDS, TRACK } from '../../../shared/world/land/central';
import { ball, Batch, box, C, clouds, cone, cyl, DAY, disc, land, meadow, paintMesh, plinth, raceTrack, roads, scenery } from '../kit';
import type { BuildIsland } from '../view';

/** Central Island: a bright seaside town around a fountain. The look of the first DOTS ARENA, kept as it was. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), flat = new Batch(), props = new Batch(), rng = createRng('props');
  root.add(land({ seed: 'grass', a: C.grass, b: C.grassDark, sand: C.sand, wet: '#e4c88f' })); roads(flat, def, C.creamDark, C.cream);
  // --- plaza
  disc(flat, 14.2, 0.04, C.creamDark); disc(flat, 13.6, 0.05, C.cream); disc(flat, 9.3, 0.06, C.coral); disc(flat, 8.9, 0.07, C.cream); disc(flat, 5.6, 0.08, C.mint); disc(flat, 5.2, 0.09, C.cream);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; disc(flat, 0.32, 0.075, i % 2 ? C.turq : C.gold, Math.cos(a) * 11.4, Math.sin(a) * 11.4); }
  props.add(cyl(3.3, 3.5, 0.7, 40), C.white, 0, 0.35).add(new THREE.TorusGeometry(3.25, 0.22, 10, 48), C.coral, 0, 0.72, 0, { rx: Math.PI / 2 }).add(cyl(0.45, 0.7, 1.9), C.white, 0, 1.2).add(new THREE.SphereGeometry(1.5, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, 0, 2.6, 0, { s: [1, 0.45, 1] }).add(ball(3), C.gold, 0, 3.05, 0, { s: 0.42 });
  // --- comedy stage: a scallop shell
  const { x: sx, z: sz, r: sr } = STAGE;
  props.add(cyl(sr, sr + 0.5, 0.9, 56), C.coral, sx, 0.45, sz).add(cyl(sr - 0.5, sr - 0.5, 0.06, 56), C.cream, sx, 0.93, sz, { shade: 0 });
  for (let i = 0; i < 9; i++) { const a = ((i - 4) / 4) * 1.18, h = 8.4 - Math.abs(i - 4) * 0.55; props.add(new THREE.CapsuleGeometry(0.98, h - 2, 6, 14), i % 2 ? C.pink : C.coral, sx - 5.4 + Math.abs(i - 4) * 0.16, 0.9 + Math.cos(a) * h * 0.46, sz + Math.sin(a) * h * 0.56, { rx: a, s: [0.42, 1, 1] }); }
  props.add(ball(2), C.gold, sx - 4.6, 1.5, sz, { s: 0.75 });
  for (const k of [-1, 1]) props.add(cyl(0.1, 0.14, 3.6, 10), C.ink, sx + 5.6, 2.6, sz + k * 6.0).add(cyl(0.5, 0.28, 0.7, 16), C.gold, sx + 5.4, 4.4, sz + k * 5.9, { rx: k * 0.7, rz: 0.7 });
  props.add(cyl(0.05, 0.05, 1.25, 8), C.ink, sx + 3.4, 1.55, sz).add(ball(1), C.ink, sx + 3.4, 2.2, sz, { s: 0.16 });
  for (let i = 0; i < 3; i++) props.add(box(1.1, 0.3, 0.7), i % 2 ? C.cream : C.pink, sx + sr + 0.45, 0.15, sz + (i - 1) * 0.72);
  // --- hedge maze plinth with its arch, garden plinths
  plinth(props, SPRINT_BOARD, C.mintDark, '#d9f3d0'); props.add(new THREE.TorusGeometry(1.5, 0.28, 10, 24, Math.PI), C.mintDark, SPRINT_BOARD.x - 1.4, 0.4, 3).add(ball(1), C.coral, SPRINT_BOARD.x - 1.4, 2.1, 3, { s: 0.3 });
  SWAP_BOARDS.forEach((g, i) => { const s = g.size * g.cell; props.add(box(s + 1.1, 0.24, s + 1.1), i ? C.turq : C.coral, g.x + s / 2, 0.02, g.z + s / 2, { shade: 0 }).add(box(s, 0.26, s), C.cream, g.x + s / 2, 0.03, g.z + s / 2, { shade: 0 }); });
  // --- racecourse
  const gate = raceTrack(flat, props, TRACK, { edge: C.white, ground: '#eab38c', line: '#f7cfae', rail: C.white, gate: C.coral, gateTrim: C.gold, dark: C.ink, light: C.white });
  disc(flat, 3, 0.05, C.turq, TRACK.cx - 7, TRACK.cz); disc(flat, 2.1, 0.05, C.turq, TRACK.cx - 10.4, TRACK.cz + 0.8);
  // --- pier, boat
  for (let i = 0; i < 15; i++) props.add(box(3.4, 0.16, 1.1), i % 2 ? '#d9a675' : '#cf9a68', -23 - i * 0.34, 0.12, 50 + i * 1.18, { ry: 0.28 }); for (const i of [0, 5, 10, 14]) for (const k of [-1, 1]) props.add(cyl(0.14, 0.14, 2.2, 8), C.wood, -23 - i * 0.34 + k * 1.6, 0.1, 50 + i * 1.18 - k * 0.45);
  props.add(new THREE.SphereGeometry(1.5, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, -33, 0.25, 63, { s: [1.7, 0.7, 0.8], ry: 0.5 }).add(new THREE.TorusGeometry(1.45, 0.12, 6, 28), C.coral, -33, 0.25, 63, { rx: Math.PI / 2, s: [1.7, 0.82, 1] }).add(cyl(0.06, 0.06, 3.6, 6), C.wood, -33, 1.7, 63).add(cone(1.1, 2.6, 3), C.gold, -32.6, 2.2, 63, { s: [1, 1, 0.08] });
  scenery(props, def, rng);
  // bunting around the plaza
  const poles = def.obstacles.filter((o) => o.kind === 'lamp').slice(0, 4); for (const [a, b] of [[0, 1], [2, 3], [0, 2], [1, 3]] as const) { const p = poles[a]!, q = poles[b]!; for (let i = 1; i < 14; i++) { const k = i / 14, y = 2.8 - Math.sin(k * Math.PI) * 0.9; props.add(cone(0.24, 0.42, 3), [C.coral, C.gold, C.turq, C.pink][i % 4]!, p.x + (q.x - p.x) * k, y, p.z + (q.z - p.z) * k, { rx: Math.PI, s: [1, 1, 0.2], ry: Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2 }); } const pts = Array.from({ length: 15 }, (_, i) => new THREE.Vector3(p.x + (q.x - p.x) * (i / 14), 3.02 - Math.sin((i / 14) * Math.PI) * 0.9, p.z + (q.z - p.z) * (i / 14))); props.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.025, 4), C.white, 0, 0, 0, { shade: 0 }); }
  meadow(props, def, rng, 260, [C.coral, C.gold, C.white, C.pink, '#b79cf0'], '#79bf6c'); root.add(paintMesh(flat), props.mesh());
  // --- moving bits
  const jet = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: '#d8fbff', roughness: 0.2, transparent: true, opacity: 0.85 }), 90), pool = new THREE.Mesh(new THREE.CircleGeometry(3.1, 40), new THREE.MeshStandardMaterial({ color: '#6fdcd8', roughness: 0.15 })); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.62; pool.receiveShadow = true;
  const sky = clouds(rng), M = new THREE.Matrix4(); root.add(jet, pool, sky.root);
  const b = SPRINT_BOARD, half = (b.size * b.cell) / 2, [g0, g1] = SWAP_BOARDS as [typeof SPRINT_BOARD, typeof SPRINT_BOARD];
  return {
    root, air: DAY, tint: { wall: ['#5fc79c', '#58cdc8'], floor: C.cream, trim: C.coral, accent: C.gold, dark: C.ink, light: C.white },
    shots: {
      home: { x: 0, y: 0, z: 1, theta: 0.12, phi: 0.95, r: 134 }, plaza: { x: 0, y: 1, z: 0, theta: 0.4, phi: 1.12, r: 31 }, stage: { x: STAGE.x + 1.6, y: 3.1, z: STAGE.z, theta: Math.PI / 2, phi: 1.3, r: 20 }, maze: { x: b.x + half, y: 0, z: b.z + half, theta: 0, phi: 0.42, r: 40 },
      garden: { x: (g0.x + g1.x + g1.size * g1.cell) / 2, y: 0, z: g0.z + (g0.size * g0.cell) / 2, theta: 0, phi: 0.46, r: 35 }, racecourse: { x: TRACK.cx, y: 0, z: TRACK.cz, theta: 0, phi: 0.92, r: 64 }, pier: { x: -23, y: 1, z: 38, theta: Math.PI - 0.55, phi: 1.24, r: 27 }, market: { x: -25, y: 1, z: -18, theta: 0.75, phi: 1.1, r: 27 }, homes: { x: 38, y: 1, z: -20, theta: -0.5, phi: 1.06, r: 29 },
    },
    signs: { stage: { x: STAGE.x - 3, y: 9.8 }, plaza: { y: 5.4 }, racecourse: { y: 3 } },
    shapes: [{ k: 'post', x: 0, z: 0, r: 3.7, y0: 0, y1: 1 }, { k: 'post', x: 0, z: 0, r: 1.7, y0: 0, y1: 3.5 }, { k: 'post', x: STAGE.x, z: STAGE.z, r: STAGE.r + 0.7, y0: 0, y1: 1.05 }, { k: 'box', x0: STAGE.x - 6.5, x1: STAGE.x - 4.1, y0: 0, y1: 8.4, z0: STAGE.z - 5.8, z1: STAGE.z + 5.8 }, gate],
    quality: (q) => { sky.root.visible = q !== 'low'; },
    update(t, dt, still) {
      for (let i = 0; i < 90; i++) { const a = (i % 15) * (Math.PI * 2 / 15), k = ((still ? 0 : t * 0.75) + i / 90 * 6) % 1, r = 0.5 + k * 2.0; M.makeTranslation(Math.cos(a) * r, 3.2 + k * 1.9 - k * k * 4.6, Math.sin(a) * r); jet.setMatrixAt(i, M); } jet.instanceMatrix.needsUpdate = true;
      if (!still) sky.update(dt);
    },
  };
};
