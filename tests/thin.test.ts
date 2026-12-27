import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it, vi } from 'vitest';
import { full, prepare, slim, thin } from '../src/client/scene/thin';

const painted = (g: THREE.BufferGeometry, color: string, x = 0, y = 0) => { const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), n = q.attributes.position!.count; q.translate(x, y, 0); q.deleteAttribute('uv'); q.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3)); return q; };
const tris = (g: THREE.BufferGeometry) => (g.index ?? g.attributes.position!).count / 3, box = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
const surface = (g: THREE.BufferGeometry, counts = (_: THREE.Vector3) => true) => { const p = g.attributes.position!; let s = 0; for (let i = 0; i < p.count; i += 3) { const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]; if (v.every(counts)) s += new THREE.Triangle(...v).getArea(); } return s; };
const disc = (r: number, color: string, y: number) => painted(new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2), color, 0, y);

describe('simple shapes for what is far away', () => {
  it('draws a round thing with far fewer triangles and about the same size', () => {
    for (const [r, share] of [[0.35, 0.25], [0.8, 0.45]] as const) {
      const g = painted(new THREE.SphereGeometry(r, 24, 16), '#ff0000'), t = thin(g, 0.8)!, a = box(g), b = box(t); expect(tris(t)).toBeLessThan(tris(g) * share);
      for (const k of ['x', 'y', 'z'] as const) { expect(Math.abs(a.min[k] - b.min[k])).toBeLessThan(0.2); expect(Math.abs(a.max[k] - b.max[k])).toBeLessThan(0.2); }
    }
  });
  it('keeps every piece, and painted ground in its order', () => {
    const g = mergeGeometries([disc(6, '#00ff00', 0), disc(4, '#ffffff', 0.01), disc(2, '#0000ff', 0.02), painted(new THREE.BoxGeometry(0.05, 0.05, 6), '#ff0000', 9)])!, t = thin(g, 0.8)!, c = t.attributes.color!, seen: string[] = [];
    for (let i = 0; i < c.count; i++) { const k = [c.getX(i), c.getY(i), c.getZ(i)].map(Math.round).join(''); if (seen.at(-1) !== k) seen.push(k); } expect(seen).toEqual(['010', '111', '001', '100']); expect(tris(t)).toBeLessThan(tris(g));
  });
  it('keeps a roof level, so that it does not cut into what lies on it', () => {
    const level = (g: THREE.BufferGeometry) => surface(g, (v) => Math.abs(v.y - 0.04) < 0.01), g = mergeGeometries([painted(new THREE.CylinderGeometry(3.55, 3.55, 0.08, 28), '#ffffff'), painted(new THREE.SphereGeometry(0.35, 24, 16), '#00ff00', 0, 9)])!;
    expect(level(thin(g, 0.8)!)).toBeGreaterThan(0.95 * level(g));
  });
  it('hangs no skin between a rope and its ends, and lets no stalk vanish', () => {
    const sag = new THREE.CatmullRomCurve3(Array.from({ length: 15 }, (_, i) => new THREE.Vector3((16 * i) / 14, 3 - Math.sin((i / 14) * Math.PI) * 1.6, (16 * i) / 30))), rope = painted(new THREE.TubeGeometry(sag, 28, 0.025, 3), '#ffffff'), was = surface(rope), is = surface(thin(rope, 0.8) ?? rope); expect(is).toBeLessThan(1.15 * was); expect(is).toBeGreaterThan(0.8 * was);
    for (const cell of [0.3, 0.8]) for (const long of [0.6, 1.4]) { const g = painted(new THREE.CylinderGeometry(0.03, 0.03, long, 12, 6), '#ffffff'), b = box(thin(g, cell) ?? g); expect(b.max.y - b.min.y).toBeGreaterThan(0.85 * long); }
  });
  it('bends like the full shape', () => {
    const g = painted(new THREE.PlaneGeometry(1, 1, 12, 12), '#0000ff'), p = g.attributes.position!, bent = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3); for (let i = 0; i < p.count; i++) bent.setXYZ(i, 0, 0, p.getY(i) * 2 + p.getX(i)); g.morphAttributes.position = [bent]; g.morphTargetsRelative = true;
    const t = thin(g, 0.3)!, q = t.attributes.position!, m = t.morphAttributes.position![0]!; expect(t.morphTargetsRelative).toBe(true); expect(m.count).toBe(q.count); for (let i = 0; i < q.count; i++) expect(m.getZ(i)).toBeCloseTo(q.getY(i) * 2 + q.getX(i), 5);
  });
  it('leaves what is already simple as it is', () => { expect(thin(painted(new THREE.BoxGeometry(1, 1, 1), '#ffffff'), 0.8)).toBeNull(); });
  it('makes the simple shape once, gives the full one back and frees both together', () => {
    const g = painted(new THREE.SphereGeometry(0.8, 24, 16), '#ff0000'), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), root = new THREE.Group().add(m); slim(root, true); const t = m.geometry, gone = vi.fn(); t.addEventListener('dispose', gone);
    expect(t).not.toBe(g); expect(full(t)).toBe(g); slim(root, false); expect(m.geometry).toBe(g); slim(root, true); expect(m.geometry).toBe(t); full(m.geometry).dispose(); expect(gone).toHaveBeenCalledTimes(1);
  });
  it('can make the simple shapes ahead, without showing them yet', async () => {
    const m = new THREE.Mesh(painted(new THREE.SphereGeometry(0.8, 24, 16), '#ff0000'), new THREE.MeshBasicMaterial()), g = m.geometry, root = new THREE.Group().add(m); await prepare(root); expect(m.geometry).toBe(g); const t = g.userData.thin; expect(t).toBeInstanceOf(THREE.BufferGeometry); slim(root, true); expect(m.geometry).toBe(t);
  });
  it('leaves hidden things and shapes that forbid it alone', () => {
    const make = () => new THREE.Mesh(painted(new THREE.SphereGeometry(0.8, 24, 16), '#ff0000'), new THREE.MeshBasicMaterial()), a = make(), b = make(), g = a.geometry, h = b.geometry, root = new THREE.Group().add(a, b); a.visible = false; h.userData.thin = null;
    slim(root, true, 0.8, false); expect(a.geometry).toBe(g); expect(b.geometry).toBe(h); slim(root, true); expect(a.geometry).not.toBe(g); expect(b.geometry).toBe(h);
  });
});
