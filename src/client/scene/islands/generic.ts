import * as THREE from 'three';
import { createRng } from '../../../shared/rng';
import { ball, Batch, box, C, clouds, cyl, DAY, disc, land, meadow, paintMesh, plinth, raceTrack, roads, scenery } from '../kit';
import type { BuildIsland } from '../view';

/** Draws any island from its data alone. Used for islands that agents added, and for a theme that cannot be loaded. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), flat = new Batch(), props = new Batch(), rng = createRng(def.id), shapes = [];
  root.add(land({ seed: def.id, a: '#b3d99a', b: '#93c98a', sand: C.sand, wet: '#e4c88f' })); roads(flat, def, C.creamDark, C.cream);
  for (const v of def.venues) {
    const { x, z } = v.center, g = v.ground; if (!g) disc(flat, v.kind === 'plaza' ? 12 : 5, 0.045, v.kind === 'plaza' ? C.cream : C.creamDark, x, z);
    if (g?.kind === 'track') shapes.push(raceTrack(flat, props, g, { edge: C.white, ground: '#eab38c', line: '#f7cfae', rail: C.white, gate: C.turq, gateTrim: C.gold, dark: C.ink, light: C.white }));
    else if (g?.kind === 'boards') for (const b of g.boards) plinth(props, b, C.mintDark, '#d9f3d0'); else if (g?.kind === 'stage') { props.add(cyl(g.r, g.r + 0.4, 0.9, 48), C.turq, g.x, 0.45, g.z).add(cyl(g.r - 0.5, g.r - 0.5, 0.06, 48), C.cream, g.x, 0.93, g.z, { shade: 0 }); shapes.push({ k: 'post' as const, x: g.x, z: g.z, r: g.r + 0.6, y0: 0, y1: 1 }); }
    if (v.kind === 'port') for (let i = 0; i < 10; i++) { const a = Math.atan2(x, z); props.add(box(3.4, 0.16, 1.1), i % 2 ? '#d9a675' : '#cf9a68', Math.sin(a) * (52 + i * 1.2), 0.12, Math.cos(a) * (52 + i * 1.2), { ry: a }); }
  }
  for (const s of def.solids) if (s.k === 'rect') { const w = s.x1 - s.x0, d = s.z1 - s.z0, x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2; if (def.venues.some((v) => v.ground?.kind === 'boards' && Math.hypot(v.center.x - x, v.center.z - z) < v.radius)) continue; props.add(box(w - 1, 5, d - 1), C.white, x, 2.5, z).add(box(w - 0.4, 0.5, d - 0.4), C.coral, x, 5.2, z); shapes.push({ k: 'box' as const, x0: s.x0, x1: s.x1, y0: 0, y1: 5.6, z0: s.z0, z1: s.z1 }); } else if (s.k === 'circle' && !def.venues.some((v) => v.ground?.kind === 'stage' && v.center.x === s.x && v.center.z === s.z)) props.add(cyl(s.r - 0.6, s.r - 0.4, 1, 28), C.white, s.x, 0.5, s.z).add(ball(2), C.gold, s.x, 1.5, s.z, { s: 0.6 });
  scenery(props, def, rng); meadow(props, def, rng, 160, [C.coral, C.gold, C.white, C.pink], '#79bf6c'); const sky = clouds(rng); root.add(paintMesh(flat), props.mesh(), sky.root);
  return { root, air: DAY, tint: { wall: ['#5fc79c', '#58cdc8'], floor: C.cream, trim: C.coral, accent: C.gold, dark: C.ink, light: C.white }, shots: {}, shapes, quality: (q) => { sky.root.visible = q !== 'low'; }, update: (_t, dt, still) => { if (!still) sky.update(dt); } };
};
