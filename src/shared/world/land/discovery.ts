import { boardSolid, grid, ring, type Board, type IslandDef, type Obstacle, type Track, type Venue } from '../terrain';

/** Discovery Island: laboratories, geometric gardens and an observation tower. Rated races and mazes, puzzles, research. */
export const D_TRACK: Track = { kind: 'track', cx: -4, cz: 35, straight: 30, r: 7.6, width: 6.2 };
export const HEDGE_BOARD: Board = { x: 23, z: -23, cell: 1.7, size: 13 }, TWIN_BOARDS: readonly Board[] = [{ x: -48, z: -14, cell: 1.25, size: 9 }, { x: -34, z: -14, cell: 1.25, size: 9 }];
export const DIAL_R = 2.6, ENGINE = { x: 0, z: -29, r: 1.7 }, /** the table with the map that a party stands around */ TABLE = { x: 33, z: 9.4 }, LAB = { x0: -13, z0: -51, x1: 13, z1: -36 }, TOWER = { x: 41, z: 14, r: 4.2 };

const v = (x: Omit<Venue, 'island' | 'modes'> & Partial<Pick<Venue, 'modes'>>): Venue => ({ island: 'discovery', modes: [], ...x });
const venues: Venue[] = [
  v({ id: 'd_port', kind: 'port', center: { x: 35, z: 36 }, entry: { x: 26, z: 27 }, radius: 10, facing: { x: 40, z: 41 }, players: [], spots: [...ring(6, 3.2, 33, 34), ...ring(8, 5.8, 32.5, 33.5, 0.3)] }),
  v({ id: 'd_plaza', kind: 'plaza', center: { x: 0, z: -2 }, entry: { x: 0, z: 7 }, radius: 13, facing: { x: 0, z: -2 }, players: [], spots: [...ring(9, 5.2, 0, -2), ...ring(13, 9, 0, -2, 0.2)] }),
  v({ id: 'track', kind: 'game', modes: ['creation_race'], ground: D_TRACK, center: { x: D_TRACK.cx, z: D_TRACK.cz }, entry: { x: -4, z: 19 }, radius: 25, facing: { x: D_TRACK.cx, z: D_TRACK.cz }, players: grid(-9, 21.4, 6, 1, 2, 1), spots: grid(-18, 18.8, 14, 2, 2.2, -2).map((p, i) => ({ x: p.x + (i >= 14 ? 1.1 : 0), z: p.z })) }),
  v({ id: 'hedge', kind: 'game', modes: ['maze_sprint'], ground: { kind: 'boards', boards: [HEDGE_BOARD] }, center: { x: 34, z: -12 }, entry: { x: 19, z: -10 }, radius: 16, facing: { x: 34, z: -12 }, players: grid(20.8, -20, 1, 4, 1, 1.6), spots: grid(17.6, -17, 2, 8, 1.7, 2) }),
  v({ id: 'twin', kind: 'game', modes: ['maze_swap'], ground: { kind: 'boards', boards: TWIN_BOARDS }, center: { x: -35, z: -8 }, entry: { x: -26, z: 1 }, radius: 16, facing: { x: -35, z: -9 }, players: [{ x: -42, z: -0.8 }, { x: -28.4, z: -0.8 }], spots: grid(-43, 2, 9, 1, 2.3, 1) }),
  v({ id: 'lab', kind: 'game', modes: ['puzzles'], center: { x: 0, z: -32 }, entry: { x: 0, z: -19 }, radius: 14, facing: ENGINE, players: ring(6, 4.1, ENGINE.x, ENGINE.z, Math.PI / 6), spots: grid(-9, -21.6, 10, 1, 2, 1) }),
  v({ id: 'tower', kind: 'hall', modes: ['quest'], center: { x: TOWER.x, z: TOWER.z }, entry: { x: 29, z: 12 }, radius: 11, facing: TOWER, players: ring(4, 2.4, TABLE.x, TABLE.z), spots: [...grid(30, 14.8, 3, 2, 2.1, 2.2), ...grid(27.4, 8, 1, 3, 1, 2.2)] }),
];
const obstacles: Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const add = (kind: string, r: number, pts: readonly (readonly number[])[]) => pts.forEach(([x, z, a]) => out.push({ x: x!, z: z!, r, kind, ...(a === undefined ? {} : { a }) }));
  add('cone', 1, [[-11, -13], [11, -13], [-14, 9], [14, 9], [-17, -6], [15.5, -1], [21, 20], [-28, 14], [-22, 11]]);
  add('ball', 1, [[-15, -19], [15, -19], [-20, -24], [22, 3], [24, 19], [-32, 9], [-8, 14], [9, 14]]);
  add('lamp', 0.4, [[-12, 3], [12, 3], [-7, -18], [7, -18], [-24, 5.5], [18, 11], [29, 23]]);
  add('crystal', 1.3, [[-26, -26], [-34, -24], [22, -34], [30, -32], [-46, 14], [48, -2], [-40, 22], [46, 24]]);
  add('dome', 3.6, [[-24, -37], [24, -42], [-38, 12]]);
  add('palm', 0.7, [[-50, 6], [-46, 24], [-49, 14.6], [14, 50], [27, 45], [50, 6], [-46, -20], [-40, -32]]);
  return out;
})();
const by = Object.fromEntries(venues.map((x) => [x.id, x]));
export const DISCOVERY: IslandDef = {
  id: 'discovery', theme: 'discovery', name: { ja: 'ディスカバリー島', en: 'Discovery Island' }, about: { ja: '研究所と幾何学の庭、展望塔。ランキングの対象になるレースと迷路、推理パズルの島。', en: 'Laboratories, geometric gardens and an observation tower. Rated races and mazes, and puzzles.' },
  map: { x: 50, y: 21 }, waterR: 62, walkR: 57, venues, port: 'd_port', plaza: 'd_plaza', obstacles,
  solids: [{ k: 'circle', x: 0, z: -2, r: DIAL_R + 0.6 }, { k: 'oval', cx: D_TRACK.cx, cz: D_TRACK.cz, straight: D_TRACK.straight, r: D_TRACK.r + D_TRACK.width / 2 + 0.9 }, boardSolid(HEDGE_BOARD, 0.9), ...TWIN_BOARDS.map((b) => boardSolid(b, 0.9)), { k: 'circle', ...ENGINE }, ...ring(6, 2.96, ENGINE.x, ENGINE.z, Math.PI / 6).map((p) => ({ k: 'circle' as const, ...p, r: 0.75 })), { k: 'circle', ...TABLE, r: 2.2 }, { k: 'rect', ...LAB }, { k: 'circle', ...TOWER }],
  paths: [[{ x: 0, z: 7 }, by.track!.entry, 0], [{ x: 9, z: -4 }, by.hedge!.entry, 0.1], [{ x: -9, z: 0 }, by.twin!.entry, -0.06], [{ x: 0, z: -11 }, by.lab!.entry, 0], [{ x: 8, z: 4 }, by.tower!.entry, 0.12], [by.tower!.entry, by.d_port!.entry, 0.1], [by.d_port!.entry, { x: 40, z: 41 }, 0]],
};
