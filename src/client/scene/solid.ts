import type { IslandDef } from '../../shared/world/terrain';

/** Rough shapes of the scenery, just good enough to keep the camera out of it. */
export type Shape = { k: 'ball'; x: number; y: number; z: number; r: number } | { k: 'post'; x: number; z: number; r: number; y0: number; y1: number } | { k: 'box'; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
/** Shapes of the obstacle kinds. Thin things such as lamps are left out on purpose: they pass through the picture without covering it. */
const KINDS: Record<string, (x: number, z: number, r: number) => Shape[]> = {
  tree: (x, z) => [{ k: 'ball', x, y: 3.4, z, r: 2.6 }], palm: (x, z) => [{ k: 'post', x, z, r: 2.8, y0: 4, y1: 5.6 }], rock: (x, z) => [{ k: 'ball', x, y: 0.35, z, r: 1.5 }], cottage: (x, z) => [{ k: 'ball', x, y: 1.4, z, r: 3.1 }],
  stall: (x, z) => [{ k: 'post', x, z, r: 1.9, y0: 0, y1: 3.4 }], oak: (x, z) => [{ k: 'ball', x, y: 4, z, r: 2.9 }], pine: (x, z) => [{ k: 'post', x, z, r: 1.7, y0: 0.6, y1: 6.4 }], house: (x, z) => [{ k: 'post', x, z, r: 3.4, y0: 0, y1: 6 }], tower: (x, z) => [{ k: 'post', x, z, r: 3.6, y0: 0, y1: 15 }],
  dome: (x, z) => [{ k: 'ball', x, y: 0.4, z, r: 4 }], block: (x, z) => [{ k: 'post', x, z, r: 1.7, y0: 0, y1: 2.6 }], crystal: (x, z) => [{ k: 'post', x, z, r: 1.4, y0: 0, y1: 3.4 }], cone: (x, z) => [{ k: 'post', x, z, r: 1, y0: 0, y1: 3.2 }], ball: (x, z) => [{ k: 'ball', x, y: 1.3, z, r: 1.3 }], planter: (x, z) => [{ k: 'post', x, z, r: 1.3, y0: 0, y1: 2 }],
};
const CELL = 8;
export class Solids {
  private cells = new Map<string, Shape[]>();
  constructor(def: IslandDef, more: Shape[] = []) { for (const s of [...def.obstacles.flatMap((o) => KINDS[o.kind]?.(o.x, o.z, o.r) ?? []), ...more]) this.add(s); }
  private add(s: Shape) {
    const [x0, x1, z0, z1] = s.k === 'box' ? [s.x0, s.x1, s.z0, s.z1] : [s.x - s.r, s.x + s.r, s.z - s.r, s.z + s.r];
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = `${i},${j}`, l = this.cells.get(k); if (l) l.push(s); else this.cells.set(k, [s]); }
  }
  at = (x: number, y: number, z: number): boolean => {
    for (const s of this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
      if (s.k === 'ball' ? Math.hypot(x - s.x, y - s.y, z - s.z) < s.r : s.k === 'post' ? y > s.y0 && y < s.y1 && Math.hypot(x - s.x, z - s.z) < s.r : x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1 && z > s.z0 && z < s.z1) return true;
    }
    return false;
  };
  /** Is the line from a target to a camera at these angles free? */
  clear(t: { x: number; y: number; z: number }, theta: number, phi: number, r: number) { for (let d = 2; d <= r; d += 0.5) if (this.at(t.x + d * Math.sin(phi) * Math.sin(theta), t.y + d * Math.cos(phi), t.z + d * Math.sin(phi) * Math.cos(theta))) return false; return true; }
}
