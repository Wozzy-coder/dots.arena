import { OBSTACLES, STAGE, trackPoint } from '../../shared/world/map';

const A = trackPoint(0, -1.7), B = trackPoint(0, 6.7), big = OBSTACLES.filter((o) => o.kind !== 'lamp');
/** Rough shapes of the scenery, just good enough to keep the camera out of it. Thin posts are ignored. */
export function solid(x: number, y: number, z: number): boolean {
  for (const o of big) {
    const d = Math.hypot(x - o.x, z - o.z); if (d > 3) continue;
    if (o.kind === 'tree' ? Math.hypot(d, y - 3.4) < 2.6 : o.kind === 'palm' ? d < 2.8 && y > 4 && y < 5.6 : o.kind === 'cottage' ? d < 2.7 && Math.hypot(d, Math.max(0, y - 2.2) * 1.2) < 2.8 : Math.hypot(d, y - 0.35) < 1.5) return true;
  }
  const c = Math.hypot(x, z); if ((c < 3.7 && y < 1) || (c < 1.7 && y < 3.5)) return true;
  if (Math.hypot(x - STAGE.x, z - STAGE.z) < STAGE.r + 0.7 && y < 1.05) return true;
  if (x > STAGE.x - 6.5 && x < STAGE.x - 4.1 && Math.abs(z - STAGE.z) < 5.8 && y < 8.4) return true;
  return Math.abs(x - A.x) < 0.8 && z > A.z - 0.6 && z < B.z + 0.6 && y > 3.8 && y < 5.4;
}
/** Is the line from a target to a camera at these angles free? */
export function clear(t: { x: number; y: number; z: number }, theta: number, phi: number, r: number) { for (let d = 2; d <= r; d += 0.5) if (solid(t.x + d * Math.sin(phi) * Math.sin(theta), t.y + d * Math.cos(phi), t.z + d * Math.sin(phi) * Math.cos(theta))) return false; return true; }
