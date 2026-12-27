import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { swapView } from '../src/client/scene/games/maze';
import { Hands, type Grip } from '../src/client/scene/hands';
import { defaultShots, Rig } from '../src/client/scene/rig';
import type { ViewKit } from '../src/client/scene/view';
import { islandDef, venueOf } from '../src/shared/world/islands';

const W = 1200, H = 800;
function rig() { const r = new Rig(), def = islandDef('central')!; r.shots = defaultShots(def); r.reach = def.walkR; r.still = true; r.camera.aspect = r.aspect = W / H; r.camera.updateProjectionMatrix(); r.update(0.02, null); return r; }
/** Where a point of the ground is on the screen, in pixels from the middle. */
function seen(r: Rig, x: number, z: number) { r.update(0.02, null); r.camera.updateMatrixWorld(); const v = new THREE.Vector3(x, r.cur.y, z).project(r.camera); return { x: (v.x * W) / 2, y: (-v.y * H) / 2 }; }

describe('the camera that a visitor moves by hand', () => {
  it('pulls the ground along with the finger, from every side', () => {
    for (const theta of [0, 1, 2.5, -2]) { const r = rig(); r.orbit(theta, 0); r.update(0.02, null); const { x, z } = r.cur; r.slide(40, 0, H, true); expect(seen(r, x, z).x).toBeCloseTo(40, 0); r.slide(0, 30, H, true); const p = seen(r, x, z); expect(p.y).toBeGreaterThan(26); expect(p.y).toBeLessThan(36); }
  });
  it('stays on the island and above the ground', () => {
    const r = rig(), eye = () => { r.update(0.02, null); return r.camera.position.y; };
    for (let i = 0; i < 200; i++) { r.slide(i % 3 ? 300 : -80, i % 2 ? 260 : -90, H, i % 2 > 0); r.orbit(0.4, i % 5 ? 0.3 : -0.8); r.zoom(i % 4 ? 0.7 : 2.4); expect(eye()).toBeGreaterThanOrEqual(0.45); expect(Math.hypot(r.cur.x, r.cur.z)).toBeLessThanOrEqual(r.reach + 0.001); expect(r.cur.y).toBeGreaterThanOrEqual(0); }
  });
  it('lets go of a place at the first move, and every choice brings it back', () => {
    const r = rig(); r.set('plaza'); r.update(0.02, null); const at = { ...r.cur }; r.slide(200, 0, H, false); expect(r.mode).toBe('free'); r.update(0.02, null); expect(Math.hypot(r.cur.x - at.x, r.cur.z - at.z)).toBeGreaterThan(1);
    const there = { ...r.cur }; r.set('free'); r.update(0.02, { x: 5, r: 3 }); expect(r.cur).toEqual(there); r.set('plaza'); r.update(0.02, null); expect(r.cur.x).toBeCloseTo(at.x); expect(r.cur.z).toBeCloseTo(at.z); expect(r.cur.theta).toBeCloseTo(at.theta);
  });
  it('zooms with the point under the fingers standing still', () => {
    const r = rig(); r.slide(1, 0, H, true); r.update(0.02, null); const m = (2 * r.cur.r * Math.tan((r.camera.fov * Math.PI) / 360)) / H, x = r.cur.x + Math.cos(r.cur.theta) * 200 * m, z = r.cur.z - Math.sin(r.cur.theta) * 200 * m; const before = seen(r, x, z); expect(before.x).toBeCloseTo(200, 0); r.zoomAt(0.8, before.x, before.y, H); expect(Math.abs(seen(r, x, z).x - before.x)).toBeLessThan(3);
  });
});

describe('fingers, mouse and keyboard', () => {
  class Pad extends EventTarget { clientWidth = W; clientHeight = H; getBoundingClientRect() { return { left: 0, top: 0 }; } setPointerCapture() {} }
  function hold(flat = false, loose = false) {
    const pad = new Pad(), did: string[] = [], n = (v: number) => Math.round(v), to: Grip = { loose: () => loose, turn: (x, y) => did.push(`turn ${n(x)} ${n(y)}`), slide: (x, y, held) => did.push(`slide ${n(x)} ${n(y)}${held ? ' held' : ''}`), zoom: (k, at) => did.push(`zoom ${k < 1 ? 'in' : 'out'}${at ? ` ${n(at.x)} ${n(at.y)}` : ''}`), pick: (at, twice) => did.push(`pick ${at.x} ${at.y}${twice ? ' twice' : ''}`) };
    new Hands(pad as unknown as HTMLElement, pad as unknown as HTMLElement, to, flat);
    const send = (type: string, x = 0, y = 0, more: object = {}) => { const e = Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId: 1, isPrimary: true, button: 0, ...more }); pad.dispatchEvent(e); return e; }; return { did, send };
  }
  it('one finger turns, a tap chooses, two quick taps are told apart', () => {
    const { did, send } = hold(); send('pointerdown', 10, 10); send('pointermove', 30, 10); send('pointerup', 30, 10); expect(did).toEqual(['turn 20 0']); did.length = 0;
    for (let i = 0; i < 2; i++) { send('pointerdown', 50, 50); send('pointerup', 50, 50); } expect(did).toEqual(['pick 50 50', 'pick 50 50 twice']);
  });
  it('the right button and Shift move, and no menu opens on the scene', () => {
    vi.stubGlobal('addEventListener', vi.fn()); vi.stubGlobal('removeEventListener', vi.fn());
    for (const more of [{ button: 2 }, { shiftKey: true }]) { const { did, send } = hold(); send('pointerdown', 0, 0, more); send('pointermove', 5, 0); send('pointermove', 25, 0); send('pointerup', 25, 0, more); expect(did).toEqual(['slide 20 0 held']); expect(send('contextmenu').defaultPrevented).toBe(true); } vi.unstubAllGlobals();
  });
  it('two fingers only zoom until both travel, and the last finger does not turn the view', () => {
    const second = { pointerId: 2, isPrimary: false }, { did, send } = hold(); send('pointerdown', 100, 100); send('pointerdown', 200, 100, second); send('pointermove', 95, 100); send('pointermove', 205, 100, second); send('pointermove', 90, 100); expect(did).toEqual(['zoom in', 'zoom in']); did.length = 0;
    for (const x of [30, 60]) { send('pointermove', 90 + x, 100); send('pointermove', 205 + x, 100, second); } expect(did.filter((x) => x.startsWith('slide')).length).toBeGreaterThan(1); expect(did.some((x) => /zoom (in|out) \d+/.test(x))).toBe(true); did.length = 0;
    send('pointerup', 265, 100, second); send('pointermove', 300, 180); send('pointerup', 300, 180); expect(did).toEqual([]);
  });
  it('arrow keys turn, with Shift they move; the flat map always moves; the browser keeps its own keys', () => {
    const { did, send } = hold(), key = (k: string, more = {}) => send('keydown', 0, 0, { key: k, ...more }); key('ArrowLeft'); key('ArrowLeft', { shiftKey: true }); key('+'); expect(did).toEqual(['turn 20 0', 'slide 96 0', 'zoom in']); expect(key('+', { ctrlKey: true }).defaultPrevented).toBe(false); expect(key('Tab').defaultPrevented).toBe(false); expect(did.length).toBe(3);
    const map = hold(true); map.send('keydown', 0, 0, { key: 'ArrowUp' }); map.send('pointerdown', 0, 0); map.send('pointermove', 30, 0); expect(map.did).toEqual(['slide 0 96', 'slide 30 0 held']);
  });
  it('two boards lie side by side on a wide screen and one above the other on an upright one, larger than before and all in the picture', () => {
    const venue = venueOf('garden')!, view = swapView({ venue, tint: { wall: ['#fff', '#fff'], trim: '#fff' } } as unknown as ViewKit), boards = venue.ground?.kind === 'boards' ? venue.ground.boards : [];
    const seen = (wide: number) => { const c = new THREE.PerspectiveCamera(34, wide); (view.root.children[0] as THREE.InstancedMesh).onBeforeRender(null!, null!, c, null!, null!, null!); const rig = new Rig(), s = view.shot() as { theta: number; r: number }; rig.fixed = s; rig.update(1, null); rig.camera.aspect = wide; rig.camera.updateProjectionMatrix(); rig.camera.updateMatrixWorld();
      return { ...s, at: boards.map((b) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => new THREE.Vector3(b.x + i! * b.size * b.cell, 0, b.z + j! * b.size * b.cell).project(rig.camera))) }; };
    const pc = seen(1.6), phone = seen(0.63); for (const s of [pc, phone]) for (const p of s.at.flat()) expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(1); const lowest = (p: THREE.Vector3[]) => Math.min(...p.map((q) => q.y)), highest = (p: THREE.Vector3[]) => Math.max(...p.map((q) => q.y));
    expect(pc.theta).toBe(0); expect(phone.theta).toBeCloseTo(Math.PI / 2); expect(phone.r).toBeLessThan(55); expect(lowest(phone.at[0]!)).toBeGreaterThan(highest(phone.at[1]!)); expect(Math.max(...pc.at[0]!.map((p) => p.x))).toBeLessThan(Math.min(...pc.at[1]!.map((p) => p.x)));
  });
});
