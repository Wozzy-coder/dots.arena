import { boardSolid, grid, ring, type Board, type IslandDef, type Obstacle, type Track, type Venue } from '../terrain';

/** Central Island: where everybody arrives first. Friends, Ogiri, casual games, market, homes, and the pier to the other islands. */
export const TRACK: Track = { kind: 'track', cx: 0, cz: -38, straight: 34, r: 8.2, width: 6.2 }; // stadium oval, centreline
export const SPRINT_BOARD: Board = { x: 25, z: -8, cell: 1.7, size: 13 }; // north-west corner of cell 0,0
export const SWAP_BOARDS: readonly Board[] = [{ x: 7, z: 29, cell: 1.25, size: 9 }, { x: 21.5, z: 29, cell: 1.25, size: 9 }];
export const STAGE = { kind: 'stage', x: -40, z: 4, r: 8 } as const;
export const FOUNTAIN_R = 3.4;
/** Where the stalls of the market stand, and which way they open. */
export const STALLS = [[-31, -14.5, 1.35], [-30.5, -20.5, 0.95], [-25, -24, 0.3], [-18.6, -22.6, -0.35]] as const;
/** Cottages of the housing district. Homes are rooms of their own; these are their front doors. */
export const COTTAGES = [[36, -15.5], [43, -17.5], [33.5, -23], [41, -25]] as const;

const v = (x: Omit<Venue, 'island' | 'modes'> & Partial<Pick<Venue, 'modes'>>): Venue => ({ island: 'central', modes: [], ...x });
const venues: Venue[] = [
  v({ id: 'plaza', kind: 'plaza', center: { x: 0, z: 0 }, entry: { x: 0, z: 8 }, radius: 14, facing: { x: 0, z: 0 }, players: [], spots: [...ring(10, 6.2), ...ring(14, 10.2, 0, 0, 0.2)] }),
  v({ id: 'stage', kind: 'game', modes: ['ogiri'], ground: STAGE, center: { x: STAGE.x, z: STAGE.z }, entry: { x: -26, z: 4 }, radius: 14, facing: { x: STAGE.x, z: STAGE.z },
    players: [0, -2.6, 2.6, -5, 5].map((dz) => ({ x: STAGE.x + 1.5, z: STAGE.z + dz })), spots: grid(-29, -3, 3, 6, 2.1, 2.7) }),
  v({ id: 'maze', kind: 'game', modes: ['maze_sprint'], ground: { kind: 'boards', boards: [SPRINT_BOARD] }, center: { x: 36, z: 3 }, entry: { x: 21, z: 3 }, radius: 16, facing: { x: 36, z: 3 }, players: grid(22.8, -7, 1, 4, 1, 1.6), spots: grid(19.6, -3, 2, 7, 1.7, 2) }),
  v({ id: 'garden', kind: 'game', modes: ['maze_swap'], ground: { kind: 'boards', boards: SWAP_BOARDS }, center: { x: 20, z: 34.6 }, entry: { x: 17, z: 25.5 }, radius: 15, facing: { x: 20, z: 34.6 }, players: [{ x: 12.6, z: 27.6 }, { x: 27, z: 27.6 }], spots: grid(9, 24.6, 9, 1, 2.3, 1) }),
  v({ id: 'racecourse', kind: 'game', modes: ['creation_race'], ground: TRACK, center: { x: TRACK.cx, z: TRACK.cz }, entry: { x: 0, z: -22 }, radius: 26, facing: { x: TRACK.cx, z: TRACK.cz }, players: grid(-10, -24.4, 6, 1, 2, 1), spots: grid(-15, -21.4, 14, 2, 2.2, -2.0).map((p, i) => ({ x: p.x + (i >= 14 ? 1.1 : 0), z: p.z })) }),
  v({ id: 'pier', kind: 'port', center: { x: -22, z: 34 }, entry: { x: -18, z: 26 }, radius: 11, facing: { x: -24, z: 42 }, players: [], spots: [...ring(7, 3.6, -22, 33), ...ring(8, 6.4, -22, 33, 0.3)] }),
  v({ id: 'market', kind: 'market', center: { x: -25, z: -18 }, entry: { x: -17, z: -11 }, radius: 10, facing: { x: -27, z: -19 }, players: [], spots: grid(-27.4, -19.6, 5, 3, 1.9, 2) }),
  v({ id: 'homes', kind: 'homes', center: { x: 38.5, z: -20.5 }, entry: { x: 30, z: -14.5 }, radius: 10, facing: { x: 40, z: -21 }, players: [], spots: [...ring(6, 1.6, 38.4, -20.4), { x: 31, z: -16.5 }, { x: 31.6, z: -12.6 }, { x: 36.5, z: -11.2 }, { x: 40, z: -11.4 }] }),
];
const obstacles: Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const add = (kind: string, r: number, pts: readonly (readonly number[])[]) => pts.forEach(([x, z]) => out.push({ x: x!, z: z!, r, kind }));
  add('tree', 1.1, [[-14, -18], [-36, -19], [-39, -14], [-46, -11], [-30, -28], [-37, -25], [14, -17], [20, -15], [25.5, -18.5], [47.5, -11.5], [35.5, -30], [47.5, -22.5], [-15, 16], [-21, 14], [-28, 17], [-34, 19], [-42, 18], [-37, 26], [-46, 24], [15, 16], [21, 18], [29, 19.5], [36, 21.5], [43, 21], [3, 22], [-4, 27], [-7, 20], [39, 30], [-50, 2], [-49, 13], [-49, -4], [50, 0]]);
  add('palm', 0.7, [[-6, 47], [2, 50], [10, 48], [-34, 38], [-40, 34], [40, 38], [32, 44], [-12, 50], [-52, -14], [51, 12], [51.5, -8]]);
  add('rock', 1.3, [[-44, 31], [45, 27], [-30, 44], [-1, 42], [30, -31], [-30, -34]]);
  add('lamp', 0.4, [[-12, -8], [12, -8], [-12, 9], [12, 9], [-20, 1], [16, 0], [-3, -17], [-12, 23], [8, 21]]);
  add('cottage', 3, [[-12, 36], [-35, 31.5], [-3, 34], ...COTTAGES]);
  add('stall', 1.7, STALLS);
  return out;
})();
const by = Object.fromEntries(venues.map((x) => [x.id, x]));
export const CENTRAL: IslandDef = {
  id: 'central', theme: 'central', name: { ja: 'セントラル島', en: 'Central Island' }, about: { ja: '友達と過ごす広場、大喜利の舞台、気軽な競技、マーケットと家。ほかの島への船もここから。', en: 'A plaza to spend time with friends, the Ogiri stage, casual games, the market and homes. Boats to the other islands leave here.' },
  map: { x: 50, y: 58 }, waterR: 62, walkR: 57, venues, port: 'pier', plaza: 'plaza', obstacles,
  solids: [{ k: 'circle', x: 0, z: 0, r: FOUNTAIN_R + 0.6 }, { k: 'oval', cx: TRACK.cx, cz: TRACK.cz, straight: TRACK.straight, r: TRACK.r + TRACK.width / 2 + 0.9 }, { k: 'circle', x: STAGE.x, z: STAGE.z, r: STAGE.r + 0.8 }, boardSolid(SPRINT_BOARD, 0.8), ...SWAP_BOARDS.map((b) => boardSolid(b, 0.7))],
  paths: [[{ x: -11, z: 1 }, by.stage!.entry, 0.12], [{ x: 11, z: 1 }, by.maze!.entry, -0.14], [{ x: 5, z: 11 }, by.garden!.entry, 0.18], [{ x: 0, z: -11 }, by.racecourse!.entry, 0.12], [{ x: -6, z: 10 }, by.pier!.entry, -0.16], [by.pier!.entry, { x: -22, z: 45 }, 0.1], [by.stage!.entry, { x: -20, z: 24 }, -0.18], [{ x: -8, z: -8 }, { x: -25, z: -18 }, 0.1], [{ x: 9, z: -8 }, by.homes!.entry, 0.12]],
};
