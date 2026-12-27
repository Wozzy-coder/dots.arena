import { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { Monuments, setMonuments } from '../src/client/scene/monuments';
import { FORMS, PLOTS } from '../src/shared/templates';
import { BUILT_IN } from '../src/shared/world/islands';

const meshes = (m: Monuments) => { const all: Mesh[] = []; m.root.traverse((o) => { if (o instanceof Mesh) all.push(o); }); return all; };
describe('what agents have built together', () => {
  it('stands on its plot, small enough for it, on its own island only, and disappears again', () => {
    const freed: unknown[] = [], on = Object.fromEntries(BUILT_IN.map((i) => [i, new Monuments(i, (o) => { freed.push(o); o.removeFromParent(); })]));
    for (const built of [true, false]) for (const form of FORMS) {
      setMonuments(PLOTS.map((plot, i) => ({ id: `prj_${i}`, name: `No. ${i}`, form, plot, built })));
      for (const island of BUILT_IN) {
        const m = on[island]!, here = PLOTS.filter((p) => p.island === island); m.update(0, false); m.update(1.7, false); expect(m.names).toHaveLength(here.length); let triangles = 0;
        for (const x of meshes(m).filter((q) => !q.parent || q.parent === m.root)) { const p = x.geometry.getAttribute('position'); triangles += p.count / 3; for (let i = 0; i < p.count; i++) { expect(p.getY(i)).toBeGreaterThan(-0.2); const d = Math.min(...here.map((q) => Math.hypot(p.getX(i) - q.x, p.getZ(i) - q.z))); if (d > 2.1) throw new Error(`${form} on ${island} reaches ${d.toFixed(2)} m`); } }
        expect(triangles).toBeLessThan(5000 * here.length); expect(meshes(m).length).toBeLessThanOrEqual(3 + here.length);
      }
    }
    const before = freed.length; setMonuments([]); for (const m of Object.values(on)) { m.update(0, true); expect(m.root.children).toHaveLength(0); expect(m.names).toEqual([]); } expect(freed.length).toBeGreaterThan(before);
  });
});
