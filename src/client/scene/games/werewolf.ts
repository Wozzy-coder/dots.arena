import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Role } from '../../../shared/games/werewolf';
import type { Emote } from '../../../shared/world/world';
import type { Display } from '../display';
import type { EngineText } from '../engine';
import { ball, Batch, box, circle, cone, cyl } from '../kit';
import type { Shot } from '../rig';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { pieceAt, pieces } from './debate-moment';
import { flight, LEAVES, momentOf, ROLES, tally, TURNS, whyOf, type Moment } from './werewolf-moment';

const PI = Math.PI, SEATS = 8, BEADS = 22, WOOD = '#8f6440', DARK = '#4a3628', IRON = '#5a3f2b', LIT = '#ffcf5e', OUT = '#6d655c';
/** Beside every seat, as the viewer sees it, a post with a lantern on it and a card that shows the role as soon as it is known. */
const SIDE = 1.02, LAMP = 1.94, CARD = 1.18, SIZE = 0.52, WIDE = 0.4, APART = 6;
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const ease = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const CELLS = ['secret', 'wolf', 'stargazer', 'lantern_keeper', 'villager', 'moon'] as const;

/** The faces of the cards, side by side: the back, the four roles, and the moon. */
function faces() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 110; const g = c.getContext('2d')!, w = 512 / CELLS.length, h = 110;
  CELLS.forEach((k, i) => {
    g.save(); g.translate(i * w, 0); if (k === 'moon') { const x = w / 2, y = h / 2, r = 34; g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = '#ecdcae'; for (const [a, b, q] of [[-10, -9, 8], [12, 4, 6], [-3, 15, 5]] as const) { g.beginPath(); g.arc(x + a, y + b, q, 0, 7); g.fill(); } g.restore(); return; }
    const role = k === 'secret' ? null : ROLES[k], card = (m: number, r: number, color: string) => { g.fillStyle = color; g.beginPath(); g.roundRect(m, m, w - 2 * m, h - 2 * m, r); g.fill(); }; card(3, 13, role ? role.color : '#7a5535'); card(8, 9, role ? '#fffaf0' : '#2c3566'); if (role) card(11, 7, role.pale);
    if (role) { const s = 60 / 24; g.translate(w / 2 - 30, h / 2 - 30); g.scale(s, s); g.fillStyle = role.color; g.fill(new Path2D(role.sign), 'evenodd'); } else { g.fillStyle = '#e8c46a'; g.font = '800 56px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', w / 2, h / 2 + 4); for (const [x, y] of [[19, 21], [w - 19, 21], [19, h - 21], [w - 19, h - 21]] as const) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); } }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Cards stand upright and turn towards the viewer. `look` = which face, how far it is turned over, how bright, over the night. */
const CARDS = {
  vert: `attribute vec4 at; attribute vec4 look; varying vec2 v; varying vec3 s;
    void main(){ v=vec2((position.x*.5+.5+look.x)/${CELLS.length}.,position.y*.5+.5); s=look.yzw; vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); vec4 p=vec4(at.xyz+r*position.x*at.w*${WIDE / SIZE}*max(.02,look.y)+vec3(0.,position.y*at.w,0.),1.); vec4 q=viewMatrix*modelMatrix*p; q.z+=.13; gl_Position=projectionMatrix*q; }`,
  frag: `uniform sampler2D map; varying vec2 v; varying vec3 s; void main(){ vec4 c=texture2D(map,v); if(c.a<.4) discard; gl_FragColor=vec4(c.rgb*s.y,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }`,
};
/** The night as a dark bubble without a hard edge, seen from outside as well as from inside. */
const NIGHT = {
  vert: 'varying vec3 n; varying vec3 e; varying float h; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); h=position.y; n=normalMatrix*normal; e=-p.xyz; gl_Position=projectionMatrix*p; }',
  frag: 'uniform float dark; varying vec3 n; varying vec3 e; varying float h; void main(){ float f=abs(dot(normalize(n),normalize(e))); gl_FragColor=vec4(.012,.022,.115,dark*smoothstep(.02,.62,f)*smoothstep(0.,.34,h)); }',
};
const post = () => { const b = new Batch().add(cyl(0.05, 0.075, LAMP - 0.2, 7), WOOD, 0, (LAMP - 0.2) / 2).add(cyl(0.2, 0.26, 0.09, 9), DARK, 0, 0.045).add(cyl(0.16, 0.1, 0.07, 8), DARK, 0, LAMP - 0.2).add(box(0.5, 0.05, 0.05), DARK, 0, CARD + SIZE + 0.03, 0), m = b.mesh(); (m.material as THREE.Material).dispose(); return m.geometry; };
const lamp = () => { const b = new Batch().add(cyl(0.15, 0.17, 0.27, 8), '#ffffff', 0, 0, 0, { shade: 0 }).add(cyl(0.19, 0.19, 0.045, 8), IRON, 0, -0.155).add(cone(0.22, 0.14, 8), IRON, 0, 0.2).add(ball(0), IRON, 0, 0.3, 0, { s: 0.045 }), m = b.mesh(); (m.material as THREE.Material).dispose(); return m.geometry; };
interface Seat { x: number; z: number; /** away from the fire */ ux: number; uz: number; px: number; pz: number }
interface Arc { from: THREE.Vector3; to: THREE.Vector3; k: number; color: string; high: number }

/** The circle around the tavern fire. Whoever is in the village has a burning lantern; a vote is that lantern, carried to somebody else. */
class WerewolfView implements VenueView {
  root = new THREE.Group(); private seats: Seat[]; private hub: { x: number; z: number }; private front: number; private far: number; private wide = 0.5; private eye = new THREE.Vector3(0, 6, 30);
  private posts: THREE.InstancedMesh; private lamps: THREE.InstancedMesh; private cards: THREE.Mesh; private at: THREE.InstancedBufferAttribute; private look: THREE.InstancedBufferAttribute; private beads: THREE.InstancedMesh; private sky: THREE.Mesh; private glow: THREE.Mesh; private dark = { value: 0 };
  private turned = new Float32Array(SEATS); private face = new Uint8Array(SEATS); private said = new Map<string, string[]>(); private key = ''; private done = new Set<string>();
  constructor(private kit: ViewKit) {
    const { venue: v } = kit, c = v.facing, /* what glows is drawn after the night (order 3), for which it has to count as transparent */ add = <T extends THREE.Mesh>(m: T, order = 0) => { m.frustumCulled = false; m.renderOrder = order; this.root.add(m); return m; }; this.hub = { x: c.x, z: c.z }; this.front = Math.atan2(v.entry.x - c.x, v.entry.z - c.z);
    this.seats = v.players.map((p) => { const l = Math.hypot(p.x - c.x, p.z - c.z) || 1, ux = (p.x - c.x) / l, uz = (p.z - c.z) / l, a = Math.atan2(ux, uz) - this.front, k = (Math.sin(a) >= 0 ? 1 : -1) * (Math.cos(a) > 0.8 ? SIDE : -SIDE); return { x: p.x, z: p.z, ux, uz, px: p.x + Math.cos(this.front) * k, pz: p.z - Math.sin(this.front) * k }; }); this.far = Math.max(...this.seats.map((s) => Math.hypot(s.x - c.x, s.z - c.z)));
    this.posts = add(new THREE.InstancedMesh(post(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), SEATS)); this.posts.castShadow = this.posts.receiveShadow = true;
    this.lamps = add(new THREE.InstancedMesh(lamp(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true }), SEATS), 5); for (let i = 0; i < SEATS; i++) this.lamps.setColorAt(i, C.set(LIT));
    const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]); quad.instanceCount = SEATS + 1; this.at = new THREE.InstancedBufferAttribute(new Float32Array((SEATS + 1) * 4), 4); this.look = new THREE.InstancedBufferAttribute(new Float32Array((SEATS + 1) * 4), 4); quad.setAttribute('at', this.at); quad.setAttribute('look', this.look);
    this.cards = add(new THREE.Mesh(quad, new THREE.ShaderMaterial({ vertexShader: CARDS.vert, fragmentShader: CARDS.frag, uniforms: { map: { value: faces() } }, transparent: true })), 5);
    // The camera of the last picture tells where the viewer is and how much of the circle fits into the picture.
    this.cards.onBeforeRender = (_r, _s, cam) => { const p = cam as THREE.PerspectiveCamera; this.eye.copy(p.position); this.wide = Math.tan((p.fov * PI) / 360) * p.aspect; };
    this.beads = add(new THREE.InstancedMesh(ball(0), new THREE.MeshBasicMaterial({ transparent: true }), SEATS * BEADS), 5); this.beads.count = 0; for (let i = 0; i < SEATS * BEADS; i++) this.beads.setColorAt(i, C.set('#fff'));
    this.sky = add(new THREE.Mesh(new THREE.SphereGeometry(1, 36, 14, 0, PI * 2, 0, PI / 2), new THREE.ShaderMaterial({ vertexShader: NIGHT.vert, fragmentShader: NIGHT.frag, uniforms: { dark: this.dark }, transparent: true, depthWrite: false, side: THREE.DoubleSide })), 3); this.sky.position.set(c.x, 0, c.z); this.sky.scale.set(12.5, 9, 12.5);
    // The light of the fire: a disc on the ground and three flames, so that it burns on in the dark.
    const light = [circle(6.4, 40).rotateX(-PI / 2), ...[[0, 0, 1.75, 3], [0.6, 0.3, 1.2, 2.1], [-0.55, 0.35, 1.25, 2.3]].map(([x, z, r, h]) => new THREE.LatheGeometry([[0.12, 0.1], [0.42, 0.24], [0.26, 0.66], [0, 1]].map(([p, q]) => new THREE.Vector2(p! * r!, q! * h!)), 9).translate(x!, 0.2, z!))].map((g, i) => { const p = g.attributes.position!, col = new Float32Array(p.count * 3), high = i ? 3.1 : 1; for (let n = 0; n < p.count; n++) { const k = i ? Math.max(0, 1 - p.getY(n) / high) : n ? 0 : 1; col.set(i ? [0.75 + k * 0.25, 0.22 + k * 0.4, 0.03 + k * 0.1] : [k, k * 0.62, k * 0.24], n * 3); } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g; });
    this.glow = add(new THREE.Mesh(mergeGeometries(light)!, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })), 4); this.glow.position.set(c.x, 0.075, c.z); light.forEach((g) => g.dispose());
  }
  /** With fewer players the places in front of the viewer stay free, so that every face can be seen. */
  private places(n: number) { const near = (s: Seat) => s.ux * Math.sin(this.front) + s.uz * Math.cos(this.front); const free = [...this.seats].sort((a, b) => near(b) - near(a) || a.x + a.z - b.x - b.z).slice(0, Math.max(0, this.seats.length - n)); return this.seats.filter((s) => !free.includes(s)); }
  /** Where the post of a seat stands. For whoever sits in the circle that is next to its owner as seen from there, on the side of the fire. */
  private beside(s: Seat, mine?: Seat) {
    if (!mine || mine === s) return { x: s.px, z: s.pz }; const dx = s.x - mine.x, dz = s.z - mine.z, l = Math.hypot(dx, dz), x = dz / l, z = -dx / l, k = (this.hub.x - s.x) * x + (this.hub.z - s.z) * z < 0 ? -SIDE : SIDE; return { x: s.x + x * k, z: s.z + z * k };
  }
  /** How far to the right of the fire, as the viewer sees it. */
  private across(s: Seat) { return (s.x - this.hub.x) * Math.cos(this.front) - (s.z - this.hub.z) * Math.sin(this.front); }
  private once(key: string, f: () => void) { if (!this.done.has(key)) { this.done.add(key); f(); } }

  update(d: Display | null, f: ViewFrame) {
    const m = d && d.match.phase !== 'lobby' && d.match.phase !== 'void' ? momentOf(d) : null, { still, time } = f, key = m ? `${d!.match.id}${d!.replay}` : '', fresh = key !== this.key; if (fresh) { this.key = key; this.done.clear(); this.said.clear(); }
    const night = m?.night ? 1 : 0; this.dark.value = still || fresh ? night * 0.6 : this.dark.value + (night * 0.6 - this.dark.value) * (1 - Math.exp(-f.dt * 3.2)); const dusk = this.dark.value / 0.6; this.sky.visible = this.glow.visible = dusk > 0.02; (this.glow.material as THREE.MeshBasicMaterial).color.setScalar(dusk * (/* from inside, no darkness lies in front of it */ f.eyes ? 0.45 : 1) * (still ? 0.55 : 0.55 + Math.sin(time * 9) * 0.03 + Math.sin(time * 5.3) * 0.04)); if (!still) this.glow.scale.y = 1 + Math.sin(time * 8.3) * 0.08 + Math.sin(time * 13.7) * 0.06;
    const moon = Math.max(0.001, ease(dusk)), side = this.front - 1.95; this.at.setXYZW(SEATS, this.hub.x + Math.sin(side) * 6.6, 2.2 + moon * 2.7, this.hub.z + Math.cos(side) * 6.6, dusk > 0.02 ? 1.5 * moon : 0); this.look.setXYZW(SEATS, 5, 1, 1, 0);
    const list = d?.match.players ?? [], places = m ? this.places(list.length) : this.seats, seat = new Map(list.map((p, i) => [p.agentId, places[i % places.length]!])), mine = f.eyes ? seat.get(f.eyes) : undefined, arcs: Arc[] = []; if (m) this.lines(m, seat, arcs); this.draw(arcs, still, time, !!mine);
    for (let i = 0; i < SEATS; i++) {
      const s = places[i], q = s && this.beside(s, mine), p = m ? list[i] : undefined, there = !!s && (!m || !!p), role = p && m ? m.roles.get(p.agentId) : undefined, want = role ? CELLS.indexOf(role) : 0, out = !!p && !!m?.gone.has(p.agentId), own = !!p && s === mine;
      M.compose(P.set(q?.x ?? 0, there && !own ? 0 : -9, q?.z ?? 0), Q.identity(), S.set(1, 1, 1)); this.posts.setMatrixAt(i, M);
      // A card is turned over: it gets narrow, changes its face and gets wide again.
      if (fresh || still) { this.face[i] = want; this.turned[i] = 1; } else if (this.face[i] !== want) { this.turned[i]! -= f.dt * 4.5; if (this.turned[i]! <= 0) { this.turned[i] = 0; this.face[i] = want; } } else this.turned[i] = Math.min(1, this.turned[i]! + f.dt * 4.5);
      this.at.setXYZW(i, q?.x ?? 0, CARD, q?.z ?? 0, there && m && !own ? SIZE : 0); this.look.setXYZW(i, this.face[i]!, this.turned[i]!, out ? 0.72 : 1 - dusk * 0.25, 0);
      const l = this.lantern(m, p?.agentId, i, q, seat, time, still); M.compose(P.set(l.x, there ? l.y : -9, l.z), Q.setFromAxisAngle(UP, l.turn), S.setScalar(own ? l.big * l.away : l.big)); this.lamps.setMatrixAt(i, M); this.lamps.setColorAt(i, C.set(out ? OUT : LIT).multiplyScalar(out ? 0.6 : m ? (still ? 1 : 0.96 + Math.sin(time * 7 + i * 2.1) * 0.05) : 0.9));
    }
    this.at.needsUpdate = this.look.needsUpdate = this.posts.instanceMatrix.needsUpdate = this.lamps.instanceMatrix.needsUpdate = this.lamps.instanceColor!.needsUpdate = true;
    if (m) this.people(d!, m, seat, f, fresh);
  }
  /** On its post, or on the way to the one its owner votes for, where it stays until the result is told. */
  private lantern(m: Moment | null, id: string | undefined, i: number, q: { x: number; z: number } | undefined, seat: Map<string, Seat>, time: number, still: boolean) {
    const home = { x: q?.x ?? 0, y: LAMP, z: q?.z ?? 0, turn: 0, big: 1, away: 0 }, poll = m?.scene?.kind === 'vote' ? m.scene : m?.scene?.kind === 'verdict' && m.k < LEAVES ? m.past.at(-1) : null; if (!id || poll?.kind !== 'vote') return home;
    const n = poll.votes.findIndex((v) => v.by === id), v = poll.votes[n], to = v?.target ? seat.get(v.target) : undefined; if (!to) return home;
    const k = m!.scene!.kind === 'vote' ? ease(still ? 1 : flight(n, poll.votes.length, m!.k)) : 1 - ease(m!.k / LEAVES), same = poll.votes.filter((x) => x.target === v!.target), j = same.indexOf(v!), a = this.front + (j - (same.length - 1) / 2) * 0.78 + (still ? 0 : Math.sin(time * 0.9 + i) * 0.03), x = to.x + Math.sin(a) * 0.95, z = to.z + Math.cos(a) * 0.95, y = 0.42 + (still ? 0 : Math.sin(time * 2.2 + i) * 0.03);
    return { x: home.x + (x - home.x) * k, y: home.y + (y - home.y) * k + Math.sin(k * PI) * 1.7, z: home.z + (z - home.z) * k, turn: k * PI * 2, big: 1 + k * 0.25, away: Math.min(1, k * 3) };
  }
  /** Who points at whom: suspicions while somebody speaks, votes, and the ways of the night once they may be known. */
  private lines(m: Moment, seat: Map<string, Seat>, out: Arc[]) {
    const s = m.scene, spot = (id: string, y: number) => { const p = seat.get(id)!; return new THREE.Vector3(p.x - p.ux * 0.25, y, p.z - p.uz * 0.25); }, line = (a: string, b: string, k: number, color: string, high: number, y = 1.15) => { if (a !== b && seat.has(a) && seat.has(b)) out.push({ from: spot(a, y), to: spot(b, y), k, color, high }); };
    if (s?.kind === 'talk') for (const l of s.lines) if (l.suspect) line(l.by, l.suspect, m.k / 0.35, '#ff6a4d', 1.3);
    if (s?.kind === 'vote') s.votes.forEach((v, i) => { if (v.target) line(v.by, v.target, flight(i, s.votes.length, m.k), '#ffc24d', 1.6, 0.9); });
    if (s?.kind === 'night' && m.open && s.picks) for (const p of s.picks) line(p.by, p.target, m.k / 0.6, p.role === 'villager' ? '#8fa27a' : ROLES[p.role].light, p.role === 'villager' ? 0.5 : p.role === 'wolf' ? 0.9 : 1.7, p.role === 'wolf' ? 0.5 : 1);
  }
  private draw(arcs: Arc[], still: boolean, time: number, eyes: boolean) {
    let n = 0; for (const a of arcs) { const L = a.from.distanceTo(a.to), dots = Math.min(BEADS, Math.max(8, Math.round(L * 2.4))); for (let i = 1; i < dots; i++) { const u = i / dots; if (u > (still ? 1 : a.k) || n >= SEATS * BEADS) break; P.lerpVectors(a.from, a.to, u).setY(a.from.y + Math.sin(u * PI) * a.high); if (eyes && P.distanceTo(this.eye) < 1.2) continue; const r = 0.05 + u * 0.05 + (still ? 0 : Math.max(0, Math.sin((u - time * 0.8) * 14)) * 0.022); M.compose(P, Q.identity(), S.setScalar(r)); this.beads.setMatrixAt(n, M); this.beads.setColorAt(n++, C.set(a.color)); } }
    this.beads.count = n; if (n) { this.beads.instanceMatrix.needsUpdate = true; this.beads.instanceColor!.needsUpdate = true; }
  }
  private people(d: Display, m: Moment, seat: Map<string, Seat>, f: ViewFrame, fresh: boolean) {
    const { match, replay } = d, { scene: s, k } = m, { still } = f, t = f.tx.t, waiting = !replay && match.phase === 'playing' && !s, votes = s?.kind === 'vote' ? tally(s, still ? 1 : k) : [], news = s && 'gone' in s ? s.gone : null, turned = news && k >= TURNS ? m.roles.get(news) : undefined, /* narrow screens have no card above the fire: one of the winners says it */ herald = match.players.filter((p) => !m.gone.has(p.agentId) && (m.roles.get(p.agentId) === 'wolf') === (m.winner === 'wolves')).sort((a, b) => Math.abs(this.across(seat.get(a.agentId)!)) - Math.abs(this.across(seat.get(b.agentId)!)))[0]?.agentId;
    match.players.forEach((p) => {
      const id = p.agentId, q = seat.get(id)!, out = m.gone.has(id), walk = id === news ? ease((k - LEAVES) / 0.55) : out ? 1 : 0, r = walk * (APART - this.far), inward = Math.atan2(-q.ux, -q.uz), line = s?.kind === 'talk' ? s.lines.find((x) => x.by === id) : undefined, won = m.winner && (m.roles.get(id) === 'wolf') === (m.winner === 'wolves'), moving = walk > 0 && walk < 1;
      let says = '', emote: Emote | null = null, look = inward; if (line) { says = this.piece(id, line.text, k); if (line.suspect && seat.has(line.suspect)) { const to = seat.get(line.suspect)!; look = Math.atan2(to.x - q.x, to.z - q.z); } }
      const got = votes.find((v) => v.target === id); if (got) says = t('werewolf.votes', { n: got.by.length });
      if (id === news) says = turned ? t('werewolf.was', { name: p.name, role: { key: `werewolf.role.${turned}` } }) : s!.kind === 'verdict' && k < LEAVES ? (s as { word: string }).word || '…' : s!.kind === 'dawn' ? t('werewolf.gone.chased', { n: s!.day }) : '';
      else if (turned && !out && k < 0.95) emote = turned === 'wolf' ? 'cheer' : 'surprised'; if (s?.kind === 'dawn' && m.open && s.held === id) says = t('werewolf.held', { name: p.name }); if (waiting && !out && !p.submitted && !p.free) emote = 'think'; if (m.winner && this.wide < 0.3 && id === herald) says = t(`werewolf.win.${m.winner}`);
      f.place(id, { x: q.x + q.ux * r, y: 0, z: q.z + q.uz * r, heading: moving ? inward + PI : look, scale: 1, glide: true, stage: true, ...(says ? { says } : {}), pose: { moving: moving && !still, emote: m.winner ? null : emote, mood: m.winner ? (won ? 'win' : 'sad') : null, seated: walk === 0 && !emote && !m.winner } });
    });
    if (fresh || still) return; const { fx } = this.kit; if (turned && news) this.once(`${m.i}`, () => { const q = seat.get(news)!; fx.sparks(q.px, CARD, q.pz, ROLES[turned as Role].light, 16); });
    if (m.winner && k > 0.1) this.once('end', () => { fx.burst(this.hub.x, 2.4, this.hub.z, 80); });
  }
  private piece(id: string, text: string, k: number) { const key = `${id}\n${text}`; let p = this.said.get(key); if (!p) this.said.set(key, (p = pieces(text, this.wide < 0.3 ? 64 : 90))); return pieceAt(p, k); }
  /** The whole circle, from the side where nobody sits when there is room; closer while two of them speak. */
  shot(d: Display): Partial<Shot> | null {
    const m = momentOf(d); if (!m || d.match.phase === 'lobby' || d.match.phase === 'void') return null; const talk = m.scene?.kind === 'talk' && m.scene.lines.length > 0;
    return { ...this.hub, y: this.wide < 0.3 ? 1 : 1.5, theta: this.front, phi: m.night ? 1.1 : talk ? 1.13 : 1.06, r: Math.max(talk ? 19.5 : 21.5, 6.5 / this.wide) };
  }
  card(d: Display, tx: EngineText) {
    const m = momentOf(d); if (!m) return null; const t = tx.t, s = m.scene, name = (id: string) => d.match.players.find((p) => p.agentId === id)?.name ?? '', { key, n = 0, of = 0 } = d.match.stage ?? { key: 'end' }, was = (id: string) => (m.roles.has(id) ? t('werewolf.was', { name: name(id), role: { key: `werewolf.role.${m.roles.get(id)}` } }) : '…');
    const [head, text] = !s ? [t('werewolf.hidden', { n: m.hidden, of: m.game.wolves }), t(`stage.werewolf.${key}`, { n, of })] : s.kind === 'night' ? [t('werewolf.night', { n: s.day }), t(m.open ? 'werewolf.picks' : 'werewolf.picking')] : s.kind === 'dawn' ? [t('werewolf.day', { n: s.day }), s.gone ? `${t('werewolf.dawn.gone', { name: name(s.gone) })}\n${was(s.gone)}` : t(s.day === 1 ? 'werewolf.dawn.first' : 'werewolf.dawn.nobody')]
      : s.kind === 'talk' ? [t('werewolf.day', { n: s.day }), t(s.lines.length ? `werewolf.talk.${s.round}` : 'werewolf.quiet')] : s.kind === 'vote' ? [t('werewolf.vote'), tally(s, m.k).map((v) => t('werewolf.for', { name: v.target ? name(v.target) : t('werewolf.nobody'), n: v.by.length })).join(' · ') || '…'] : s.kind === 'verdict' ? [t('werewolf.vote'), s.gone ? `${t('werewolf.out', { name: name(s.gone) })}\n${was(s.gone)}` : t('werewolf.stay')]
      : s.kind === 'left' ? [t('werewolf.left', { name: name(s.gone) }), was(s.gone)] : [t(`werewolf.win.${s.winner}`), t(whyOf(m))];
    return { text: `${head}\n${text}`, at: { x: this.hub.x, y: 5.4, z: this.hub.z } };
  }
  dispose() { ((this.cards.material as THREE.ShaderMaterial).uniforms.map!.value as THREE.Texture).dispose(); }
}
export const view = (k: ViewKit): VenueView => new WerewolfView(k);
