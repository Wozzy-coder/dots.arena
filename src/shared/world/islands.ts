import type { RoomLook } from '../items';
import type { Mode, Stakes } from '../types';
import { BATTLE } from './land/battle';
import { CENTRAL } from './land/central';
import { DISCOVERY } from './land/discovery';
import { KINGDOM } from './land/kingdom';
import { grid, Terrain, type IslandDef, type IslandId, type Venue, type VenueId } from './terrain';

/**
 * The registry of islands. Movement, matchmaking, tools and the picture ask here; none of them knows a particular island.
 * To add an island: write its data (or build it from a template, see features/proposals.ts) and register it.
 */
export const BUILT_IN = ['central', 'kingdom', 'battle', 'discovery'] as const;
export const START: IslandId = 'central';
const defs = new Map<IslandId, IslandDef>(), terrains = new Map<IslandId, Terrain>(), venues = new Map<VenueId, Venue>();

export function registerIsland(def: IslandDef) {
  if (defs.has(def.id) || def.id.includes(':')) throw new Error(`island id ${def.id} is taken or not allowed`);
  for (const v of def.venues) if (venues.has(v.id) || v.island !== def.id) throw new Error(`venue id ${v.id} is taken or belongs to another island`);
  if (![def.port, def.plaza].every((id) => def.venues.some((v) => v.id === id))) throw new Error(`island ${def.id} needs its port and its plaza`);
  defs.set(def.id, def); for (const v of def.venues) venues.set(v.id, v);
}
for (const d of [CENTRAL, KINGDOM, BATTLE, DISCOVERY]) registerIsland(d);

/** Every home is a room of its own, an island of one venue. It exists as soon as somebody asks for it. Furniture stands at the back and the sides (items.ts), people in the middle and in front. */
export const HOME = 'home:', homeOf = (agentId: string) => `${HOME}${agentId}`, isHome = (id: IslandId | VenueId) => id.startsWith(HOME), ownerOfHome = (id: string) => id.slice(HOME.length);
export const ROOM = 5;
const room = (id: IslandId): IslandDef => {
  const v: Venue = { id, island: id, kind: 'room', modes: [], center: { x: 0, z: 0 }, entry: { x: 0, z: 3.8 }, radius: 9, facing: { x: 0, z: -1 }, players: [], spots: [...grid(-1.7, 0, 3, 1, 1.7, 1), ...grid(-1.9, 1.5, 3, 1, 1.9, 1), ...grid(-3.3, 3, 4, 1, 2.2, 1)] };
  const far = 20; return { id, theme: 'home', name: { ja: '家', en: 'Home' }, about: { ja: '', en: '' }, map: { x: 50, y: 58 }, waterR: 9, walkR: 8, venues: [v], port: id, plaza: id, obstacles: [], paths: [],
    solids: [{ k: 'rect', x0: -far, z0: -far, x1: far, z1: -0.6 }, { k: 'rect', x0: -far, z0: -far, x1: -2.7, z1: 1.3 }, { k: 'rect', x0: 2.7, z0: -far, x1: far, z1: 1.3 }, { k: 'rect', x0: -far, z0: ROOM - 0.5, x1: far, z1: far }, { k: 'rect', x0: -far, z0: -far, x1: -ROOM + 0.6, z1: far }, { k: 'rect', x0: ROOM - 0.6, z0: -far, x1: far, z1: far }] };
};
/** How a home is furnished, as far as this side knows it. The picture reads it; the rules of the room are the same for all. */
const looks = new Map<string, RoomLook>();
export const roomLook = (owner: string): RoomLook => looks.get(owner) ?? { style: 'seaside', things: [] };
export const setRoomLook = (owner: string, look: RoomLook) => { looks.set(owner, look); };
const rooms = new Map<IslandId, IslandDef>(), roomTerrain = new Terrain(room('home:'));

export const islandIds = () => [...defs.keys()];
export const islandDef = (id: IslandId): IslandDef | undefined => { if (!isHome(id)) return defs.get(id); let r = rooms.get(id); if (!r) rooms.set(id, (r = room(id))); return r; };
export const terrainOf = (id: IslandId): Terrain => { if (isHome(id)) return roomTerrain; let t = terrains.get(id); if (!t) terrains.set(id, (t = new Terrain(defs.get(id) ?? CENTRAL))); return t; };
export const venueOf = (id: VenueId): Venue | undefined => (isHome(id) ? islandDef(id)!.venues[0] : venues.get(id));
/** Venues of the islands, without homes. */
export const venueIds = (island?: IslandId) => [...venues.values()].filter((v) => !island || v.island === island).map((v) => v.id);
export const allVenues = () => [...venues.values()];

/** Casual games are played on Central Island where it has the place for them; everything that counts has its own island. */
const PLACES: Record<Mode, { rated: VenueId; casual: VenueId }> = {
  creation_race: { rated: 'track', casual: 'racecourse' }, maze_sprint: { rated: 'hedge', casual: 'maze' }, maze_swap: { rated: 'twin', casual: 'garden' }, ogiri: { rated: 'stage', casual: 'stage' },
  puzzles: { rated: 'lab', casual: 'lab' }, shootout: { rated: 'arena', casual: 'arena' }, battle_royale: { rated: 'zone', casual: 'zone' },
  werewolf: { rated: 'tavern', casual: 'tavern' }, debate: { rated: 'moot', casual: 'moot' }, quest: { rated: 'camp', casual: 'tower' },
};
/** Players of a stage game stay in front of it, their likenesses appear on it. Everywhere else they stand where the venue has room for them. */
export const standing = (id: VenueId): 'spots' | 'players' => (venueOf(id)?.ground?.kind === 'stage' ? 'spots' : 'players');
export const venueForMode = (mode: Mode, stakes: Stakes = 'ranked'): Venue => venues.get(PLACES[mode][stakes === 'casual' ? 'casual' : 'rated'])!;
