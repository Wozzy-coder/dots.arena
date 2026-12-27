import * as THREE from 'three';
import type { QuestShow } from '../../../shared/games/quest';
import { eventText, flow, missingOf, momentOf, recapOf, type Moment } from '../../../shared/games/quest-show';
import { MAIN } from '../../../shared/games/quest';
import type { QuestRole } from '../../../shared/types';
import { beatOf, type Display } from '../display';
import type { EngineText } from '../engine';
import { ball, Batch, box, cone, cyl } from '../kit';
import { full, slim } from '../thin';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { RUN_COLORS } from './maze';
import { build, sign, Spot, type Built } from './quest-models';

const UP = new THREE.Vector3(0, 1, 0), WHITE = new THREE.Color('#fff'), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color(), TASKS = 7, ORBS = 30, TABLE = 0.9, /** how far apart the corners are from far away */ FAR = 0.25;
/** Work flies with a short tail: how far behind, and how big. */
const TAIL = [[0, 1], [0.05, 0.7], [0.1, 0.45]] as const;
/** One colour for each kind of work, in the picture and in the panel. A sign or a word always says the same. */
export const KIND_COLOR = { scouting: '#2f77bd', building: '#c8641c', knowledge: '#8250b4', talking: '#23805a' } as const;
const COIN: Record<QuestRole, { color: string; make: (s: Spot) => void }> = {
  scout: { color: KIND_COLOR.scouting, make: (s) => { s.add(cone(0.05, 0.19, 4), '#ff6a55', 0, 0.09, 0, { rz: -0.5, s: [1, 1, 0.4], shade: 0 }).add(cone(0.05, 0.19, 4), '#fffdf7', -0.09, -0.07, 0, { rz: -0.5 + Math.PI, s: [1, 1, 0.4], shade: 0 }); } },
  builder: { color: KIND_COLOR.building, make: (s) => { const h = s.at(0, 0, 0, { rz: -0.6 }); h.add(box(0.045, 0.3, 0.03), '#ffe3b8', 0, -0.03, 0, { shade: 0 }).add(box(0.19, 0.085, 0.045), '#fffdf7', 0, 0.12, 0, { shade: 0 }); } },
  scholar: { color: KIND_COLOR.knowledge, make: (s) => { for (const e of [-1, 1]) { s.add(box(0.15, 0.2, 0.03), '#fffdf7', e * 0.075, 0, 0, { ry: e * 0.35, shade: 0 }); for (let i = 0; i < 3; i++) s.add(box(0.09, 0.014, 0.01), '#8b83a5', e * 0.082, 0.05 - i * 0.05, 0.03, { ry: e * 0.35, shade: 0 }); } } },
  envoy: { color: KIND_COLOR.talking, make: (s) => { s.add(ball(2), '#fffdf7', 0, 0.02, 0, { s: [0.15, 0.115, 0.03], shade: 0 }).add(cone(0.045, 0.1, 3), '#fffdf7', -0.07, -0.1, 0, { rx: Math.PI, rz: 0.4, s: [1, 1, 0.4], shade: 0 }); for (const x of [-0.065, 0, 0.065]) s.add(ball(1), KIND_COLOR.talking, x, 0.02, 0.03, { s: [0.02, 0.02, 0.01], shade: 0 }); } },
};
const coin = (r: QuestRole) => { const s = new Spot(), c = COIN[r]; s.add(cyl(0.25, 0.25, 0.035, 22), '#fffaf0', 0, 0, -0.03, { rx: Math.PI / 2, shade: 0 }).add(cyl(0.215, 0.215, 0.04, 22), c.color, 0, 0, -0.026, { rx: Math.PI / 2, shade: 0 }); c.make(s); return s.bake(); };
const ROLES = Object.keys(COIN) as QuestRole[];

/** What an event does to the light on the table, and what is in the air while it is announced. */
const MOOD: Record<string, { light?: string; air?: { color: string; from: number; v: number; up: number; g: number; size: number; life: number; stays?: boolean } }> = {
  'dull.scouting': { light: '#dfe6ee', air: { color: '#f4f8fb', from: 0.5, v: 0.5, up: 0.15, g: 0, size: 0.13, life: 1.6, stays: true } }, 'dull.building': { light: '#b4bfd2', air: { color: '#7fb3e8', from: 2.1, v: 0.05, up: -1, g: 5, size: 0.035, life: 0.7, stays: true } }, 'dull.knowledge': { light: '#8c90b4' }, 'dull.talking': { air: { color: '#ffc857', from: 1.6, v: 1.2, up: 0.8, g: 2.4, size: 0.06, life: 1.2 } },
  'bright.scouting': { light: '#fff3d2' }, 'bright.building': { light: '#ffeccc', air: { color: '#ffd27a', from: 0.3, v: 0.4, up: 1.4, g: 0.6, size: 0.045, life: 1.1 } }, 'bright.knowledge': { light: '#fff3d2', air: { color: '#ffd27a', from: 0.3, v: 0.4, up: 1.4, g: 0.6, size: 0.045, life: 1.1 } }, 'bright.talking': { light: '#ffeccc', air: { color: '#ff9db0', from: 0.3, v: 0.5, up: 1.4, g: 0.5, size: 0.055, life: 1.2 } },
  'tired.0': { light: '#a9acd0' }, 'tired.1': { light: '#ffd9b0' }, 'trouble.1': { air: { color: '#dfe9cf', from: 0.6, v: 3.2, up: 0.5, g: 0.8, size: 0.06, life: 1 } }, 'song.1': { air: { color: '#fffdf7', from: 0.7, v: 0.2, up: 1.1, g: 0, size: 0.08, life: 1.3 } },
};

/** Numbers of the tasks: a small round sign that always faces the viewer, with a ring that fills up. */
const BADGE = {
  vert: `attribute vec4 at; attribute vec4 look; varying vec2 v; varying vec4 vl; varying float n;
    void main(){ v=position.xy; vl=look; n=float(gl_InstanceID); vec4 p=modelViewMatrix*vec4(at.xyz,1.); p.xy+=position.xy*at.w; p.z+=.12; gl_Position=projectionMatrix*p; }`,
  frag: `uniform sampler2D font; varying vec2 v; varying vec4 vl; varying float n; // look: how full, open, done, flash
    void main(){ float r=length(v), e=fwidth(r)*1.2; if(r>1.) discard; vec2 c=vec2((floor(n+.5)+clamp(v.x*.5+.5,0.,1.))/8.,clamp(v.y*.5+.5,0.,1.)); vec4 f=texture2D(font,c);
      float a=atan(v.x,v.y)/6.28318; if(a<0.) a+=1.; vec3 ink=vec3(.024,.027,.078), paper=vec3(1.,.955,.87), track=vec3(.55,.47,.35), fill=vec3(.9,.16,.06), good=vec3(.02,.25,.13);
      vec3 disc=mix(paper,good,vl.z), ring=mix(track,fill,step(a,vl.x)); ring=mix(ring,good,vl.z); vec3 col=mix(ring,disc,smoothstep(.71+e,.71-e,r)); col=mix(col,vec3(1.,.97,.9),smoothstep(.94-e,.94+e,r));
      col=mix(col,mix(ink,vec3(1.),vl.z),f.r); col=mix(col,vec3(.95,.5,.02),f.g*(1.-vl.z)); col=mix(col,vec3(1.,.72,.2),f.g*vl.z); col=mix(mix(vec3(.62,.6,.6),col,.5+.5*vl.y),vec3(1.,.8,.3),vl.w*.6);
      gl_FragColor=vec4(col,(1.-smoothstep(1.-2.*e,1.,r))*mix(.8,1.,vl.y));
      #include <colorspace_fragment>
    }`,
};
/** What is still to come stands there as a pale outline of itself. */
const GHOST = {
  vert: 'attribute vec3 data; uniform float level[7]; uniform float open[7]; varying float cut; varying float al; varying float lit; void main(){ int i=int(data.x+.5); cut=data.y-max(0.,level[i]); al=data.y>1.2||level[i]>1.?0.:open[i]; lit=.62+.38*max(0.,dot(normalize(normalMatrix*normal),normalize(vec3(.2,.8,.6)))); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  frag: 'varying float cut; varying float al; varying float lit; void main(){ if(cut<=0.||al<=0.) discard; gl_FragColor=vec4(vec3(.72,.86,1.)*lit,al);\n#include <colorspace_fragment>\n }',
};
function digits() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const g = c.getContext('2d')!, tex = new THREE.CanvasTexture(c); tex.generateMipmaps = true; tex.anisotropy = 4;
  const draw = () => { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 64); g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 0; i < TASKS; i++) { const wish = i >= MAIN, x = i * 64 + 32; g.fillStyle = '#f00'; g.font = `800 ${wish ? 31 : 43}px "M PLUS Rounded 1c", sans-serif`; g.fillText(String(i + 1), x, wish ? 40 : 34); if (wish) { g.fillStyle = '#0f0'; g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 4.4 : 9.5; g.lineTo(x + Math.cos(a) * r, 18 + Math.sin(a) * r); } g.fill(); } } tex.needsUpdate = true; };
  draw(); void document.fonts?.load('800 40px "M PLUS Rounded 1c"', '1234567').then(draw, () => undefined); return tex;
}

/** The expedition as a model on the map table: a piece of land on which seven things are built, by the effort that flies over from the players around it. */
class QuestView implements VenueView {
  root = new THREE.Group(); private table = new THREE.Group(); private mid: { x: number; z: number }; private front: number; /** how far a camera on a narrow screen goes round, so that the four seats stand in the corners of the picture */ private slant: number; private size: number; private ring: number;
  private level = { value: new Array<number>(TASKS).fill(-1) }; private open = { value: new Array<number>(TASKS).fill(0) }; private alive = { value: new THREE.Matrix4() };
  private land: THREE.Mesh; private parts: THREE.Mesh; private ghost: THREE.Mesh; private badges: THREE.Mesh; private orbs: THREE.InstancedMesh; private coins: THREE.InstancedMesh[]; private sign: THREE.Mesh; private at: THREE.InstancedBufferAttribute; private look: THREE.InstancedBufferAttribute;
  private model: Built | null = null; private built = new Map<string, Built>(); private signs = new Map<string, THREE.BufferGeometry>(); private shown = ''; private few = false; private said = ''; private madeAt = -1; private pop = new Float32Array(TASKS); private grown = 0; private eye = new THREE.Vector3(0, 6, 40); private wide = 1.6; private done = new Set<string>(); private match = ''; private due = 0;
  constructor(private kit: ViewKit) {
    const { venue: v, tint } = kit, n = v.players.length || 1, mean = (k: 'x' | 'z') => v.players.reduce((s, p) => s + p[k], 0) / n; this.mid = v.players.length ? { x: mean('x'), z: mean('z') } : v.center; this.front = Math.atan2(v.entry.x - this.mid.x, v.entry.z - this.mid.z);
    const [first] = v.players, quarter = Math.PI / 2, turned = first ? Math.atan2(first.x - this.mid.x, first.z - this.mid.z) - this.front : quarter / 2; this.slant = turned - Math.floor(turned / quarter) * quarter - quarter / 2;
    // As big as the table allows: an arm's length stays free in front of everybody.
    this.ring = Math.min(...v.players.map((p) => Math.hypot(p.x - this.mid.x, p.z - this.mid.z)), 9); this.size = Math.max(0.9, Math.min(1.45, (this.ring - 1.3) / 1.2)); this.table.position.set(this.mid.x, TABLE + 0.05 * this.size, this.mid.z); this.table.rotation.y = this.front; this.table.scale.setScalar(this.size);
    const std = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...o }), add = <T extends THREE.Mesh>(m: T, to: THREE.Object3D = this.table) => { m.frustumCulled = false; to.add(m); return m; }, none = new THREE.BufferGeometry();
    const grow = (m: THREE.Material, solid: boolean) => { m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { level: this.level, alive: this.alive }); s.vertexShader = `attribute vec3 data; uniform float level[7]; uniform mat4 alive; varying float cut; varying float lev;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n lev=level[int(data.x+.5)]; cut=data.y-lev; if(data.z>.5) transformed=(alive*vec4(transformed,1.)).xyz;'); if (solid) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if(data.z>.5) objectNormal=mat3(alive)*objectNormal;'); s.fragmentShader = `varying float cut; varying float lev;\n${s.fragmentShader}`.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if(cut>0.) discard;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=vec3(1.,.62,.16)*smoothstep(-.09,0.,cut)*step(lev,.999);'); }; return m; };
    const rim = new Batch().add(cyl(1.25, 1.16, 0.07, 40), tint.trim, 0, -0.075, 0, { shade: 0.1 }).mesh({ cast: false }); rim.matrixAutoUpdate = true; this.table.add(rim);
    this.land = add(new THREE.Mesh(none, std())); this.land.receiveShadow = this.land.castShadow = true; this.parts = add(new THREE.Mesh(none, grow(std({ side: THREE.DoubleSide }), true))); this.parts.castShadow = this.parts.receiveShadow = true; this.parts.customDepthMaterial = grow(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), false);
    this.ghost = add(new THREE.Mesh(none, new THREE.ShaderMaterial({ vertexShader: GHOST.vert, fragmentShader: GHOST.frag, uniforms: { level: this.level, open: this.open }, transparent: true }))); this.ghost.renderOrder = 1;
    const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]); quad.instanceCount = TASKS; this.at = new THREE.InstancedBufferAttribute(new Float32Array(TASKS * 4), 4); this.look = new THREE.InstancedBufferAttribute(new Float32Array(TASKS * 4), 4); quad.setAttribute('at', this.at); quad.setAttribute('look', this.look);
    this.badges = add(new THREE.Mesh(quad, new THREE.ShaderMaterial({ vertexShader: BADGE.vert, fragmentShader: BADGE.frag, uniforms: { font: { value: digits() } }, transparent: true, depthWrite: false }))); this.badges.renderOrder = 2;
    // The camera of the last picture tells where the viewer is and how wide the free part of the screen is.
    this.badges.onBeforeRender = (_r, _s, cam) => { const c = cam as THREE.PerspectiveCamera; this.eye.copy(c.position); this.wide = c.aspect * Math.max(1, Math.tan((c.fov * Math.PI) / 360) / Math.tan((17 * Math.PI) / 180)); };
    this.orbs = add(new THREE.InstancedMesh(ball(1), new THREE.MeshBasicMaterial(), ORBS), this.root); this.orbs.count = 0; for (let i = 0; i < ORBS; i++) this.orbs.setColorAt(i, COL.set('#fff'));
    this.coins = ROLES.map((r) => { const m = add(new THREE.InstancedMesh(coin(r), std(), 4), this.root); m.count = 0; return m; }); this.sign = add(new THREE.Mesh(none, std({ side: THREE.DoubleSide })), this.root); this.sign.visible = false; this.root.add(this.table);
  }
  /** Everybody has a good view: two sit opposite each other, and with three the place in front of the camera stays free. */
  private seats(n: number) {
    const all = this.kit.venue.players, side = (i: number) => { const p = all[i % all.length]!; return Math.cos(Math.atan2(p.x - this.mid.x, p.z - this.mid.z) - this.front); }, half = Math.floor(all.length / 2), order = all.map((_, i) => i), first = side(order.reduce((a, b) => (side(b) > side(a) ? b : a)));
    const use = n >= all.length ? order : n === 2 ? [0, 1].map((i) => [i, i + half]).sort((a, b) => Math.max(...a.map(side)) - Math.max(...b.map(side)))[0]! : order.filter((i) => side(i) < first).slice(0, n); return use.map((i) => all[i]!);
  }
  /** What was built once is kept for the next time; only what is on the table takes room on the graphics card. */
  private show(id: string) {
    if (id === this.shown) return; this.shown = id; this.madeAt = -1; full(this.land.geometry).dispose(); full(this.parts.geometry).dispose(); let b = this.built.get(id); if (!b) this.built.set(id, (b = build(id))); this.model = b; this.land.geometry = b.land; this.parts.geometry = this.ghost.geometry = b.parts; if (this.few) slim(this.table, true, FAR);
  }
  private symbol(key: string) { if (key === this.said) return; this.said = key; this.sign.visible = !!key; if (!key) return; this.sign.geometry.dispose(); let g = this.signs.get(key); if (!g) this.signs.set(key, (g = sign(key))); this.sign.geometry = g; this.grown = 0; }
  private world(v: THREE.Vector3, up = 0) { return P.set(v.x, v.y + up, v.z).multiplyScalar(this.size).applyAxisAngle(UP, this.front).add(this.table.position); }
  private once(key: string, f: () => void) { if (!this.done.has(key)) { this.done.add(key); f(); } }

  update(d: Display | null, f: ViewFrame) {
    const m = d?.match, g = (m?.phase !== 'lobby' && m?.phase !== 'void' ? m?.game : undefined) as QuestShow | undefined, at = d && g ? beatOf(d) : null, x = g ? momentOf(g, at) : null, { time, still } = f; if (d && m && this.match !== `${m.id}${d.replay}`) { this.match = `${m.id}${d.replay}`; this.done.clear(); this.pop.fill(0); this.madeAt = -1; }
    this.show(g?.id ?? (this.shown || (this.kit.venue.island === 'discovery' ? 'kites' : 'beacon'))); const b = this.model!, ease = still ? 1 : 1 - Math.exp(-f.dt * 7);
    for (let i = 0; i < TASKS; i++) {
      const [have, need] = x?.state[i] ?? [0, 1], full = !!g && have >= need - 1e-6, ready = !!g && g.tasks[i]!.after.every((a) => { const l = x!.state[a - 1]!; return l[0] >= l[1] - 1e-6; }), share = g ? Math.min(1, have / need) : 0; if (full && this.level.value[i]! < 1.5 && !still) this.pop[i] = 1; this.pop[i] = Math.max(0, this.pop[i]! - f.dt * 1.6);
      this.level.value[i] = full ? 2 : share > 0.001 ? 0.06 + share * 0.9 : -1; this.open.value[i]! += ((g ? (ready ? 0.42 : 0.2) : 0.26) - this.open.value[i]!) * ease; const t = b.tag[i]!, p = this.pop[i]!; this.at.setXYZW(i, t.x, t.y + 0.05, t.z, g ? (ready || full ? 0.155 : 0.11) * (1 + p * 0.7) : 0); this.look.setXYZW(i, share, ready || full ? 1 : 0, full ? 1 : 0, p);
    }
    if (!!f.far !== this.few) slim(this.table, (this.few = !this.few), FAR); this.parts.visible = this.level.value.some((x) => x > 0);
    this.at.needsUpdate = this.look.needsUpdate = true; const goal = !!g && this.level.value[MAIN - 1] === 2; if (goal && this.madeAt < 0) this.madeAt = time; if (!goal) this.madeAt = -1; b.move(goal && !still ? time - this.madeAt : 0, this.alive.value);
    const key = x?.end ? (x.end.ok ? `end.${x.end.stars.map(Number).join('')}` : 'fail') : x?.event ? `${x.event.event.e}.${x.event.event.look}` : '', mood = MOOD[key] ?? {}, news = !!x && (x.beat?.k === 'event' || !!x.end) && x.k < 1; this.symbol(key); this.light(x?.end && !x.end.ok ? '#a9b1c8' : mood.light ?? '#ffffff', ease);
    if (key) { const big = news ? 2.2 : 1.3, back = news ? 0 : 0.95; this.grown += (big - this.grown) * (still ? 1 : 1 - Math.exp(-f.dt * 5)); const s = this.sign, up = news ? 2.1 : 2.2; s.position.set(this.mid.x - Math.sin(this.front) * back, up + this.size * 0.15 + (still ? 0 : Math.sin(time * 1.6) * 0.05), this.mid.z - Math.cos(this.front) * back); s.rotation.y = Math.atan2(this.eye.x - s.position.x, this.eye.z - s.position.z); s.scale.setScalar(Math.max(0.01, this.grown)); }
    if (!still && mood.air && (news || mood.air.stays)) { this.due += f.dt * (news ? 46 : 9); const { from, ...o } = mood.air; while (this.due > 1) { this.due--; const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 1.1 * this.size; this.kit.fx.emit(this.mid.x + Math.cos(a) * r, TABLE + from, this.mid.z + Math.sin(a) * r, o); } }
    this.effort(x, m ? this.seats(m.players.length) : [], time, still); this.people(d, g, x, f);
    if (x?.beat && at && !still) this.moments(x, at.i);
  }
  /** One text at a time: whoever has their turn, else the card. While everybody thinks, the card and what was said take turns. */
  private speaks(d: Display, x: Moment) {
    if (x.turn >= 0) return x.speaker; if (d.replay || d.match.phase !== 'playing' || x.k < 1) return -1; const told = (x.heard?.says ?? []).filter((s) => s.text), since = x.beat ? d.now - x.beat.t - x.beat.ms : 0, slot = Math.floor(since / 4500) % (told.length + 1); return slot ? told[slot - 1]!.who : -1;
  }
  private light(to: string, ease: number) { for (const o of [this.land, this.parts]) (o.material as THREE.MeshStandardMaterial).color.lerp(COL.set(to), ease * 0.5); }
  /** What happens once: a task is finished, work is lost, the expedition ends. */
  private moments(x: Moment, i: number) {
    const { fx } = this.kit, b = this.model!, beat = x.beat!; if (beat.k === 'work' && x.settled) this.once(`w${i}`, () => { for (const v of beat.moves) { const p = this.world(b.tag[v.task - 1]!); if (v.done) { fx.sparks(p.x, p.y, p.z, '#ffc857', 18); fx.sparks(p.x, p.y, p.z, '#fffdf7', 8); } if (v.lost) for (let k = 0; k < Math.min(16, 5 + v.lost * 2); k++) fx.emit(p.x, p.y - 0.15, p.z, { color: '#8d8a99', v: 1, up: 1.1, life: 1.2, size: 0.07, g: 0.5 }); } });
    if (beat.k === 'end' && beat.ok) this.once('end', () => { fx.burst(this.mid.x, 2.2, this.mid.z, 90); });
  }
  /** Every bit of work flies from the one who does it to its task. Work that counts double comes in pairs. */
  private effort(x: Moment | null, seats: { x: number; z: number }[], time: number, still: boolean) {
    let n = 0; const beat = x?.beat; if (x && beat?.k === 'work' && x.turn >= 0 && seats[x.speaker]) {
      const s = seats[x.speaker]!, bits = beat.says[x.turn]!.put.flatMap(([task, points, work]) => Array.from({ length: points * (work > points ? 2 : 1) }, (_, k) => ({ task, pair: work > points ? (k % 2) * 2 - 1 : 0, no: Math.floor(k / (work > points ? 2 : 1)) }))), first = beat.says[x.turn]!.put.map(([, points]) => points), offset = (task: number) => { let a = 0; for (const [i, p] of beat.says[x.turn]!.put.entries()) { if (p[0] === task) return a; a += first[i]!; } return a; }, all = Math.max(1, first.reduce((a, c) => a + c, 0));
      for (const c of bits) for (const [late, big] of still ? [[0, 1] as const] : TAIL) {
        const k = still ? 0.85 : (x.turnK - 0.1 - (0.5 * (offset(c.task) + c.no)) / all) / 0.38 - late; if (k <= 0 || k >= 1 || n >= ORBS) continue; const to = this.world(this.model!.foot[c.task - 1]!, 0.12), tx = to.x, ty = to.y, tz = to.z, q = k * k * (3 - 2 * k), nx = s.z - tz, nz = tx - s.x, l = Math.hypot(nx, nz) || 1, off = (c.pair * 0.16 * (1 - q * 0.5)) / l, r = 0.125 * big;
        M.compose(P.set(s.x + (tx - s.x) * q + nx * off, 1.25 + (ty - 1.25) * q + Math.sin(q * Math.PI) * 0.8, s.z + (tz - s.z) * q + nz * off), Q.setFromAxisAngle(UP, time * 5), S.set(r, r, r)); this.orbs.setMatrixAt(n, M); this.orbs.setColorAt(n, COL.set(RUN_COLORS[x.speaker % RUN_COLORS.length]!).lerp(WHITE, (1 - big) * 0.45)); n++;
      }
    }
    this.orbs.count = n; if (n) { this.orbs.instanceMatrix.needsUpdate = true; this.orbs.instanceColor!.needsUpdate = true; }
  }
  private people(d: Display | null, g: QuestShow | undefined, x: Moment | null, { time, still, place }: ViewFrame) {
    const m = d?.match, used = [0, 0, 0, 0]; if (m && m.phase !== 'lobby' && m.phase !== 'void') {
      const seats = this.seats(m.players.length), last = x?.heard, waiting = !d!.replay && m.phase === 'playing' && !!x && x.k >= 1, who = x ? this.speaks(d!, x) : -1, now = last?.says.find((s) => s.who === who);
      m.players.forEach((p, i) => {
        const s = seats[i % seats.length]!, dx = this.mid.x - s.x, dz = this.mid.z - s.z, l = Math.hypot(dx, dz) || 1, speaks = x?.speaker === i, gone = p.status === 'withdrawn' && (!d!.replay || (!!last && !last.says.some((v) => v.who === i) && !last.idle.includes(i))); if (gone) return; const step = speaks ? 0.22 : 0;
        const emote = x?.end ? null : speaks ? (x!.turnK < 0.45 ? (x!.beat?.k === 'roles' ? 'wave' : 'cheer') : null) : waiting && !p.submitted && !p.free ? 'think' : null;
        place(p.agentId, { x: s.x + (dx / l) * step, y: 0, z: s.z + (dz / l) * step, heading: Math.atan2(dx, dz), scale: 1, stage: true, ...(now?.who === i && now.text ? { says: now.text } : {}), pose: { moving: false, emote, mood: x?.end && x.k > 0.1 ? (x.end.ok ? 'win' : 'sad') : null } });
        const role = x?.roles[i]; if (!g || !role) return; const k = ROLES.indexOf(role), mesh = this.coins[k]!, ax = this.eye.x - s.x, az = this.eye.z - s.z, al = Math.hypot(ax, az) || 1, px = az / al, pz = -ax / al, out = Math.sign((s.x - this.mid.x) * px + (s.z - this.mid.z) * pz) || 1, size = speaks ? 1.35 : 1.1;
        M.compose(P.set(s.x + px * out * 0.92, 1.25 + (still ? 0 : Math.sin(time * 1.8 + i * 1.7) * 0.04), s.z + pz * out * 0.92), Q.setFromAxisAngle(UP, Math.atan2(ax, az)), S.set(size, size, size)); mesh.setMatrixAt(used[k]!++, M);
      });
    }
    this.coins.forEach((c, i) => { c.count = used[i]!; if (c.count) c.instanceMatrix.needsUpdate = true; });
  }
  shot(d: Display) {
    const g = d.match.game as QuestShow | undefined; if (!g || d.match.phase === 'lobby' || d.match.phase === 'void') return null; const k = momentOf(g, beatOf(d)), narrow = this.wide < 1.2, r = k.end || k.beat?.k === 'roles' ? this.ring * 4.6 : this.ring * 4.1;
    return { ...this.mid, y: narrow ? 0.95 : 1.75, theta: this.front + (narrow ? this.slant : 0), phi: 1.02, r: Math.max(r, (this.ring * (narrow ? 2.75 : 2.5)) / (0.61 * Math.min(1.6, this.wide))) };
  }
  card(d: Display, tx: EngineText) {
    const g = d.match.game as QuestShow | undefined; if (!g || d.match.phase === 'lobby' || d.match.phase === 'void') return null; const x = momentOf(g, beatOf(d)), t = tx.t as Parameters<typeof eventText>[0], at = { x: this.mid.x, y: 4.6, z: this.mid.z }, title = t(`quest.${g.id}.title`); if (this.speaks(d, x) >= 0) return null;
    const short = missingOf(x.state).map((s) => t('quest.end.part', { id: `T${s.task}`, n: s.n })).join(t('quest.and'));
    if (x.end) return { text: `${t(x.end.ok ? 'quest.end.ok' : 'quest.end.no')}${short ? ` · ${t('quest.end.short', { list: short })}` : ''}\n${t(`quest.${g.id}.${x.end.ok ? 'ok' : 'no'}`)}`, at }; if (!x.event || !x.round) return { text: `${title}\n${t(`quest.${g.id}.story`)}`, at };
    const e = eventText(t, g.id, x.event.event), work = x.beat?.k === 'work' && x.settled ? recapOf(t, x.beat) : []; return { text: `${title} · ${t('quest.event', { n: x.round })}\n${work.length ? work.map((w) => w.text).join(' · ') : flow(e.name, e.effect)}`, at };
  }
  dispose() { this.parts.customDepthMaterial?.dispose(); ((this.badges.material as THREE.ShaderMaterial).uniforms.font!.value as THREE.Texture).dispose(); }
}
export const view = (k: ViewKit): VenueView => new QuestView(k);
