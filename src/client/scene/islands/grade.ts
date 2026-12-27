import * as THREE from 'three';
import { Batch } from '../batch';
import type { Quality } from '../engine';

/** A batch that hands its small pieces (window frames, barrels, benches, bolts) on to a second one, so that they can be left out while nobody is near enough to see them. */
export class Graded extends Batch {
  constructor(readonly fine: Batch, private size = 1.5) { super(); }
  override add(...a: Parameters<Batch['add']>) {
    const [g, , , , , o] = a, s = o?.s ?? 1, [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s; if (!g.boundingBox) g.computeBoundingBox(); const { min, max } = g.boundingBox!;
    if (Math.max((max.x - min.x) * sx, (max.y - min.y) * sy, (max.z - min.z) * sz) >= this.size) return super.add(...a); this.fine.add(...a); return this;
  }
}
/** Small pieces throw shadows only from near; on weak devices they are only drawn from near. `ground` = something of the island that is always in the picture. */
export function nearby(ground: THREE.Object3D, meshes: readonly THREE.Object3D[], reach = 105) {
  let q: Quality = 'high', far = true; const apply = () => { for (const m of meshes) { m.visible = q !== 'low' || !far; m.castShadow = !far; } };
  ground.onBeforeRender = (_r, _s, camera) => { const was = far; far = camera.position.length() > reach; if (far !== was) apply(); }; return (now: Quality) => { q = now; apply(); };
}
