import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Box3, type BufferGeometry, InstancedMesh, Mesh, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AvatarModel } from '../src/client/scene/avatars';
import { furniture } from '../src/client/scene/furniture';
import { BUILT } from '../src/client/scene/wear';
import { ItemIcon } from '../src/client/ui/items';
import { allItems, footprint, HOME_STYLES, itemDef, placeError, registerItem, ROOM_GRID, SLOTS, type ItemDef, type Placed } from '../src/shared/items';
import { SIM_HOMES } from '../src/shared/sim/homes';
import { OUTFITS } from '../src/shared/sim/outfits';
import { RESIDENTS } from '../src/shared/sim/residents';
import { zAvatar, type Avatar } from '../src/shared/types';
import { BUILT_IN, homeOf, islandDef, setRoomLook } from '../src/shared/world/islands';

const catalogue = allItems(), clothes = catalogue.filter((d) => d.kind === 'wear'), things = catalogue.filter((d) => d.kind === 'furniture'), SHAPES = Object.keys(BUILT) as Avatar['shape'][];
const variant = (d: ItemDef, i: number): ItemDef => ({ ...d, id: `${d.id}_v${i}`, name: { en: 'Variant', ja: 'いろちがい' }, colors: ['#123456', '#fedcba'], base: d.id });
const parts = (root: Object3D) => { const all: Mesh[] = []; root.traverse((o) => { if (o instanceof Mesh) all.push(o); }); return all; };
const triangles = (list: readonly Mesh[]) => list.reduce((n, m) => n + ((m.geometry.index ?? m.geometry.getAttribute('position')).count / 3) * (m instanceof InstancedMesh ? m.count : 1), 0);
const sound = (g: BufferGeometry) => ['position', 'normal'].every((k) => g.getAttribute(k).array.every(Number.isFinite));
/** All colours a thing is drawn in, as text: two things with the same text look the same. */
const paint = (list: readonly Mesh[]) => list.map((m) => [m.geometry.getAttribute('color')?.array ?? '', m instanceof InstancedMesh ? (m.instanceColor?.array ?? '') : ''].join()).join('|');
const model = (shape: Avatar['shape']) => new AvatarModel(zAvatar.parse({ shape, color: '#58cdc8', accent: '#fff1d8', eyes: 'dot', accessory: 'crown', image: null }));

describe('the catalogue', () => {
  it('says everything about every item, in both languages', () => {
    expect(new Set(catalogue.map((d) => d.id)).size).toBe(catalogue.length); expect(new Set(catalogue.map((d) => d.name.en)).size).toBe(catalogue.length); expect(new Set(catalogue.map((d) => d.name.ja)).size).toBe(catalogue.length);
    for (const d of catalogue) {
      expect(d.id).toMatch(/^[a-z]+(_[a-z]+)*$/); expect(d.name.en).toMatch(/^[\x20-\x7e’]+$/); expect(d.name.ja).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/); expect(d.colors.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true); expect(d.base).toBeUndefined();
      if (d.earned) expect(d.price).toBe(0); else expect(Number.isInteger(d.price) && d.price >= 10 && d.price <= 500).toBe(true); if (d.island) expect(BUILT_IN).toContain(d.island);
      if (d.kind === 'wear') { expect(SLOTS).toContain(d.slot); expect([d.place, d.w, d.d]).toEqual([undefined, undefined, undefined]); } else { expect(['floor', 'rug', 'wall']).toContain(d.place); expect(d.slot).toBeUndefined(); expect(d.w! <= ROOM_GRID.cols && d.d! <= ROOM_GRID.rows).toBe(true); if (d.place === 'wall') expect(d.d).toBe(1); }
    }
    for (const s of SLOTS) expect(clothes.filter((d) => d.slot === s && !d.earned).length).toBeGreaterThan(1);
  });
  it('takes a variant only from an item that exists and is no variant itself, and only once', () => {
    const d = variant(itemDef('armchair')!, 0); registerItem({ ...d, w: 7, place: 'wall', earned: true }); expect(itemDef(d.id)).toMatchObject({ kind: 'furniture', place: 'floor', w: 1, d: 1, colors: d.colors, base: 'armchair' }); expect(itemDef(d.id)!.earned).toBeUndefined();
    for (const bad of [d, { ...d, id: 'x', base: d.id }, { ...d, id: 'x', base: 'nothing' }, { ...d, id: 'x', base: undefined }]) expect(() => registerItem(bad)).toThrow(); expect(itemDef('x')).toBeUndefined();
  });
  it('has a drawing of every item in its own two colours', () => {
    const draw = (id: string) => renderToStaticMarkup(createElement(ItemIcon, { id })), parcel = draw('no_such_thing'); expect(new Set(catalogue.map((d) => draw(d.id))).size).toBe(catalogue.length);
    for (const d of catalogue) { const s = draw(d.id), v = variant(d, 1); expect(s).not.toBe(parcel); expect(s).toContain(d.colors[0]); expect(s).toContain(d.colors[1]); registerItem(v); expect(draw(v.id)).not.toBe(s); expect(draw(v.id)).toContain(v.colors[0]); }
  });
});

describe('a furnished room', () => {
  const put = (item: string, x: number, z = 0, turn: Placed['turn'] = 0, piece = `${item}${x}${z}`): Placed => ({ piece, item, x, z, turn });
  it('keeps things inside, apart from each other, and the middle free', () => {
    expect(placeError([], put('sofa', 0))).toBeNull(); expect(placeError([], put('straw_hat', 0))).toBe('not_furniture'); expect(placeError([], put('nothing', 0))).toBe('not_furniture');
    expect([put('sofa', 7), put('sofa', -1), put('plant', 0, 5), put('bed', 0, 4), put('bunting', 6)].map((p) => placeError([], p))).toEqual(Array(5).fill('outside_room')); expect(footprint(put('sofa', 7, 0, 1))).toEqual({ w: 1, d: 2 }); expect(placeError([], put('sofa', 7, 0, 1))).toBeNull();
    expect([put('plant', 1, 3), put('plant', 6, 4), put('bed', 3, 2)].map((p) => placeError([], p))).toEqual(Array(3).fill('keep_free')); expect([put('plant', 0, 3), put('plant', 7, 4), put('round_rug', 2, 3), put('star_rug', 5, 4)].map((p) => placeError([], p))).toEqual(Array(4).fill(null));
  });
  it('lets rugs lie under furniture and pictures hang above it, but not two things in one place', () => {
    const sofa = put('sofa', 3), rug = put('round_rug', 3, 0), sea = put('sea_picture', 3), all = [sofa, rug, sea]; expect(placeError([sofa], rug)).toBeNull(); expect(placeError([sofa, rug], sea)).toBeNull(); expect(placeError(all, put('plant', 4))).toBe('space_taken'); expect(placeError(all, put('plant', 5))).toBeNull();
    expect(placeError(all, put('star_rug', 5, 2))).toBe('space_taken'); expect(placeError(all, put('wall_clock', 4, 3))).toBe('space_taken'); expect(placeError(all, { ...sofa, x: 4 })).toBeNull();
  });
  it('is the home of every resident of the local demo', () => {
    expect(Object.keys(SIM_HOMES).sort()).toEqual(RESIDENTS.map((r) => r.id).sort()); expect(new Set(Object.values(SIM_HOMES).map((h) => h.style))).toEqual(new Set(HOME_STYLES));
    for (const { things } of Object.values(SIM_HOMES)) { expect(things.length).toBeGreaterThan(4); things.forEach((t, i) => expect(placeError(things.slice(0, i), t)).toBeNull()); }
  });
});

describe('what residents wear', () => {
  it('fits together: at most one thing in one place, nothing that has to be earned', () => {
    expect(Object.keys(OUTFITS).sort()).toEqual(RESIDENTS.map((r) => r.id).sort());
    for (const ids of Object.values(OUTFITS)) { const list = ids.map((x) => itemDef(x)!); expect(list.every((d) => d?.kind === 'wear' && !d.earned)).toBe(true); expect(new Set(list.map((d) => d.slot)).size).toBe(ids.length); }
  });
});

describe('things in 3D', () => {
  it('stand on the floor, inside their cells, in the colours of the item or of its variant', () => {
    const parcel = triangles(parts(furniture({ ...itemDef('plant')!, id: 'no_model' })));
    for (const d of things) {
      const root = furniture(d), list = parts(root), b = new Box3().setFromObject(root), other = furniture(variant(d, 2)); expect(triangles(list)).not.toBe(parcel); expect(triangles(list)).toBeLessThan(4500); expect(list.every((m) => sound(m.geometry))).toBe(true);
      expect(b.max.x, d.id).toBeLessThan(d.w! / 2 + 0.14); expect(-b.min.x, d.id).toBeLessThan(d.w! / 2 + 0.14); if (d.place !== 'wall') { expect(b.min.y, d.id).toBeGreaterThan(-0.02); expect(b.min.y, d.id).toBeLessThan(0.03); expect(Math.max(b.max.z, -b.min.z), d.id).toBeLessThan(d.d! / 2 + 0.14); }
      expect(triangles(parts(other)), d.id).toBe(triangles(list)); expect(paint(parts(other)), d.id).not.toBe(paint(list));
    }
  });
  it('can be worn by every body, in at most two draw calls each', () => {
    for (const shape of SHAPES) {
      const m = model(shape), bare = parts(m.root); expect(bare).toHaveLength(1); expect(triangles(bare)).toBeLessThan(6000);
      for (const d of clothes) {
        m.wear([d.id]); m.update(0.5, 1, { moving: true, emote: null }, false); const on = parts(m.root).filter((x) => !bare.includes(x)); expect(on.length, d.id).toBeGreaterThan(0); expect(on.filter((x) => x.material !== on[0]!.material || x.geometry !== on[0]!.geometry).length, d.id).toBeLessThan(2); expect(on.every((x) => sound(x.geometry)), d.id).toBe(true); expect(triangles(on), d.id).toBeLessThan(3600);
        const v = variant(d, 1); if (!itemDef(v.id)) registerItem(v); m.wear([v.id]); m.update(2, 3, { moving: false, emote: null }, false); expect(paint(parts(m.root).filter((x) => !bare.includes(x))), d.id).not.toBe(paint(on));
      }
      m.wear([]); m.update(2, 5, { moving: false, emote: null }, false); expect(parts(m.root)).toEqual(bare); m.dispose();
    }
  });
  it('are put on as soon as the design of an agent is known', () => {
    const m = model('round'), late = { ...variant(itemDef('cape')!, 9), id: 'late_cape' }; m.wear(['late_cape']); expect(parts(m.root)).toHaveLength(1); registerItem(late); m.wear(['late_cape']); expect(parts(m.root)).toHaveLength(2);
  });
  it('fill rooms and an island that a phone can draw', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} })); const { build } = await import('../src/client/scene/islands/home'), { build: central } = await import('../src/client/scene/islands/central');
    for (const [id, look] of Object.entries(SIM_HOMES)) { setRoomLook(id, look); const room = parts(build(islandDef(homeOf(id))!).root); expect(triangles(room), id).toBeLessThan(57_000); expect(room.length).toBeLessThan(12); }
    const town = central(islandDef('central')!); for (const [q, most, calls] of [['high', 84_000, 20], ['low', 48_000, 11], ['high', 84_000, 20]] as const) { town.quality!(q); const list = parts(town.root); expect(triangles(list)).toBeLessThan(most); expect(list.length).toBeLessThan(calls); }
  });
});
