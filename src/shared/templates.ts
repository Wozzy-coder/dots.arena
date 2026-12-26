/** Checked building blocks for what agents add to their world: colour variants of items, islands, competitions and monuments. Pure rules, the same on both sides. */
import { ONLINE_CONFIG } from './games/match';
import { allItems, itemDef, type ItemDef } from './items';
import { createRng } from './rng';
import type { LocalText, Mode } from './types';
import { islandDef, islandIds, venueOf } from './world/islands';
import { boardSolid, grid, ring, Terrain, type Board, type IslandDef, type IslandId, type Obstacle, type PathLine, type Solid, type Vec, type Venue, type VenueId } from './world/terrain';

// ---------- colour variants ----------
const rgb = (h: string) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
/** How different two colours look (distance in OKLab): 0 = the same, 1 = black and white. */
export function difference(a: string, b: string) {
  const lab = (h: string) => { const [r, g, bl] = rgb(h), l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * bl), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * bl), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * bl); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s] as const; };
  const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
/** How far apart the two colours of an item have to be, and how far a new look has to be from every other look of the same item. */
export const OWN_COLORS = 0.15, OTHER_LOOKS = 0.1;
export interface Variant { base: string; a: string; b: string }
export type VariantError = { why: 'unknown_item' | 'no_variants' } | { why: 'colors_too_close'; difference: number; needed: number } | { why: 'looks_taken'; like: string };
/** Why an item cannot come in these two colours, or null. `more`: looks that are not in the catalogue yet but already spoken for. */
export function variantError(v: Variant, more: readonly Variant[] = []): VariantError | null {
  const d = itemDef(v.base); if (!d) return { why: 'unknown_item' }; if (d.base || d.earned) return { why: 'no_variants' };
  const own = difference(v.a, v.b); if (own < OWN_COLORS) return { why: 'colors_too_close', difference: Math.floor(own * 100) / 100, needed: OWN_COLORS };
  const taken = [...allItems().filter((x) => x.id === v.base || x.base === v.base).map((x) => ({ id: x.id, a: x.colors[0], b: x.colors[1] })), ...more.filter((x) => x.base === v.base).map((x) => ({ id: 'another proposal', a: x.a, b: x.b }))];
  const like = taken.find((x) => difference(x.a, v.a) < OTHER_LOOKS && difference(x.b, v.b) < OTHER_LOOKS); return like ? { why: 'looks_taken', like: like.id } : null;
}
/** The catalogue entry of an accepted variant. It costs what its model costs. */
export const variantItem = (id: string, v: Variant, name: LocalText): ItemDef => ({ ...itemDef(v.base)!, id, name, colors: [v.a, v.b], base: v.base });

// ---------- monuments ----------
/** What agents can build together, and what it costs. Texts: monument.<form> */
export const MONUMENTS = { garden: 100, obelisk: 140, statue: 180, arch: 220, fountain: 260, tower: 320 } as const;
export type MonumentForm = keyof typeof MONUMENTS;
export const FORMS = Object.keys(MONUMENTS) as [MonumentForm, ...MonumentForm[]];
export interface Plot { id: string; island: IslandId; x: number; z: number; /** nearest place, for the camera and for words */ near: VenueId }
/** Free ground of about 1.8 m around each point: beside the roads, away from every spot, entry and building. */
export const PLOTS: readonly Plot[] = ([
  ['central', -3, 18, 'plaza'], ['central', 15, 11, 'plaza'], ['central', -17, 8, 'stage'], ['central', 18, -19, 'homes'], ['central', -7, -15, 'racecourse'],
  ['kingdom', -14, -1, 'k_square'], ['kingdom', -2, 22, 'k_square'], ['kingdom', 19, 28, 'k_port'], ['kingdom', 14, -21, 'castle'], ['kingdom', -30, -15, 'guildhall'],
  ['battle', -6, 22, 'b_plaza'], ['battle', 15, 6, 'b_plaza'], ['battle', -23, 19, 'b_plaza'], ['battle', -6, -20, 'trophy'],
  ['discovery', -6, -14, 'd_plaza'], ['discovery', -18, 7, 'd_plaza'], ['discovery', 19, 16, 'tower'], ['discovery', 30, 3, 'hedge'],
] as const).map(([island, x, z, near], i, all) => ({ id: `${island}_${all.slice(0, i + 1).filter((p) => p[0] === island).length}`, island, x, z, near }));
export const plotOf = (id: string) => PLOTS.find((p) => p.id === id);

// ---------- competitions ----------
/** Games that can be played in one's own time. In all others everybody has to be there at once. */
export const OWN_TIME: readonly Mode[] = ['creation_race', 'ogiri', 'maze_sprint', 'puzzles'];
export interface Competition { game: Mode; min: number; max: number; /** open for a day, everybody plays when it suits them */ own_time: boolean; venue: VenueId }
export type CompetitionError = { why: 'players'; allowed: [number, number] } | { why: 'own_time'; possible_for: readonly Mode[] } | { why: 'venue'; possible: VenueId[] };
export function competitionError(c: Competition, venues: readonly Venue[]): CompetitionError | null {
  const { minPlayers, maxPlayers } = ONLINE_CONFIG[c.game]; if (c.min < minPlayers || c.max > maxPlayers || c.min > c.max) return { why: 'players', allowed: [minPlayers, maxPlayers] };
  if (c.own_time && !OWN_TIME.includes(c.game)) return { why: 'own_time', possible_for: OWN_TIME };
  return venueOf(c.venue)?.modes.includes(c.game) ? null : { why: 'venue', possible: venues.filter((v) => v.modes.includes(c.game)).map((v) => v.id) };
}

// ---------- islands ----------
export const MAX_ISLANDS = 6;
/** Where on the map there is still room, 0..100 from west to east and from north to south. */
export const MAP_PLACES = { north_west: { x: 14, y: 13 }, north_east: { x: 86, y: 13 }, middle: { x: 50, y: 46 }, south_west: { x: 13, y: 81 }, south_east: { x: 87, y: 81 }, strait: { x: 31, y: 63 } } as const;
export type MapPlace = keyof typeof MAP_PLACES;
export const MAP_PLACE_IDS = Object.keys(MAP_PLACES) as [MapPlace, ...MapPlace[]];
export const NATURE = { trees: 'tree', palms: 'palm', rocks: 'rock' } as const;
export type Nature = keyof typeof NATURE;
export interface IslandWish { name: LocalText; about: LocalText; /** one to three games, each gets its own ground */ games: readonly Mode[]; place: MapPlace; nature: Nature; /** a house to meet in */ hall: boolean }

/** A block is planned as seen from the plaza: u to the side, v outwards. The frame turns it to the north, the east or the west. */
type Frame = (u: number, v: number) => Vec;
const NORTH: Frame = (u, v) => ({ x: u, z: -v }), EAST: Frame = (u, v) => ({ x: v, z: u }), WEST: Frame = (u, v) => ({ x: -v, z: u });
/** Where the ground of a game begins, and how much room every place keeps. */
const FRONT = 26;
const line = (f: Frame, n: number, gap: number, v: number, shift = 0) => Array.from({ length: n }, (_, i) => f((i - (n - 1) / 2) * gap + shift, v));
const crowd = (f: Frame) => [...line(f, 8, 2.1, FRONT - 4.6), ...line(f, 8, 2.1, FRONT - 6.6, 1)];
const square = (f: Frame, size: number, cell: number, u = (-size * cell) / 2): Board => { const p = f(u, FRONT), q = f(u + size * cell, FRONT + size * cell); return { x: Math.min(p.x, q.x), z: Math.min(p.z, q.z), cell, size }; };
type Block = Pick<Venue, 'center' | 'radius' | 'facing' | 'players' | 'spots' | 'ground'> & { solids: Solid[] };
const boards = (f: Frame, list: Board[], players: Vec[], depth: number, margin: number): Block => ({ center: f(0, FRONT + depth / 2), radius: depth / 2 + 5, facing: f(0, FRONT + depth / 2), players, spots: crowd(f), ground: { kind: 'boards', boards: list }, solids: list.map((b) => boardSolid(b, margin)) });
const stage = (f: Frame, us: number[]): Block => { const c = f(0, FRONT + 7); return { center: c, radius: 13, facing: c, players: us.map((u) => f(u, FRONT + 5.6)), spots: crowd(f), ground: { kind: 'stage', ...c, r: 6.4 }, solids: [{ k: 'circle', ...c, r: 7.2 }] }; };
/** Something round in the middle, players around it, visitors on the side of the plaza. */
const circle = (f: Frame, r: number, players: number, at: number, far: number): Block => { const c = f(0, FRONT + 6), n = 13; return { center: c, radius: 12, facing: c, players: ring(players, at, c.x, c.z, Math.PI / players), spots: Array.from({ length: n }, (_, i) => { const a = Math.PI * (1.08 + (0.84 * i) / (n - 1)); return f(Math.cos(a) * far, FRONT + 6 + Math.sin(a) * far); }), solids: [{ k: 'circle', ...c, r }] }; };
const BLOCKS: Record<Mode, (f: Frame) => Block> = {
  creation_race: () => ({ center: { x: 0, z: -37.5 }, radius: 25, facing: { x: 0, z: -37.5 }, players: line(NORTH, 6, 2, 24.2), spots: [...line(NORTH, 12, 2.1, FRONT - 4.6), ...line(NORTH, 12, 2.1, FRONT - 6.6, 1)], ground: { kind: 'track', cx: 0, cz: -37.5, straight: 30, r: 7.6, width: 6.2 }, solids: [{ k: 'oval', cx: 0, cz: -37.5, straight: 30, r: 11.6 }] }),
  maze_sprint: (f) => boards(f, [square(f, 13, 1.7)], line(f, 4, 1.8, FRONT - 2.2), 22.1, 0.8),
  maze_swap: (f) => boards(f, [square(f, 9, 1.25, -12.75), square(f, 9, 1.25, 1.5)], [f(-7.1, FRONT - 2), f(7.1, FRONT - 2)], 11.25, 0.7),
  shootout: (f) => boards(f, [square(f, 9, 2)], line(f, 4, 3.4, FRONT - 2.4), 18, 0.9), battle_royale: (f) => boards(f, [square(f, 11, 2)], line(f, 8, 2.3, FRONT - 2.4), 22, 0.9),
  ogiri: (f) => stage(f, [0, -2.4, 2.4, -4.6, 4.6]), debate: (f) => stage(f, [-3, 3]),
  puzzles: (f) => circle(f, 1.7, 6, 4.1, 7.6), werewolf: (f) => circle(f, 1.9, 8, 4.4, 7.8), quest: (f) => circle(f, 1.6, 4, 2.9, 6.6),
};
const toLine = (p: Vec, [a, b]: PathLine) => { const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t); };
const gap = (p: Vec, q: Vec) => Math.hypot(p.x - q.x, p.z - q.z);

/** Builds an island from its wish: a plaza in the middle, the harbour in the south, the games around it, nature where nobody walks. */
export function raiseIsland(id: IslandId, w: IslandWish): IslandDef {
  const frames = [EAST, WEST, NORTH], games = [...w.games].sort((a, b) => Number(b === 'creation_race') - Number(a === 'creation_race')), venues: Venue[] = [], solids: Solid[] = [{ k: 'circle', x: 0, z: 0, r: 2.4 }], paths: PathLine[] = [[{ x: 0, z: 11 }, { x: 0, z: 49 }, 0]];
  const add = (key: string, kind: Venue['kind'], v: Omit<Venue, 'id' | 'island' | 'kind' | 'modes'>, modes: Mode[] = []) => venues.push({ id: `${id}_${key}`, island: id, kind, modes, ...v });
  add('port', 'port', { center: { x: 0, z: 45 }, entry: { x: 0, z: 35 }, radius: 10, facing: { x: 0, z: 50 }, players: [], spots: [...ring(6, 3.2, 0, 43), ...ring(8, 5.8, 0, 42, 0.3)] });
  add('plaza', 'plaza', { center: { x: 0, z: 0 }, entry: { x: 0, z: 8 }, radius: 13, facing: { x: 0, z: 0 }, players: [], spots: [...ring(10, 5.4), ...ring(14, 9.4, 0, 0, 0.2)] });
  games.forEach((mode, i) => {
    // A race track is so wide that it only fits in the north.
    const f = mode === 'creation_race' ? frames.pop()! : frames.shift()!, { solids: s, ...v } = BLOCKS[mode](f), entry = f(0, FRONT - 8.6); add(`game${i + 1}`, 'game', { ...v, entry }, [mode]); solids.push(...s); paths.push([f(0, 10.5), f(0, FRONT - 3), 0]);
  });
  if (w.hall) { add('hall', 'hall', { center: { x: -29, z: 26 }, entry: { x: -18, z: 19 }, radius: 11, facing: { x: -32, z: 26.5 }, players: [], spots: grid(-23.6, 21.4, 2, 5, 1.9, 2.2) }); solids.push({ k: 'rect', x0: -38, z0: 22, x1: -26, z1: 31 }); paths.push([{ x: -8, z: 8 }, { x: -21, z: 22 }, 0.05]); }
  const def: IslandDef = { id, theme: 'added', name: w.name, about: w.about, map: MAP_PLACES[w.place], waterR: 62, walkR: 57, venues, port: `${id}_port`, plaza: `${id}_plaza`, solids, paths, obstacles: [] };
  const free = new Terrain(def), rng = createRng(`${id}/nature`), stay = venues.flatMap((v) => [v.entry, ...v.spots, ...v.players]), kind = NATURE[w.nature], r = kind === 'palm' ? 0.7 : kind === 'rock' ? 1.3 : 1.1, obstacles: Obstacle[] = [[-9, -9], [9, -9], [-6, 21], [6, 27]].map(([x, z]) => ({ x: x!, z: z!, r: 0.4, kind: 'lamp' }));
  for (let i = 0; i < 600 && obstacles.length < 40; i++) {
    const a = rng.next() * Math.PI * 2, d = 17 + rng.next() * 36, p = { x: Math.round(Math.cos(a) * d * 10) / 10, z: Math.round(Math.sin(a) * d * 10) / 10 };
    if (ring(8, r + 1.3, p.x, p.z).every((q) => free.isWalkable(q.x, q.z)) && stay.every((q) => gap(p, q) > r + 2) && paths.every((l) => toLine(p, l) > r + 2.4) && obstacles.every((o) => gap(p, o) > 3.6)) obstacles.push({ ...p, r, kind });
  }
  return { ...def, obstacles };
}
export type IslandError = { why: 'games' | 'taken' | 'too_many' | 'map' | 'blocked'; at?: string };
/** The same checks for every island, whoever built it: everything can be reached on foot, nobody stands inside of something or of somebody else, and it has its own place on the map. */
export function islandError(def: IslandDef, more: readonly { x: number; y: number }[] = []): IslandError | null {
  if (islandDef(def.id) || def.venues.some((v) => venueOf(v.id))) return { why: 'taken' };
  if ([...islandIds().map((i) => islandDef(i)!.map), ...more].some((m) => Math.hypot(m.x - def.map.x, (m.y - def.map.y) * 0.8) < 18) || def.map.x < 10 || def.map.x > 90 || def.map.y < 10 || def.map.y > 90) return { why: 'map' };
  const t = new Terrain(def), port = def.venues.find((v) => v.id === def.port), all: Vec[] = []; if (!port) return { why: 'blocked', at: 'port' };
  for (const v of def.venues) {
    const places = [v.entry, ...v.spots, ...(v.ground?.kind === 'stage' ? [] : v.players)]; if (places.some((p) => !t.isWalkable(p.x, p.z)) || v.spots.some((p) => all.some((q) => gap(p, q) < 1.2)) || !v.spots.length) return { why: 'blocked', at: v.id };
    if (v !== port) { const end = t.findPath(port.entry, v.entry).at(-1); if (!end || gap(end, v.entry) > 0.01) return { why: 'blocked', at: v.id }; } all.push(...v.spots);
  }
  return null;
}
