import * as THREE from 'three';
import { Batch } from '../batch';
import type { Quality } from '../engine';

/** A batch that hands its small pieces (window frames, barrels, benches, bolts) on to a second one, so that they can be left out while nobody is near enough to see them. */
export class Graded extends Batch {
  constructor(readonly fine: Batch, /** in metres */ private size: number) { super(); }
  override add(...a: Parameters<Batch['add']>) {
    const [g, , , , , o] = a, s = o?.s ?? 1, [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s; if (!g.boundingBox) g.computeBoundingBox(); const { min, max } = g.boundingBox!;
    return Math.max((max.x - min.x) * sx, (max.y - min.y) * sy, (max.z - min.z) * sz) >= this.size ? super.add(...a) : (this.fine.add(...a), this);
  }
  /** A small piece of something big, e.g. of a trunk: it always stays. */
  whole(...a: Parameters<Batch['add']>) { return super.add(...a); }
}
/** Small pieces throw shadows only from near; on weak devices `fine` is only drawn from near, and `deco` never. It is there as soon as the camera sets out for a place that is near, so nothing pops up on the way. `ground` = something of the island that is always in the picture. */
export function nearby(ground: THREE.Object3D, fine: THREE.Object3D, deco?: THREE.Object3D, reach = 105) {
  let q: Quality = 'high', far = true, away = true; const apply = () => { fine.visible = q !== 'low' || !away; fine.castShadow = !far; if (deco) { deco.visible = q !== 'low'; deco.castShadow = !far; } };
  ground.onBeforeRender = (_r, _s, camera) => { const was = far, were = away; far = camera.position.length() > reach; away = far && ((camera.userData.goal as THREE.Vector3 | undefined)?.length() ?? Infinity) > reach; if (far !== was || away !== were) apply(); }; return (now: Quality) => { q = now; apply(); };
}
