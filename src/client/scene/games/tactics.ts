import * as THREE from 'three';
import { layout } from '../../../shared/games/tactics-board';
import type { Rules } from '../../../shared/games/tactics';
import { open, pillarNear, STEP, type Goods, type Item, type Pos } from '../../../shared/games/tactics-beat';
import { createRng } from '../../../shared/rng';
import { DIRS, type Dir } from '../../../shared/types';
import type { Emote } from '../../../shared/world/world';
import { lingers, type Display } from '../display';
import type { EngineText } from '../engine';
import { ball, Batch, box } from '../kit';
import type { Shot } from '../rig';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { BACK, endLines, FALL, FLY, linesOf, momentOf, orderText, outcomeOf, popOf, SEAT_COLORS, showOf, standing, WALK, type Figure, type Flying, type Moment } from './tactics-moment';

const FLOOR = 0.11, SEATS = 8, MARKS = 48, BALLS = 160, SHELLS = 24, PILLARS = 40, WHITE = '#ffffff';
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color(), PURE = new THREE.Color(WHITE);
const share = (k: number, a: number, b: number) => Math.max(0, Math.min(1, (k - a) / (b - a)));
/** Colours of the game itself; everything else comes from the island. */
/** Whoever looks through the eyes of a player sees over the pillars. */
const EYES = 1.75;
export interface Look { rules: Rules; tiles: [string, string]; gap: string; /** height a pillar has above the floor */ tall: number }

/** The floor: tiles, the centre with the colour of whoever holds it, the ground outside the zone, and a dashed line where the next one will be. */
const GROUND = {
  head: `varying vec2 cell; uniform float still,now,held; uniform vec4 centre,zone,next; uniform vec3 tileA,tileB,gap,gold,holder,danger;
    float into(vec2 p,vec4 b){ vec2 q=max(b.xy-p,p-b.zw); return max(q.x,q.y); } float has(vec4 b){ return step(.5,b.z-b.x); }`,
  tint: `vec2 id=floor(cell), f=fract(cell)-.5; float e=fwidth(cell.x)*1.3, tile=smoothstep(.475,.475-e,max(abs(f.x),abs(f.y))); vec3 ground=mix(gap,mix(tileA,tileB,mod(id.x+id.y,2.)),tile);
    float mid=has(centre)*step(into(id+.5,centre),0.); ground=mix(ground,mix(gold,holder,held),mid*tile*.55);
    float off=has(zone)*step(0.,into(cell,zone)), band=smoothstep(.42,.58,abs(fract((cell.x+cell.y)*.5-now*.12*(1.-still))-.5)*2.); ground=mix(ground,danger*mix(.34,.62,band),off*.8);
    diffuseColor.rgb=ground;`,
  glow: `float rim=has(centre)*smoothstep(.09,.03,abs(into(cell,centre)+.04)), line=has(next)*smoothstep(.075,.03,abs(into(cell,next)))*step(.42,fract((cell.x-cell.y)*1.1+now*.25*(1.-still)));
    totalEmissiveRadiance+=mix(gold,holder,held)*rim*.55+vec3(1.,.95,.7)*line*.85+danger*off*(.1+.05*sin(now*3.)*(1.-still));`,
};
/** Flat marks on the floor: 0 = the disc under a player (square for the second team), 1 = the way of a bolt, 2 = a ring that spreads from a hit, 3 = a light below something to pick up. */
const MARK = {
  vert: 'attribute vec3 tone; attribute vec3 rim; attribute vec3 look; varying vec2 v; varying vec3 a; varying vec3 b; varying vec3 l; void main(){ v=position.xz; a=tone; b=rim; l=look; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }',
  frag: `varying vec2 v; varying vec3 a; varying vec3 b; varying vec3 l; // look: kind, how far, how strong
    void main(){ float r=length(v), e=fwidth(r)*1.4, al=0.; vec3 c=a;
      if(l.x<.5){ if(l.y>1.5) r=max(max(abs(v.x),abs(v.y)),(abs(v.x)+abs(v.y))*.62)*1.06; if(r>1.) discard; c=mix(a,b,smoothstep(.76-e,.76,r)); al=(1.-smoothstep(1.-e*2.,1.,r))*.95; }
      else if(l.x<1.5){ float w=abs(v.y), x=v.x*.5+.5; al=(.35*smoothstep(1.,.2,w)+.65*smoothstep(.42,.24,w))*step(x,l.y)*smoothstep(-.4,.35,x); c=mix(a,vec3(1.),smoothstep(.3,.05,w)*.7); }
      else if(l.x<2.5){ al=smoothstep(.16,0.,abs(r-l.y*.84)); }
      else al=pow(max(0.,1.-r),1.4);
      gl_FragColor=vec4(c,al*l.z); if(gl_FragColor.a<.01) discard;
      #include <colorspace_fragment>
    }`,
};
/** Health and energy above a head, always facing the viewer. What was just lost flashes. */
const BAR = {
  vert: `attribute vec4 at; attribute vec4 data; attribute vec3 tone; varying vec2 v; varying vec4 d; varying vec3 c;
    void main(){ v=position.xy; d=data; c=tone; vec4 p=modelViewMatrix*vec4(at.xyz,1.); float s=at.w*max(1.,-p.z/40.); p.xy+=(position.xy*vec2(1.,.29)-vec2(0.,.34))*s; gl_Position=projectionMatrix*p; }`,
  frag: `varying vec2 v; varying vec4 d; varying vec3 c; // health, health at the start, energy, just lost
    float cut(float x,float n){ float f=fract(x*n); return step(.05*n/7.,f)*step(f,1.-.05*n/7.); }
    void main(){ vec2 q=vec2(abs(v.x)*1.,abs(v.y)*.29), k=max(q-vec2(.86,.15),0.); float o=length(k); if(o>.14) discard; vec3 col=o>.1?c:vec3(.024,.02,.07); float x=(v.x+.88)/1.76;
      if(x>0.&&x<1.){ if(v.y>-.12&&v.y<.64){ float n=max(d.y,d.x), i=floor(x*n); vec3 on=d.x>2.5?vec3(.1,.78,.38):vec3(1.,.2,.13); col=mix(col,i<d.x?on:i<d.x+d.w?vec3(1.):vec3(.09,.085,.2),cut(x,n)); }
        else if(v.y<-.28&&v.y>-.66){ float i=floor(x*5.); col=mix(col,i<d.z?vec3(1.,.66,.05):vec3(.09,.085,.2),cut(x,5.)); } }
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`,
};
/** Light around somebody: 0 = guard, 1 = a shield that was picked up, 2 = in cover, 3 = the beam that takes somebody out. */
const SHELL = {
  vert: 'attribute vec3 tone; attribute vec2 look; varying vec3 n; varying vec3 e; varying vec3 p; varying vec3 c; varying vec2 l; void main(){ p=position; c=tone; l=look; vec4 w=modelViewMatrix*instanceMatrix*vec4(position,1.); n=normalize(normalMatrix*mat3(instanceMatrix)*normal); e=normalize(-w.xyz); gl_Position=projectionMatrix*w; }',
  frag: `varying vec3 n; varying vec3 e; varying vec3 p; varying vec3 c; varying vec2 l;
    void main(){ float edge=pow(1.-abs(dot(normalize(n),e)),1.6), al, lines=smoothstep(.72,.95,abs(sin(p.y*9.)));
      if(l.x<.5) al=.16+.7*edge+.22*lines; else if(l.x<1.5) al=.06+.6*edge; else if(l.x<2.5){ if(p.y>.12) discard; al=.3+.45*edge+.35*smoothstep(-.02,.1,p.y); } else al=(.35+.5*(1.-edge))*smoothstep(1.,.2,p.y);
      gl_FragColor=vec4(mix(c,vec3(1.),edge*.45),al*l.y);
      #include <colorspace_fragment>
    }`,
};
/** The border of the safe zone, a curtain of light. */
const WALL = {
  vert: 'varying vec3 p; varying vec2 w; void main(){ p=position; w=(modelMatrix*vec4(position,1.)).xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  frag: `varying vec3 p; varying vec2 w; uniform vec3 tone; uniform float now;
    void main(){ float up=1.-p.y, run=smoothstep(.35,.5,abs(fract((w.x+w.y)*.5+p.y*.6-now*.35)-.5)); gl_FragColor=vec4(mix(tone,vec3(1.),step(p.y,.05)*.6+run*.15),pow(up,1.8)*(.42+.2*run)+step(p.y,.05)*.45);
      #include <colorspace_fragment>
    }`,
};

const flat = (points: [number, number][], thick: number) => { const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))); return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2); };
/** Three things to pick up: a cross, a bolt of lightning, a shield. */
const GOODS: Record<Goods, { color: string; glow: string; make: () => THREE.BufferGeometry }> = {
  health: { color: '#ff5f6d', glow: '#ff2f52', make: () => { const a = 0.13, b = 0.4; return flat([[-a, b], [a, b], [a, a], [b, a], [b, -a], [a, -a], [a, -b], [-a, -b], [-a, -a], [-b, -a], [-b, a], [-a, a]], 0.2); } },
  energy: { color: '#ffd22e', glow: '#ff9d00', make: () => flat([[0.1, 0.5], [-0.28, -0.06], [-0.03, -0.06], [-0.12, -0.5], [0.28, 0.1], [0.03, 0.1]], 0.18) },
  shield: { color: '#46dcf0', glow: '#0b9bd8', make: () => flat([[0, 0.46], [0.36, 0.32], [0.36, 0], [0.24, -0.26], [0, -0.46], [-0.24, -0.26], [-0.36, 0], [-0.36, 0.32]], 0.18) },
};
const KINDS = Object.keys(GOODS) as Goods[];

/** Both tactics games: a board of pillars on which everybody steps, shoots and hides at the same time. It shows one beat after the other, exactly as they were resolved. */
class TacticsView implements VenueView {
  root = new THREE.Group(); private x0: number; private z0: number; private cell: number; private size: number; private ground: THREE.Mesh; private u: Record<string, { value: unknown }>;
  private pillars: THREE.InstancedMesh; private lamps: THREE.InstancedMesh; private balls: THREE.InstancedMesh; private goods: THREE.InstancedMesh[]; private marks: THREE.InstancedMesh; private shells: THREE.InstancedMesh; private bars: THREE.Mesh; private wall: THREE.Mesh;
  private set: Record<'tone' | 'rim' | 'look' | 'shellTone' | 'shellLook' | 'at' | 'data' | 'barTone', THREE.InstancedBufferAttribute>; private n = { marks: 0, shells: 0, balls: 0 };
  private built = ''; private idle: { pillars: Pos[]; items: Item[] }; private wide = 1.6; private match = ''; private done = new Set<string>(); private eyes = new THREE.Vector3(); private walls = '';
  constructor(private kit: ViewKit, private look: Look) {
    const { venue: v, tint } = kit, b = v.ground?.kind === 'boards' ? v.ground.boards[0]! : { x: v.center.x - look.rules.size, z: v.center.z - look.rules.size, cell: 2, size: look.rules.size }, L = b.size * b.cell; this.x0 = b.x; this.z0 = b.z; this.cell = b.cell; this.size = b.size; const start = layout(createRng('dots-arena/board'), look.rules); this.idle = { pillars: [...start.walls].flatMap((w, i): Pos[] => (w === '1' ? [[i % b.size, Math.floor(i / b.size)]] : [])), items: start.items };
    const add = <T extends THREE.Object3D>(m: T) => { m.frustumCulled = false; this.root.add(m); return m; }, inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const x = add(new THREE.InstancedMesh(g, m, n)); x.count = 0; return x; }, extra = (g: THREE.BufferGeometry, name: string, n: number, size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    const color = (c: string) => ({ value: new THREE.Color(c) }), clear = (s: { vert: string; frag: string }, uniforms: Record<string, { value: unknown }> = {}, o: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ vertexShader: s.vert, fragmentShader: s.frag, uniforms, transparent: true, depthWrite: false, ...o });
    this.u = { now: { value: 0 }, still: { value: 0 }, held: { value: 0 }, centre: { value: new THREE.Vector4() }, zone: { value: new THREE.Vector4() }, next: { value: new THREE.Vector4() }, tileA: color(look.tiles[0]), tileB: color(look.tiles[1]), gap: color(look.gap), gold: color('#ffc02e'), holder: color(WHITE), danger: color(tint.trim) };
    const floor = new THREE.MeshStandardMaterial({ roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1 }); floor.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u); s.vertexShader = `varying vec2 cell;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n cell=(position.xz+${(L / 2).toFixed(1)})/${b.cell.toFixed(1)};`); s.fragmentShader = `${GROUND.head}\n${s.fragmentShader}`.replace('#include <color_fragment>', GROUND.tint).replace('#include <emissivemap_fragment>', GROUND.glow); };
    this.ground = add(new THREE.Mesh(new THREE.PlaneGeometry(L, L).rotateX(-Math.PI / 2), floor)); this.ground.position.set(b.x + L / 2, FLOOR, b.z + L / 2); this.ground.receiveShadow = true;
    // A pillar: a block with a bright cap, so that its square can be read from every side.
    const h = look.tall, w = b.cell * 0.78, block = new Batch().add(box(w, h, w), tint.light, 0, h / 2, 0, { shade: 0.34 }).add(box(w + 0.14, 0.16, w + 0.14), tint.dark, 0, 0.08, 0, { shade: 0 }).add(box(w + 0.1, 0.12, w + 0.1), tint.light, 0, h - 0.06, 0, { shade: 0 }).add(box(w * 0.62, 0.06, w * 0.62), tint.dark, 0, h + 0.03, 0, { shade: 0 }).mesh(), glow = new Batch().add(box(w + 0.05, 0.1, w + 0.05), WHITE, 0, h - 0.3, 0, { shade: 0 }).add(box(w * 0.4, 0.05, w * 0.4), WHITE, 0, h + 0.06, 0, { shade: 0 }).mesh();
    this.pillars = inst(block.geometry, block.material as THREE.Material, PILLARS); this.pillars.castShadow = this.pillars.receiveShadow = true; (glow.material as THREE.Material).dispose(); this.lamps = inst(glow.geometry, new THREE.MeshBasicMaterial({ color: look.rules.zone ? tint.wall[1] : tint.wall[0] }), PILLARS);
    this.goods = KINDS.map((k) => inst(GOODS[k].make(), new THREE.MeshStandardMaterial({ color: GOODS[k].color, emissive: GOODS[k].glow, emissiveIntensity: 0.55, roughness: 0.35 }), 8)); this.balls = inst(ball(1), new THREE.MeshBasicMaterial(), BALLS); for (let i = 0; i < BALLS; i++) this.balls.setColorAt(i, COL.set(WHITE));
    const quad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), sphere = new THREE.SphereGeometry(1, 20, 14), plate = new THREE.InstancedBufferGeometry(); plate.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); plate.setIndex([0, 1, 2, 0, 2, 3]);
    this.set = { tone: extra(quad, 'tone', MARKS, 3), rim: extra(quad, 'rim', MARKS, 3), look: extra(quad, 'look', MARKS, 3), shellTone: extra(sphere, 'tone', SHELLS, 3), shellLook: extra(sphere, 'look', SHELLS, 2), at: extra(plate, 'at', SEATS, 4), data: extra(plate, 'data', SEATS, 4), barTone: extra(plate, 'tone', SEATS, 3) };
    this.marks = inst(quad, clear(MARK, {}, { polygonOffset: true, polygonOffsetFactor: -3 }), MARKS); this.marks.renderOrder = 1; this.shells = inst(sphere, clear(SHELL), SHELLS); this.shells.renderOrder = 3;
    const curtain = new THREE.BufferGeometry(); curtain.setAttribute('position', new THREE.Float32BufferAttribute([[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0]].flatMap(([a, c, d, e]) => [a!, 0, c!, d!, 0, e!, d!, 1, e!, a!, 0, c!, d!, 1, e!, a!, 1, c!]), 3)); this.wall = add(new THREE.Mesh(curtain, clear(WALL, { tone: color(tint.trim), now: this.u.now! }, { side: THREE.DoubleSide }))); this.wall.renderOrder = 2; this.wall.visible = false;
    this.bars = add(new THREE.Mesh(plate, clear(BAR, {}, { depthTest: false }))); this.bars.renderOrder = 6;
    // The camera of the last picture tells how wide the free part of the screen is.
    this.ground.onBeforeRender = (_r, _s, cam) => { const c = cam as THREE.PerspectiveCamera; if (!c.isPerspectiveCamera) return; this.eyes.copy(c.position); this.wide = c.aspect * Math.max(1, Math.tan((c.fov * Math.PI) / 360) / Math.tan((17 * Math.PI) / 180)); };
  }
  private X(x: number) { return this.x0 + (x + 0.5) * this.cell; }
  private Z(y: number) { return this.z0 + (y + 0.5) * this.cell; }
  /** Pillars stand still during a match, so they are set once. */
  private build(pillars: Pos[], key: string) {
    if (key === this.built) return; this.built = key; this.walls = new Array(this.size * this.size).fill('0').map((_, i) => (pillars.some(([x, y]) => y * this.size + x === i) ? '1' : '0')).join('');
    pillars.slice(0, PILLARS).forEach(([x, y], i) => { M.makeTranslation(this.X(x), FLOOR, this.Z(y)); this.pillars.setMatrixAt(i, M); this.lamps.setMatrixAt(i, M); }); for (const m of [this.pillars, this.lamps]) { m.count = Math.min(PILLARS, pillars.length); m.instanceMatrix.needsUpdate = true; }
  }
  private mark(kind: number, x: number, z: number, sx: number, sz: number, turn: number, color: string, o: { rim?: string; far?: number; strong?: number } = {}) {
    if (this.n.marks >= MARKS) return; const i = this.n.marks++; this.marks.setMatrixAt(i, M.compose(P.set(x, FLOOR + 0.02 + kind * 0.004, z), Q.setFromEuler(E.set(0, turn, 0)), S.set(sx, 1, sz))); COL.set(color); this.set.tone.setXYZ(i, COL.r, COL.g, COL.b); COL.set(o.rim ?? WHITE); this.set.rim.setXYZ(i, COL.r, COL.g, COL.b); this.set.look.setXYZ(i, kind, o.far ?? 1, o.strong ?? 1);
  }
  private shell(kind: number, x: number, y: number, z: number, r: number, tall: number, color: string, strong: number) {
    if (this.n.shells >= SHELLS || strong <= 0.01) return; const i = this.n.shells++; this.shells.setMatrixAt(i, M.compose(P.set(x, y, z), Q.identity(), S.set(r, tall, r))); COL.set(color); this.set.shellTone.setXYZ(i, COL.r, COL.g, COL.b); this.set.shellLook.setXY(i, kind, strong);
  }
  private ball(x: number, y: number, z: number, r: number, color: string, white = 0) { if (this.n.balls >= BALLS || r <= 0.005) return; const i = this.n.balls++; this.balls.setMatrixAt(i, M.compose(P.set(x, y, z), Q.identity(), S.set(r, r, r))); this.balls.setColorAt(i, COL.set(color).lerp(PURE, white)); }
  private once(key: string, f: () => void) { if (!this.done.has(key)) { this.done.add(key); f(); } }

  update(d: Display | null, f: ViewFrame) {
    const g = showOf(d?.match), m = d && g ? momentOf(d) : null, { time, still } = f; this.n = { marks: 0, shells: 0, balls: 0 }; if (d && this.match !== `${d.match.id}${d.replay}`) { this.match = `${d.match.id}${d.replay}`; this.done.clear(); }
    this.build(g?.pillars ?? this.idle.pillars, g ? this.match : 'idle'); const v4 = (k: 'centre' | 'zone' | 'next', q: readonly number[] | null | undefined) => (this.u[k]!.value as THREE.Vector4).set(q?.[0] ?? 0, q?.[1] ?? 0, q ? q[2]! + 1 : 0, q ? q[3]! + 1 : 0);
    this.u.now!.value = still ? 0 : time; this.u.still!.value = Number(still); v4('centre', g?.centre ?? this.look.rules.centre?.box); const z = v4('zone', m?.zone); v4('next', m?.next); this.wall.visible = !!m?.zone; if (m?.zone) { this.wall.position.set(this.x0 + z.x * this.cell, FLOOR, this.z0 + z.y * this.cell); this.wall.scale.set((z.z - z.x) * this.cell, 1.5, (z.w - z.y) * this.cell); }
    const holder = m && !m.figures.some((x) => x.walking) ? m.holds[0] : undefined, held = this.u.held!; held.value = (held.value as number) + (Number(holder !== undefined) - (held.value as number)) * (still ? 1 : 1 - Math.exp(-f.dt * 8)); if (holder !== undefined) (this.u.holder!.value as THREE.Color).set(SEAT_COLORS[holder]!);
    this.things(m?.items ?? this.idle.items, time, still); if (d && g && m && (d.replay || lingers(d.match, d.now))) { this.people(d, m, f); this.bolts(m, still); if (m.i >= 0 && !still) this.moments(m); } else (this.bars.geometry as THREE.InstancedBufferGeometry).instanceCount = 0;
    const { marks, shells, balls } = this.n; this.marks.count = marks; this.shells.count = shells; this.balls.count = balls; for (const a of [this.marks.instanceMatrix, this.shells.instanceMatrix, this.balls.instanceMatrix, this.balls.instanceColor!, ...Object.values(this.set)]) a.needsUpdate = true;
  }
  private things(items: Item[], time: number, still: boolean) {
    KINDS.forEach((k, n) => { const mesh = this.goods[n]!, list = items.filter((x) => x.kind === k).slice(0, 8); mesh.count = list.length; list.forEach((q, i) => { const x = this.X(q.x), z = this.Z(q.y); M.compose(P.set(x, 0.86 + (still ? 0 : Math.sin(time * 2.2 + q.x + q.y) * 0.08), z), Q.setFromEuler(E.set(0, still ? 0.4 : Math.sin(time * 0.9 + q.x) * 0.7, 0)), S.setScalar(1.15)); mesh.setMatrixAt(i, M); this.mark(3, x, z, 0.85, 0.85, 0, GOODS[k].glow, { strong: 0.8 }); }); if (list.length) mesh.instanceMatrix.needsUpdate = true; });
  }
  private people(d: Display, m: Moment, { time, still, place, tx }: ViewFrame) {
    const g = showOf(d.match)!, { players, phase } = d.match, winners = m.now === 'over' ? outcomeOf(g, m).won : [], seats = this.kit.venue.players, bars = this.bars.geometry as THREE.InstancedBufferGeometry; let n = 0;
    m.figures.slice(0, SEATS).forEach((f, i) => {
      const p = players[i]; if (!p || f.gone) return; const says = popOf(tx.t as Parameters<typeof popOf>[0], g, m, i, this.look.rules.centre?.points ?? 0); const color = SEAT_COLORS[i]!, won = winners.includes(i), did = f.did && !f.did.no ? f.did.do : null, k = m.k;
      if (f.out) { const s = seats[i % seats.length]!; place(p.agentId, { x: s.x, y: 0, z: s.z, heading: Math.atan2(this.X((this.size - 1) / 2) - s.x, this.Z((this.size - 1) / 2) - s.z), scale: 0.92, stage: true, says, pose: { moving: false, emote: null, mood: won ? 'win' : null, seated: true } }); if (m.frame?.fell.includes(i) && k < 1) { const t = share(k, FALL - 0.1, 1); this.shell(3, this.X(f.x), 1.4, this.Z(f.y), 0.8 * (1 - t * 0.7), 3.4, color, 1 - t); } return; }
      const [hx, hy] = f.cover ? this.lean(f) : [0, 0], scale = f.cover ? 0.84 : 0.94, act = share(k, 0.1, 0.3), hop = did === 'dodge' && !still ? Math.sin(Math.PI * share(k, WALK[0], FLY[1])) : 0, dodge = did === 'dodge' && !f.did!.dir && !still ? Math.sin(2 * Math.PI * share(k, WALK[0], BACK[0])) * 0.32 : 0, [dx, dy] = f.face ? STEP[f.face] : [0, 1], kick = did === 'shoot' && !still ? Math.sin(Math.PI * share(k, FLY[0] - 0.02, FLY[0] + 0.16)) * 0.18 : 0, x = this.X(f.x) + hx * 0.34 - dy * dodge - dx * kick, z = this.Z(f.y) + hy * 0.34 + dx * dodge - dy * kick;
      const hurt = f.lost > 0 && k > FLY[1] - 0.02 && k < 0.95, emote: Emote | null = won ? 'dance' : m.now === 'over' ? null : m.now === 'plan' && !d.replay && phase === 'playing' && !p.submitted ? 'think' : hurt ? 'surprised' : did === 'charge' && m.now === 'beat' ? 'cheer' : null;
      place(p.agentId, { x, y: FLOOR + hop * 0.55, z, heading: Math.atan2(dx, dy), scale, eyes: EYES / scale, stage: true, glide: true, says, pose: { moving: f.walking && !hop, emote } });
      const team = g.seats[i]!.team, tints = this.kit.tint.wall; this.mark(0, this.X(f.x), this.Z(f.y), 0.86, 0.86, 0, color, { rim: team === null ? WHITE : tints[team % 2]!, far: (team ?? 0) % 2 ? 2 : 1 });
      if (did === 'guard' && k < 1) this.shell(0, x, 1.02, z, 1.12, 1.18, '#39d6ff', act * (1 - share(k, 0.86, 1)) + (k > FLY[1] && k < FLY[1] + 0.1 ? 0.5 : 0)); if (f.shield) this.shell(1, x, 1.02, z, 1.04, 1.1, '#2ea8ff', 0.95); if (f.cover) this.shell(2, x, 0.95, z, 1.06, 0.95, '#ffb52e', 0.9);
      if (did === 'charge' && k < FLY[1] + 0.1) { this.mark(2, x, z, 1.25, 1.25, 0, '#ffd22e', { far: 1 - share(k % 0.3, 0, 0.3), strong: 0.95 }); if (!still) for (let q = 0; q < 3; q++) if (Math.sin(time * 40 + q * 2 + i) > 0.9) this.kit.fx.emit(x + dx * 0.3, 0.3, z + dy * 0.3, { color: '#ffd22e', v: 0.7, up: 2.6, life: 0.6, size: 0.07, g: 0.5 }); }
      this.set.at.setXYZW(n, x, FLOOR + hop * 0.55 + (f.cover ? 1.9 : 2.1), z, 0.92); this.set.data.setXYZW(n, f.hp, g.health, f.en, f.lost && k < 0.95 ? f.lost : 0); COL.set(color); this.set.barTone.setXYZ(n, COL.r, COL.g, COL.b); n++;
    });
    bars.instanceCount = n;
  }
  /** Whoever hides leans against the pillar beside. */
  private lean(f: Figure): Pos { const g = { size: this.size, walls: this.walls }, x = Math.round(f.x), y = Math.round(f.y); if (!pillarNear(g, x, y)) return [0, 0]; const d = DIRS.find((q: Dir) => { const [a, b] = STEP[q], n = [x + a, y + b] as const; return n[0] >= 0 && n[1] >= 0 && n[0] < this.size && n[1] < this.size && !open(g, ...n); }); return d ? STEP[d] : [0, 0]; }
  /** A bolt gathers in front of whoever shoots, flies with a short tail and leaves a line of light on the floor, so that everybody sees where it came from. */
  private bolts(m: Moment, still: boolean) {
    for (const s of m.shots) {
      const color = SEAT_COLORS[s.by]!, up = 1.05, fly = (from: readonly number[], to: readonly number[], way: number, tone: string) => {
        const ax = this.X(from[0]!), az = this.Z(from[1]!), bx = this.X(to[0]!), bz = this.Z(to[1]!), len = Math.hypot(bx - ax, bz - az), w = Math.max(0, Math.min(1, way)), fade = 1 - share(way, 1, 2.1);
        if (way > 0 && fade > 0 && len > 0.1) this.mark(1, (ax + bx) / 2, (az + bz) / 2, len / 2, 0.52, Math.atan2(-(bz - az), bx - ax), tone, { far: w, strong: fade * 0.95 });
        if (way < 0) { const g = share(way, -1.2, 0); this.ball(ax, up, az, 0.3 * g, tone, 0.2); this.ball(ax, up, az, 0.19 * g, WHITE); } else if (way <= 1.02) for (let q = 0; q < (still ? 1 : 7); q++) { const k = Math.max(0, w - (q * 0.42) / Math.max(1, len)), r = 0.32 * (1 - q * 0.12); this.ball(ax + (bx - ax) * k, up, az + (bz - az) * k, r, tone, q ? 0.1 : 0.55); }
      };
      fly(s.from, s.end, s.way, color); if (s.back && s.home > 0) fly(s.end, s.from, s.home, '#39d6ff'); this.splash(s);
    }
  }
  private splash(s: Flying) {
    const k = share(s.way, 1, 2.1); if (k <= 0 || k >= 1) return; const x = this.X(s.end[0]), z = this.Z(s.end[1]), hit = s.hits.some((h) => !h.spark && h.dmg); this.mark(2, x, z, hit ? 1.7 : 1.05, hit ? 1.7 : 1.05, 0, hit ? '#ffffff' : SEAT_COLORS[s.by]!, { far: k, strong: 1 - k });
  }
  /** Sparks and smoke: once, at the moment it happens. */
  private moments(m: Moment) {
    const { fx } = this.kit, near = (at: number) => m.k >= at && m.k < at + 0.14, at = (n: number) => { const f = m.figures[n]!; return [this.X(f.x), this.Z(f.y)] as const; };
    for (const [q, s] of m.shots.entries()) { if (near(FLY[1])) this.once(`${m.i}/s${q}`, () => { const x = this.X(s.end[0]), z = this.Z(s.end[1]); fx.sparks(x, 1, z, s.hits.some((h) => !h.spark) ? '#fff3b0' : SEAT_COLORS[s.by]!, s.hits.length ? 16 : 7); for (const h of s.hits) if (h.spark) { const [a, b] = at(h.who); fx.sparks(a, 1.1, b, '#ffc857', 7); } }); if (s.back && near(BACK[1])) this.once(`${m.i}/b${q}`, () => { const [a, b] = at(s.by); fx.sparks(a, 1.1, b, '#8fe9ff', 14); }); }
    if (m.frame?.fell.length && near(FALL)) this.once(`${m.i}/f`, () => { for (const n of m.frame!.fell) { const b = m.frame!.now[n]!; fx.puff(this.X(b.x), 0.2, this.Z(b.y)); } });
    if (near(0.2) && !m.frame?.beat) this.once(`${m.i}/c`, () => { for (const h of m.frame?.burnt ?? []) { const [a, b] = at(h.who); fx.sparks(a, 1, b, this.kit.tint.trim, 12); } for (const n of m.frame?.centre ?? []) { const [a, b] = at(n); for (let q = 0; q < 12; q++) fx.emit(a, 0.5, b, { color: '#ffd22e', v: 0.9, up: 3, life: 0.9, size: 0.1, g: 2 }); } });
  }
  /** As close as this round allows: everybody who is still in it and the zone stay in the picture. At the end it is about whoever won, also when they sit beside the board already; once everybody has left, the venue has its own view again. */
  shot(d: Display): Partial<Shot> | null {
    const g = showOf(d.match), m = g && momentOf(d); if (!g || !m || (!d.replay && !lingers(d.match, d.now))) return null; const round = m.now === 'plan' ? null : m.frame?.round, spots: Pos[] = [], tight = this.wide < 1, ahead = tight && m.now !== 'over', theta = ahead ? 0 : this.look.rules.zone ? 0.1 : 0.45, phi = ahead ? 0.62 : 0.74, seats = this.kit.venue.players, square = (x: number, y: number) => { spots.push([this.X(x), this.Z(y)]); }, box = (b: readonly number[]) => { square(b[0]!, b[1]!); square(b[2]!, b[3]!); };
    const all = (us: { x: number; y: number; out?: boolean }[]) => { for (const u of us) if (!u.out) square(u.x, u.y); }, { won } = m.now === 'over' ? outcomeOf(g, m) : { won: [] };
    if (won.length) for (const n of won) { const f = m.figures[n]!, s = seats[n % seats.length]!; if (f.out) spots.push([s.x, s.z]); else square(f.x, f.y); }
    else { if (round) g.beats.forEach((b, i) => { if (b.round === round) { all(i ? g.beats[i - 1]!.now : g.seats.map((s) => s.start)); all(b.now); } }); else all(m.figures); if (m.zone) box(m.zone); if (g.centre) box(g.centre); } if (!spots.length) return null;
    const c = Math.cos(theta), s = Math.sin(theta), u = spots.map(([x, z]) => x * c - z * s), v = spots.map(([x, z]) => x * s + z * c), [u0, u1, v0, v1] = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)], mu = (u0 + u1) / 2;
    // On a wide screen the upper fifth belongs to the card.
    const room = tight ? 1 : 0.8, r = Math.max(tight ? 34 : 29, (u1 - u0 + 5) / (0.611 * Math.min(2.2, this.wide)), ((v1 - v0) * Math.cos(phi) + (tight ? 6 : 7.5)) / (0.611 * room)), mv = (v0 + v1) / 2 - ((1 - room) * 0.35 * 0.611 * r) / Math.cos(phi);
    return { x: mu * c + mv * s, y: 0.6, z: -mu * s + mv * c, theta, phi, r };
  }
  card(d: Display, tx: EngineText) {
    const g = showOf(d.match), m = g && momentOf(d); if (!g || !m) return null; const name = (n: number) => d.match.players[n]?.name ?? '', t = tx.t as Parameters<typeof standing>[0], { x = this.X((this.size - 1) / 2), z = this.Z((this.size - 1) / 2), r = this.size * 1.4 * this.cell, theta = 0 } = this.shot(d) ?? {}, at = { x: x - Math.sin(theta) * r * 0.4, y: 2, z: z - Math.cos(theta) * r * 0.4 }, state = standing(t, name, g, m);
    if (m.now === 'over') return { text: `${t('tactics.now.over')}\n${state.replace(' · ', '\n')}`, at }; if (m.now === 'plan') return { text: `${t('tactics.now.plan', { round: m.round })}\n${state}`, at };
    const f = m.frame!, head = t(f.beat ? 'tactics.now.beat' : 'tactics.now.end', { round: f.round, beat: f.beat }), points = this.look.rules.centre?.points ?? 0;
    const said = [...linesOf(t, name, f), ...(m.k >= FALL || !f.beat ? endLines(t, name, g, m.i, points) : [])].sort((a, b) => b.weight - a.weight).slice(0, 2).map((l) => l.text), first = f.did.flatMap((x, n) => (x && (f.did.length < 5 || x.do === 'shoot') ? [`${name(n)}: ${orderText(t, x)}`] : [])).slice(0, 4);
    return { text: `${head}\n${f.beat && m.k < FLY[1] ? first.map((x, i) => x + (i === first.length - 1 ? '' : first.length > 3 && i % 2 === 0 ? ' · ' : '\n')).join('') || t('tactics.log.quiet') : said.join('\n') || (f.beat || !g.zones.length ? t(f.beat ? 'tactics.log.quiet' : 'tactics.log.nobodyCentre') : t('tactics.log.zone'))}`, at };
  }
}
export const view = (look: Look) => (k: ViewKit): VenueView => new TacticsView(k, look);
