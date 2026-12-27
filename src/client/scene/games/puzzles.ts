import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Emote } from '../../../shared/world/world';
import type { Display } from '../display';
import type { EngineText } from '../engine';
import { ball, Batch, box, cyl } from '../kit';
import type { Shot } from '../rig';
import { slim } from '../thin';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { answerOf, leaders, momentOf, SIGNS, toldOf, type Moment, type Solver } from './puzzles-moment';

const PI = Math.PI, SEATS = 6, LAMPS = 5, ORBS = 30;
/** Which of the six places are taken, from left to right as the audience sees them. The front ones come first. */
const PLACES: Record<number, readonly number[]> = { 1: [2], 2: [2, 0], 3: [2, 1, 0], 4: [3, 2, 0, 5], 5: [3, 2, 1, 0, 5], 6: [3, 2, 1, 0, 5, 4] };
/** A board beside every desk carries the five lamps of its player, one above the other, so that a look tells who is ahead. */
const BOARD = 0.1, LOW = 1.02, GAP = 0.47, BULB = 0.185;
/** The five pieces over the machine: how wide one is, how far apart they float, how high. */
const TILE = 1.34, APART = 1.3, HIGH = 5.8;
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(), COLOR = new THREE.Color();
const clamp = (k: number) => Math.max(0, Math.min(1, k)), ease = (t: number) => { const k = clamp(t); return k * k * (3 - 2 * k); }, pop = (k: number) => (k >= 1 ? 1 : ease(k) + Math.sin(clamp(k) * PI) * 0.45);
const shape = (b: Batch) => { const m = b.mesh(); (m.material as THREE.Material).dispose(); return m.geometry; };

function board(n = 22) {
  const mid = LOW + ((LAMPS - 1) * GAP) / 2, high = (LAMPS - 1) * GAP, b = new Batch().add(cyl(0.34, 0.4, 0.1, 16), '#ffffff', 0, 0.09, 0, { shade: 0.1 }).add(cyl(0.07, 0.09, LOW, 8), '#c98456', 0, LOW / 2, 0);
  for (const [w, d, color] of [[0.3, 0.12, '#c98456'], [0.255, 0.17, '#26324f']] as const) { b.add(box(w * 2, high, d), color, 0, mid, 0, { shade: 0 }); for (const y of [LOW, LOW + high]) b.add(cyl(w, w, d, n), color, 0, y, 0, { rx: PI / 2, shade: 0 }); }
  return shape(b.add(ball(1), '#ffd76a', 0, LOW + high + 0.4, 0, { s: 0.11 }));
}
/** One piece of a jigsaw in the colour of its puzzle, with its sign on both sides. */
function piece(q: number) {
  const s = new THREE.Shape(), h = TILE / 2, r = 0.17, n = 0.1; s.moveTo(-h, -h); s.lineTo(h, -h); s.lineTo(h, -n); s.absarc(h + r * 0.75, 0, r, -PI + 0.62, PI - 0.62, false); s.lineTo(h, n); s.lineTo(h, h); s.lineTo(-h, h); s.lineTo(-h, n); s.absarc(-h + r * 0.75, 0, r * 1.06, PI - 0.62, -PI + 0.62, true); s.lineTo(-h, -n); s.closePath();
  const b = new Batch().add(new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 1, curveSegments: 7 }).translate(0, 0, -0.08), SIGNS[q]!.color, 0, 0, 0, { shade: 0.1 });
  const ink = '#fffaf0', u = 0.047, X = (x: number) => (x - 12) * u, Y = (y: number) => (12 - y) * u, bar = (x0: number, y0: number, x1: number, y1: number) => { const l = Math.hypot(X(x1) - X(x0), Y(y1) - Y(y0)); return { g: box(l + 0.09, 0.09, 0.05), x: (X(x0) + X(x1)) / 2, y: (Y(y0) + Y(y1)) / 2, rz: Math.atan2(Y(y1) - Y(y0), X(x1) - X(x0)) }; }, ringed = (x: number, y: number, w: number, n = 20, rz = 0) => ({ g: new THREE.TorusGeometry(w * u, 0.045, 4, n), x: X(x), y: Y(y), rz });
  const signs = [
    [ringed(10.2, 10.2, 6), bar(14.6, 14.6, 19.8, 19.8)],
    [bar(9.5, 4, 7.5, 20), bar(16.5, 4, 14.5, 20), bar(4.5, 9, 20, 9), bar(4, 15, 19.5, 15)],
    [ringed(7.2, 7.2, 3, 14), ringed(16.7, 7.3, 4, 4, PI / 4), ringed(7.2, 17.2, 3.8, 3, PI / 2), ringed(16.7, 16.5, 3.4, 4)],
    [bar(5.5, 19.5, 10, 12), bar(10, 12, 15, 15.5), bar(15, 15.5, 19, 6.5), bar(15.5, 7.5, 19.2, 5.2), bar(19.2, 5.2, 20.5, 9.2)],
    [bar(5, 19.5, 5, 15), bar(12, 19.5, 12, 10), bar(19, 19.5, 19, 4.5)],
  ][q]!;
  for (const x of signs) for (const back of [false, true]) { const g = x.g.clone().rotateZ(x.rz).translate(x.x, x.y, 0.13); if (back) g.rotateY(PI); b.add(g, ink, 0, 0, 0, { shade: 0 }); g.dispose(); } signs.forEach((x) => x.g.dispose()); return shape(b);
}

/** What a player did last, as far as the audience could see it. */
interface Seen { used: number; solved: number; at: number; /** solved with it */ gain: number; /** the machine has swallowed it */ in: boolean }

/** Players around the thinking machine: their lamps, their hand-ins on the way to it, and five pieces that come together when the answers are told. */
class PuzzleView implements VenueView {
  root = new THREE.Group(); private hub: { x: number; z: number }; /** half the width that is seen, one step away from the camera */ private wide = 0.5; private boards: THREE.InstancedMesh; private glass: THREE.InstancedMesh; private light: THREE.InstancedMesh; private sheets: THREE.InstancedMesh; private orbs: THREE.InstancedMesh; private tiles: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  private lit = new Float32Array(SEATS * LAMPS); private seen = new Map<string, Seen>(); private cheered = new Set<string>(); private key = ''; private told = 0; private glowing = 0; private few = false; private spots: { x: number; z: number; h: number; px: number; pz: number }[];
  constructor(private kit: ViewKit) {
    this.hub = kit.venue.facing; const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), many = (g: THREE.BufferGeometry, m: THREE.Material, n: number, cast = true) => { const x = new THREE.InstancedMesh(g, m, n); x.castShadow = cast; x.receiveShadow = cast; x.frustumCulled = false; this.root.add(x); return x; };
    // The board stands beside its player, on the side away from the middle; whoever is behind the machine has it further out.
    this.spots = kit.venue.players.map((p) => { const dx = p.x - this.hub.x, side = dx > -0.1 ? 1 : -1; return { x: p.x, z: p.z, h: Math.atan2(-dx, this.hub.z - p.z), px: p.x + side * (Math.abs(dx) < 1 && p.z < this.hub.z ? 2.2 : 1.12), pz: p.z + 0.15 }; });
    const bulb = () => cyl(BULB, BULB, 0.24, 18).rotateX(PI / 2), /* from far away a face to the front and one to the back */ faces = () => mergeGeometries([0, PI].map((a) => new THREE.CircleGeometry(BULB * 1.05, 6).translate(0, 0, 0.12).rotateY(a)))!, simple = (g: THREE.BufferGeometry, make: () => THREE.BufferGeometry) => { g.userData.make = make; return g; };
    this.boards = many(simple(board(), () => board(8)), solid, SEATS); this.glass = many(simple(bulb(), faces), new THREE.MeshStandardMaterial({ color: '#5a6b8c', roughness: 0.4 }), SEATS * LAMPS, false); this.light = many(simple(bulb(), faces), new THREE.MeshBasicMaterial({ color: '#ffffff' }), SEATS * LAMPS, false);
    this.sheets = many(shape(new Batch().add(box(0.5, 0.03, 0.36), '#fffaf0', 0, 0, 0, { shade: 0 }).add(box(0.34, 0.04, 0.05), '#6f8fb0', 0, 0, -0.07, { shade: 0 }).add(box(0.34, 0.04, 0.05), '#6f8fb0', 0, 0, 0.05, { shade: 0 })), solid, SEATS); this.orbs = many(simple(ball(0), () => new THREE.OctahedronGeometry(1.1, 0)), new THREE.MeshBasicMaterial({ color: '#ffe08a' }), ORBS, false);
    this.tiles = SIGNS.map((_, q) => { const m = new THREE.Mesh(piece(q), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); m.castShadow = true; m.frustumCulled = false; this.root.add(m); return m; });
    this.tiles[0]!.onBeforeRender = (_r, _s, cam) => { const c = cam as THREE.PerspectiveCamera; this.wide = Math.tan((c.fov * PI) / 360) * c.aspect; };
    for (let i = 0; i < SEATS * LAMPS; i++) this.light.setColorAt(i, COLOR.set('#ffd257'));
  }
  private set(m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, s = 1, ry = 0, rx = 0) { m.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, 0)), S.setScalar(s))); m.instanceMatrix.needsUpdate = true; }

  update(d: Display | null, f: ViewFrame) {
    const live = d && d.match.phase !== 'lobby' && d.match.phase !== 'void', m = live ? momentOf(d) : null, id = live ? `${d.match.id}${d.replay}` : '', fresh = id !== this.key; if (fresh) { this.key = id; this.seen.clear(); this.lit.fill(0); this.told = m?.told ?? 0; }
    if (!!f.far !== this.few) slim(this.root, (this.few = !this.few), 0.35); for (const x of [this.boards, this.glass, this.light]) x.visible = !!m; this.sheets.visible = !!live; this.orbs.visible = !!m || this.glowing > 0.02;
    const list = live ? d.match.players : [], places = PLACES[Math.max(1, Math.min(SEATS, list.length))]!, now = fresh || f.still;
    for (let i = 0; i < SEATS; i++) { const s = this.spots[places[i] ?? -1]; if (m && s && i < list.length) this.set(this.boards, i, s.px, 0, s.pz, 1, BOARD); else this.set(this.boards, i, 0, -9, 0, 0); }
    let thoughts = 0; for (let i = 0; i < SEATS; i++) { const s = this.spots[places[i] ?? -1], p = m && s && list[i] ? m.players.find((x) => x.id === list[i]!.agentId) : undefined; thoughts += this.lamps(i, p, s, m, f, now); this.set(this.sheets, i, 0, -9, 0, 0); }
    this.machine(m, thoughts, f, now); if (!live) return;
    list.forEach((p, i) => { const s = this.spots[places[i % SEATS]!]!; this.player(d, f, m, p, i, s, fresh); });
    if (m && m.told > this.told && !fresh && !f.still) { const x = this.at(m.told - 1, m, f, false); this.kit.fx.sparks(x.x, x.y, x.z, SIGNS[m.told - 1]!.light, 26); } this.told = m?.told ?? 0;
  }
  /** While they solve, the lamps count solved puzzles from the bottom up. When the answers are told, every puzzle has its own lamp in its colour: the more points, the bigger. */
  private lamps(i: number, p: Solver | undefined, s: { px: number; pz: number } | undefined, m: Moment | null, f: ViewFrame, now: boolean) {
    let n = 0; const solving = m?.stage === 'solve';
    for (let k = 0; k < LAMPS; k++) {
      const at = i * LAMPS + k, mark = p?.marks[k], on = !!p && (solving ? k < p.solved : !!mark?.p), full = solving ? 1 : [0, 0.62, 0.84, 1.08][mark?.p ?? 0]!; if (on) n++; this.lit[at] = on ? (now ? 1 : Math.min(1, this.lit[at]! + f.dt * 2.2)) : Math.max(0, now ? 0 : this.lit[at]! - f.dt * 3);
      const y = LOW + k * GAP, big = this.lit[at]!; if (!p || !s) { this.set(this.glass, at, 0, -9, 0, 0); this.set(this.light, at, 0, -9, 0, 0); continue; }
      this.set(this.glass, at, s.px, y, s.pz, big > 0.4 ? 0.7 : 0.9, BOARD); this.set(this.light, at, s.px, y, s.pz, big > 0 ? pop(big) * full * 1.12 : 0, BOARD); this.light.setColorAt(at, COLOR.set(solving || !m ? '#ffc93c' : SIGNS[k]!.light));
    }
    this.light.instanceColor!.needsUpdate = true; return n;
  }
  /** Where piece `q` floats: apart from the others until its answer is out, then in its place in the row. The one that is on comes forward. */
  private at(q: number, m: Moment | null, f: ViewFrame, still: boolean) {
    const joined = m && q < m.told ? (q === m.told - 1 && m.stage === 'puzzle' ? ease((m.k - 0.8) / 0.16) : 1) : 0, on = m?.q === q ? Math.min(ease(m.k / 0.14), 1 - ease((m.k - 0.8) / 0.16)) : 0, bob = still ? 0 : Math.sin(f.time * 1.1 + q * 1.3) * 0.13 * (1 - joined), x = (q - 2) * TILE * (APART + (1 - APART) * joined);
    return { x: this.hub.x + x * (1 - on * 0.85), y: HIGH + bob + on * 0.25, z: this.hub.z + 0.3 + on * 2.3, on, joined };
  }
  private machine(m: Moment | null, thoughts: number, f: ViewFrame, now: boolean) {
    this.tiles.forEach((t, q) => {
      const { x, y, z, on, joined } = this.at(q, m, f, f.still), out = !!m && q < m.told, turn = out && m.q === q ? ease((m.k - 0.5) / 0.14) : out ? 1 : 0, party = m?.stage === 'end' && !f.still ? Math.max(0, Math.sin(m.k * 26 - q * 0.9)) * 0.22 * (1 - clamp(m.k)) : 0;
      t.position.set(x, y + party, z); t.rotation.set(0, (f.still ? 0 : Math.sin(f.time * 0.7 + q * 2) * 0.16 * (1 - joined) * (1 - on)) + (f.still ? 0 : turn * PI * 2), 0); t.scale.setScalar((joined ? 0.98 + 0.02 * joined : 0.92) * (1 + on * 0.55)); t.material.color.setScalar(out || on > 0.3 ? 1.35 : m ? 1.05 : 0.9);
    });
    // Small lights circle the machine, one for every solved puzzle. That is how much it has to think about.
    this.glowing = now ? thoughts : this.glowing + (thoughts - this.glowing) * Math.min(1, f.dt * 3);
    for (let i = 0; i < ORBS; i++) { const k = clamp(this.glowing - i), a = i * 2.4 + (f.still ? 0 : f.time * (0.5 + (i % 3) * 0.12)), y = 1.1 + ((i * 0.618) % 1) * 2.7, r = 2.05 + (i % 4) * 0.16; if (k <= 0.02) { this.set(this.orbs, i, 0, -9, 0, 0); continue; } this.set(this.orbs, i, this.hub.x + Math.cos(a) * r, y + (f.still ? 0 : Math.sin(f.time * 1.7 + i) * 0.1), this.hub.z + Math.sin(a) * r, 0.085 * k); }
  }
  private player(d: Display, f: ViewFrame, m: Moment | null, p: Display['match']['players'][number], i: number, s: { x: number; z: number; h: number }, fresh: boolean) {
    const { replay } = d, me = m?.players.find((x) => x.id === p.agentId), old = this.seen.get(p.agentId), t = f.time; let last = old;
    if (me && (!old || old.used !== me.used || old.solved !== me.solved)) { const handed = !!old && !fresh && me.used > old.used; last = { used: me.used, solved: me.solved, at: handed ? t : -99, gain: old ? me.solved - old.solved : 0, in: !handed }; this.seen.set(p.agentId, last); }
    const ago = last ? t - last.at : 99, out = !!m?.out && m.stage === 'puzzle', mark = m && m.q >= 0 ? m.players.find((x) => x.id === p.agentId)?.marks[m.q] : null, gone = p.status === 'withdrawn' || !!me?.left; if (gone && (!replay || m?.stage === 'end')) return;
    // A hand-in flies from the desk into the machine.
    if (m?.stage === 'solve' && ago < 1.1 && !f.still) { const k = ease(ago / 1), x = s.x + (this.hub.x - s.x) * (0.28 + 0.72 * k), z = s.z + (this.hub.z - s.z) * (0.28 + 0.72 * k); this.set(this.sheets, i, x, 1.05 + (3.3 - 1.05) * k + Math.sin(k * PI) * 1.5, z, 1 - ease((ago - 0.85) / 0.25), ago * 5, ago * 3); if (ago > 0.95 && !last!.in) { last!.in = true; this.kit.fx.sparks(this.hub.x, 3.7, this.hub.z + 0.4, last!.gain ? '#ffd257' : '#b9ccd8', last!.gain ? 18 : 6); } }
    const won = !!m && leaders(m).includes(p.agentId), good = out && !!mark?.p, news = m?.stage === 'solve' && ago < 4 && ago > 0.9 && !!last;
    if (won && !this.cheered.has(p.agentId) && !f.still && !fresh) this.kit.fx.burst(s.x, 2.2, s.z, 60); if (won) this.cheered.add(p.agentId); else this.cheered.delete(p.agentId);
    const emote: Emote | null = won ? 'dance' : m?.stage === 'end' ? 'bow' : out ? (good ? (mark!.p === 3 ? 'cheer' : 'wave') : mark?.a.length ? 'surprised' : null) : news ? (last!.gain ? 'cheer' : 'think') : !m || (m.stage === 'solve' && !p.submitted && !p.free) ? (p.submitted || p.free ? null : 'think') : null;
    const says = m?.stage === 'puzzle' && m.said && mark !== undefined ? this.verdict(m, p.agentId, f.tx) : news ? f.tx.t(me!.solved ? 'puzzles.says.solved' : 'puzzles.says.none', { n: me!.solved }) : undefined;
    // Whoever has something to celebrate turns round to the audience.
    f.place(p.agentId, { x: s.x, y: 0, z: s.z, heading: good || m?.stage === 'end' ? 0.2 - (s.x - this.hub.x) * 0.04 : s.h, scale: 1, stage: true, pose: { moving: false, emote }, ...(says ? { says } : {}) });
  }
  /** What stands above a head: the answer as long as it is short, then the points for it. */
  private verdict(m: Moment, id: string, tx: EngineText) {
    const end = m.game.players.find((p) => p.id === id)?.end, mark = end?.marks[m.q]; if (!mark) return undefined; const star = end.star?.q === m.q ? end.star.points : null, last = mark.a.length ? tx.t('{x}', { x: answerOf(m.game, m.q, mark.at ? mark.a[mark.at - 1]! : mark.a.at(-1)!) }) : '–', short = last.length <= (this.wide < 0.25 ? 7 : 16), said = short ? last : '…';
    if (!m.out) return said; const points = `${mark.p > 0 ? '+' : ''}${mark.p}${star === null ? '' : ` ★${star > 0 ? '+' : '−'}${Math.abs(star)}`}`; return short ? `${last}  ${points}` : points;
  }
  /** Everybody with their lamps and all five pieces, however narrow the screen is. A tall screen looks down a little more. */
  shot(d: Display): Partial<Shot> | null {
    const m = momentOf(d); if (!m || d.match.phase === 'void') return null; const tall = this.wide < 0.25, { x, z } = this.hub, near = (r: number) => Math.max(r, 5.5 / this.wide), y = tall ? 2.7 : 4;
    // With six players one sits right behind the machine. At the end the camera goes round it a little, because that one can be the winner.
    return m.stage === 'solve' ? { x, y, z: z - 0.5, theta: tall ? 0.08 : 0.2, phi: tall ? 1.1 : 1.2, r: near(25) } : m.stage === 'end' ? { x, y, z: z + 0.4, theta: d.match.players.length < SEATS ? -0.12 : 0.46, phi: tall ? 1.12 : 1.26, r: near(22) } : { x, y, z, theta: 0.06, phi: tall ? 1.1 : 1.24, r: near(23.5) };
  }
  card(d: Display, tx: EngineText) {
    const m = momentOf(d); if (!m) return null; const at = { x: this.hub.x, y: HIGH + 1.9, z: this.hub.z }, name = (id: string) => d.match.players.find((p) => p.agentId === id)?.name ?? '';
    if (m.stage === 'open') return { text: `${tx.t('puzzles.open')}\n${tx.t('puzzles.openText')}`, at };
    if (m.stage === 'end') { const won = leaders(m), n = m.players.find((p) => p.id === won[0])?.points ?? 0; return { text: `${tx.t('puzzles.result')}\n${won.length === 1 ? tx.t('puzzles.won', { name: name(won[0]!), n }) : won.length ? tx.t('puzzles.shared', { names: won.map(name).join(', '), n }) : tx.t('puzzles.nobody')}`, at }; }
    // While they think, the audience can think along: the questions pass by one after the other.
    const q = m.stage === 'puzzle' ? m.q : Math.floor(Math.max(0, d.now - d.match.phaseStartedAt) / 9000) % LAMPS, x = toldOf(m.game, q); return { text: `Q${q + 1} · ${tx.t('{x}', { x: x.title })}\n${m.out ? tx.t('puzzles.answer', { x: answerOf(m.game, q) }) : tx.t('{x}', { x: x.question })}`, at };
  }
}
export const view = (k: ViewKit): VenueView => new PuzzleView(k);
