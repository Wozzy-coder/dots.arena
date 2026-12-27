import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Emote } from '../../../shared/world/world';
import type { Display } from '../display';
import type { EngineText } from '../engine';
import { ball, Batch, box, cyl } from '../kit';
import type { Shot } from '../rig';
import { slim } from '../thin';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { leanOf, momentOf, pieceAt, pieces, SIDES, type Moment } from './debate-moment';

const PI = Math.PI, FLOOR = 0.96, WOOD = '#8f6440', DARK = '#5d4231', GOLD = '#e8b04a', PALE = '#efe3cb', STONE = '#cdbfa9';
/** The desks: a piece of a wide ring, its front towards +z. */
const BOW = 2.4, WIDE = 1.26, HIGH = 0.88, CLOTH = 0.74;
/** The scale: the height of its pivot over the stage, half its beam, and how deep the pans hang. */
const PIVOT = 3.3, ARM = 2.05, HANG = 1.45;
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(1, 0, 0);
const ease = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const lathe = (points: [number, number][], from = 0, arc = PI * 2, n = 24) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), n, from, arc);
const curved = (r0: number, r1: number, y0: number, y1: number) => lathe([[r0, y0], [r1, y0], [r1, y1], [r0, y1], [r0, y0]], -WIDE / 2, WIDE, 18).translate(0, 0, -BOW);
/** Bakes a Batch into one coloured shape. */
const shape = (b: Batch) => { const m = b.mesh(); (m.material as THREE.Material).dispose(); return m.geometry; };

function desk() {
  const b = new Batch().add(curved(BOW - 0.12, BOW, 0, HIGH), WOOD).add(curved(BOW - 0.52, BOW + 0.08, HIGH, HIGH + 0.08), '#b17f50', 0, 0, 0, { shade: 0 }).add(curved(BOW - 0.16, BOW + 0.07, 0, 0.09), DARK);
  for (const k of [-1, 1]) { const a = (k * WIDE) / 2, x = Math.sin(a) * (BOW - 0.02), z = Math.cos(a) * (BOW - 0.02) - BOW; b.add(cyl(0.09, 0.11, HIGH + 0.2, 8), DARK, x, (HIGH + 0.2) / 2, z).add(ball(1), GOLD, x, HIGH + 0.3, z, { s: 0.13 }); }
  // the step the speaker stands on, and the page in front of them
  return shape(b.add(cyl(0.92, 1, 0.26, 20), STONE, 0, 0.13, -1.12, { shade: 0.1 }).add(box(0.62, 0.03, 0.4), PALE, 0, HIGH + 0.11, -0.2, { rx: 0.12, shade: 0 }));
}
function stand() {
  const b = new Batch().add(cyl(0.86, 0.96, 0.16, 8), STONE, 0, 0.08).add(cyl(0.58, 0.68, 0.16, 8), PALE, 0, 0.24).add(cyl(0.1, 0.19, PIVOT - 0.3, 10), DARK, 0, PIVOT / 2 + 0.14).add(cyl(0.05, 0.1, 0.5, 8), GOLD, 0, PIVOT + 0.42).add(ball(1), GOLD, 0, PIVOT + 0.78, 0, { s: 0.17 });
  for (const [y, r] of [[0.42, 0.26], [1.3, 0.19], [PIVOT - 0.42, 0.17]] as const) b.add(cyl(r, r, 0.1, 12), GOLD, 0, y);
  return shape(b);
}
function beam() {
  const arm = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-ARM, 0], [-1.2, 0.2], [-0.4, 0.09], [0.4, 0.09], [1.2, 0.2], [ARM, 0]].map(([z, y]) => new THREE.Vector3(0, y, z))), 32, 0.075, 7);
  const b = new Batch().add(arm, GOLD, 0, 0, 0, { shade: 0.2 }).add(cyl(0.3, 0.3, 0.3, 18), GOLD, 0, 0.05, 0, { rz: PI / 2 }).add(cyl(0.2, 0.2, 0.34, 18), DARK, 0, 0.05, 0, { rz: PI / 2, shade: 0 }).add(box(0.05, 0.62, 0.07), DARK, -0.17, -0.38, 0);
  for (const k of [-1, 1]) b.add(ball(1), GOLD, 0, 0, k * ARM, { s: 0.13 }); return shape(b);
}
/** One pan with its chains, hanging from the point it is hooked to. */
function pan() {
  const b = new Batch().add(lathe([[0, -HANG - 0.22], [0.34, -HANG - 0.2], [0.62, -HANG - 0.08], [0.74, -HANG], [0.7, -HANG + 0.02], [0.58, -HANG - 0.04], [0.3, -HANG - 0.13], [0, -HANG - 0.14]]), '#ffffff', 0, 0, 0, { shade: 0.1 }).add(ball(1), '#fff3d2', 0, -0.05, 0, { s: 0.09 });
  for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2 + PI / 2, g = new THREE.CylinderGeometry(0.018, 0.018, Math.hypot(0.7, HANG), 4).translate(0, -Math.hypot(0.7, HANG) / 2, 0).rotateZ(Math.atan2(0.7, HANG)).rotateY(a); b.add(g, '#fff3d2', 0, 0, 0, { shade: 0 }); }
  return shape(b);
}
/** A rolled speech with a ribbon. */
const scroll = () => shape(new Batch().add(cyl(0.12, 0.12, 0.66, 10), '#fffaf0', 0, 0, 0, { rx: PI / 2, shade: 0.12 }).add(cyl(0.135, 0.135, 0.12, 10), '#c0453a', 0, 0, 0, { rx: PI / 2, shade: 0 }));
const LIE: readonly (readonly [number, number])[] = [[-0.14, 0], [0.14, 0], [0, 0.21]];

/** Cloth in front of the two desks: the sign of the side, and what it stands for. */
class Cloths {
  readonly map: THREE.CanvasTexture; private c = document.createElement('canvas'); private key = '-';
  constructor() { this.c.width = 512; this.c.height = 256; this.map = new THREE.CanvasTexture(this.c); this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 8; }
  write(words: readonly [string, string]) {
    const key = words.join('\n'); if (key === this.key) return; this.key = key; const g = this.c.getContext('2d')!; g.textAlign = 'center'; g.textBaseline = 'middle';
    SIDES.forEach((s, i) => {
      const y = i * 128, text = words[i]!, sign = text ? 74 : 96, x = text ? 24 : (512 - sign) / 2; g.fillStyle = s.color; g.fillRect(0, y, 512, 128); g.strokeStyle = '#ffd98c'; g.lineWidth = 5; g.strokeRect(9, y + 9, 494, 110);
      g.save(); g.translate(x, y + 64 - sign / 2); g.scale(sign / 24, sign / 24); g.fillStyle = s.light; g.fill(new Path2D(s.sign)); g.restore(); if (!text) return;
      // Short names on one line, longer ones on two of about the same length.
      const font = (px: number) => { g.font = `800 ${px}px "M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", system-ui, sans-serif`; }, room = 382, wide = (t: string) => g.measureText(t).width; font(50); let lines = [text];
      if (wide(text) > room) { const at = [...text.matchAll(/\s/g)].map((m) => m.index).sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2))[0]; if (at !== undefined) lines = [text.slice(0, at), text.slice(at + 1)]; }
      font(Math.min(50, Math.floor((50 * room) / Math.max(...lines.map(wide))))); g.fillStyle = '#fffaf0'; lines.forEach((t, n) => g.fillText(t, 299, y + 67 + (n - (lines.length - 1) / 2) * 50));
    });
    this.map.needsUpdate = true;
  }
}

/** Two desks on the round stage and a big scale between them. Speeches are put on the scale one by one; it stays level until the verdict is announced. */
class DebateView implements VenueView {
  root = new THREE.Group(); private cloths = new Cloths(); private beam: THREE.Mesh; private pans: THREE.InstancedMesh; private rolls: THREE.InstancedMesh; private glow: THREE.Mesh; private flight = new Float32Array(6); private key = ''; private few = false; private settled = true; private said = { text: '', list: [] as string[] };
  /** Where the speakers stand, and which way their desks look. */
  private spots: { x: number; y: number; z: number; h: number }[]; private hub: THREE.Vector3;
  constructor(private kit: ViewKit) {
    const { center: c } = kit.venue, solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), add = <T extends THREE.Mesh>(m: T, cast = true) => { m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; this.root.add(m); return m; };
    this.hub = new THREE.Vector3(c.x + 2, FLOOR + PIVOT, c.z);
    const at = [-1, 1].map((k) => { const h = -PI / 2 - k * 0.2, x = c.x - 2.75, z = c.z + k * 3.05; return { m: new THREE.Matrix4().makeRotationY(h).setPosition(x, FLOOR, z), x, z, h }; });
    this.spots = at.map(({ x, z, h }) => ({ x: x - Math.sin(h) * 1.12, y: FLOOR + 0.26, z: z - Math.cos(h) * 1.12, h }));
    const table = desk(), cloth = new THREE.CylinderGeometry(BOW + 0.02, BOW + 0.02, CLOTH, 18, 1, true, -WIDE * 0.46, WIDE * 0.92).translate(0, HIGH - CLOTH / 2 - 0.02, -BOW), uv = cloth.attributes.uv!;
    const still = mergeGeometries([...at.map((d) => table.clone().applyMatrix4(d.m)), stand().translate(this.hub.x, FLOOR, this.hub.z)])!; add(new THREE.Mesh(still, solid));
    add(new THREE.Mesh(mergeGeometries(at.map((d, i) => { const g = cloth.clone().applyMatrix4(d.m), v = g.attributes.uv!; for (let n = 0; n < v.count; n++) v.setY(n, uv.getY(n) / 2 + (i ? 0 : 0.5)); return g; }))!, new THREE.MeshStandardMaterial({ map: this.cloths.map, roughness: 0.95 })), false);
    this.beam = add(new THREE.Mesh(beam(), solid)); this.beam.position.copy(this.hub);
    this.pans = add(new THREE.InstancedMesh(pan(), solid, 2)); this.rolls = add(new THREE.InstancedMesh(scroll(), solid, 6)); const tint = new THREE.Color(); SIDES.forEach((s, i) => { this.pans.setColorAt(i, tint.set(i ? '#e9813c' : '#46b3a9')); for (let n = 0; n < 3; n++) this.rolls.setColorAt(i * 3 + n, tint.set(s.pale)); });
    // Light on whoever speaks: strong at the feet, fading upwards.
    const light = new THREE.CylinderGeometry(1.35, 1.02, 3.2, 28, 5, true).translate(0, 1.6, 0), spot = light.attributes.position!, col = new Float32Array(spot.count * 3); for (let i = 0; i < spot.count; i++) col.fill((1 - spot.getY(i) / 3.2) ** 2.2, i * 3, i * 3 + 3); light.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.glow = add(new THREE.Mesh(light, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })), false); this.glow.receiveShadow = false; this.glow.visible = false;
    [table, cloth].forEach((g) => g.dispose()); this.weigh(0, null, 0, true);
  }
  /** Turns the beam, hangs the pans on it and puts every finished speech on its side. */
  private weigh(lean: number, m: Moment | null, dt: number, now: boolean) {
    this.beam.rotation.x = -lean; const hook = (i: number) => { const z = i ? ARM : -ARM; return P.set(this.hub.x, this.hub.y + z * Math.sin(lean), this.hub.z + z * Math.cos(lean)); };
    for (let i = 0; i < 2; i++) this.pans.setMatrixAt(i, M.makeTranslation(hook(i)));
    for (let i = 0; i < 6; i++) {
      const by = Math.floor(i / 3), part = i % 3, done = !!m?.heard.some((b) => b.by === by && b.part === part && b.text !== null && b !== m.speech); this.flight[i] = done ? (now ? 1 : Math.min(1, this.flight[i]! + dt * 1.1)) : 0;
      const k = ease(this.flight[i]!), [x, y] = LIE[part]!, to = hook(by).add(S.set(x, y - HANG + 0.02, 0)), from = this.spots[by]!, big = this.flight[i] ? 1 : 0;
      M.compose(to.set(from.x + (to.x - from.x) * k, from.y + 1.5 + (to.y - from.y - 1.5) * k + Math.sin(k * PI) * 1.3, from.z + (to.z - from.z) * k), Q.setFromAxisAngle(X, (1 - k) * PI * 2), S.setScalar(big)); this.rolls.setMatrixAt(i, M);
    }
    this.pans.instanceMatrix.needsUpdate = this.rolls.instanceMatrix.needsUpdate = true;
  }
  update(d: Display | null, f: ViewFrame) {
    const m = d && d.match.phase !== 'lobby' && d.match.phase !== 'void' ? momentOf(d) : null, id = m ? `${d!.match.id}${d!.replay}` : '', fresh = id !== this.key; this.key = id; if (!!f.far !== this.few) slim(this.root, (this.few = !this.few), 0.4);
    this.cloths.write(m ? [f.tx.t('{x}', { x: m.game.sides[0]!.label }), f.tx.t('{x}', { x: m.game.sides[1]!.label })] : ['', '']); this.weigh(m ? leanOf(m, f.still) : 0, m, f.dt, fresh || f.still);
    const by = m?.speech?.by; this.glow.visible = by !== undefined && m!.game.sides[by]!.id !== f.eyes; if (by !== undefined) { const s = this.spots[by]!, c = (this.glow.material as THREE.MeshBasicMaterial).color; this.glow.position.set(s.x, s.y, s.z); c.set(SIDES[by].light).multiplyScalar(f.still ? 0.22 : 0.22 + Math.sin(f.time * 4) * 0.04); }
    if (!m) { this.settled = true; return; } const { match, replay } = d!, winners = m.settled ? match.result?.winners ?? [] : [], over = m.heard.length === m.game.beats.filter((b) => b.k === 'speech').length && !m.speech;
    m.game.sides.forEach((side, i) => {
      const s = this.spots[i]!, p = match.players.find((x) => x.agentId === side.id), speaks = by === i, other = i ? -1 : 1, won = winners.includes(side.id); if (won && !this.settled && !fresh && !f.still) this.kit.fx.burst(s.x, s.y + 1.6, s.z, 46);
      // Whoever left is gone, but what was said before that is still heard.
      if (p?.status === 'withdrawn' && !m.speech && (over || !replay)) return;
      const emote: Emote | null = m.settled ? (won ? 'dance' : 'bow') : m.speech || replay || match.phase !== 'playing' || !p || p.submitted || p.free ? null : 'think', beat = speaks && !f.still ? Math.abs(Math.sin(f.time * 6.5)) * 0.07 : 0;
      f.place(side.id, { x: s.x, y: s.y + beat, z: s.z, heading: speaks ? s.h + (f.still ? 0 : Math.sin(f.time * 1.3) * 0.22) : s.h + (by === undefined ? 0 : other * 0.75), scale: 1.18, stage: true, glide: true, desk: true, pose: { moving: false, emote }, ...(speaks ? { says: m.speech!.text === null ? '…' : this.piece(m.speech!.text, m.k) } : {}) });
    });
    this.settled = m.settled;
  }
  private piece(text: string, k: number) { if (this.said.text !== text) this.said = { text, list: pieces(text) }; return pieceAt(this.said.list, k); }
  /** From the seats of the audience: both desks at first, then whoever speaks, then the scale. */
  /** The picture leans towards whoever speaks. On an upright screen only a little, so that the other side stays in it. */
  shot(d: Display, wide = 1.6): Partial<Shot> | null {
    const m = momentOf(d), { center: c } = this.kit.venue; if (!m || d.match.phase === 'void') return null; const front = { x: c.x - 1, theta: -1.5, phi: 1.3 };
    const [lean, r] = wide < 1 ? [0.3, 23.5] : [1.9, 21]; if (m.speech) return { ...front, y: 3, z: c.z + (m.speech.by ? lean : -lean), r }; if (m.verdict !== null || m.heard.length === 6) return { ...front, y: 3.1, z: c.z, r: 22.5 }; return { ...front, y: 3.2, z: c.z, r: 23 };
  }
  card(d: Display, tx: EngineText) {
    const m = momentOf(d); if (!m) return null; const { match } = d, at = { x: this.hub.x, y: this.hub.y + 2.5, z: this.hub.z }, name = (id: string) => match.players.find((p) => p.agentId === id)?.name ?? '', won = match.result?.winners ?? [];
    if (m.settled) return { text: `${tx.t('debate.verdict')}\n${won.length !== 1 ? tx.t(m.scores ? 'debate.drawn' : 'debate.unjudged') : m.scores ? tx.t('debate.won', { name: name(won[0]!) }) : `${name(won[0]!)}: ${tx.t('debate.note.unjudged')}`}`, at };
    // The surprise scene is read while both write their closing, and stays in sight while they speak.
    return { text: m.scene && !m.speech && m.heard.length === 4 ? `${tx.t('debate.scene')}\n${tx.t('{x}', { x: m.scene })}` : `${tx.t('debate.topic')}\n${tx.t('{x}', { x: m.game.topic })}`, at };
  }
  dispose() { this.cloths.map.dispose(); }
}
export const view = (k: ViewKit): VenueView => new DebateView(k);
