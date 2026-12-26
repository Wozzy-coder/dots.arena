import { boardSolid, grid, ring, type Board, type IslandDef, type Obstacle, type Venue } from '../terrain';

/** Battle Island: a futuristic sports district. Turn-based shooting, battle royale, team matches and tournaments. */
export const ARENA_BOARD: Board = { x: -41, z: -11, cell: 2, size: 9 }, ZONE_BOARD: Board = { x: 19, z: -21, cell: 2, size: 11 };
export const PYLON_R = 2.4, DOME = { x0: -16, z0: -49, x1: 16, z1: -30 }, LOUNGE = { x0: 24, z0: 26, x1: 37, z1: 36 }, COURT = { x0: -38, z0: 22, x1: -22, z1: 36 };

const v = (x: Omit<Venue, 'island' | 'modes'> & Partial<Pick<Venue, 'modes'>>): Venue => ({ island: 'battle', modes: [], ...x });
const venues: Venue[] = [
  v({ id: 'b_port', kind: 'port', center: { x: 0, z: 45 }, entry: { x: 0, z: 35 }, radius: 10, facing: { x: 0, z: 50 }, players: [], spots: [...ring(6, 3.2, 0, 43), ...ring(8, 5.8, 0, 42, 0.3)] }),
  v({ id: 'b_plaza', kind: 'plaza', center: { x: 0, z: 8 }, entry: { x: 0, z: 18 }, radius: 13, facing: { x: 0, z: 8 }, players: [], spots: [...ring(9, 5.2, 0, 8), ...ring(13, 9.2, 0, 8, 0.2)] }),
  v({ id: 'arena', kind: 'game', modes: ['shootout'], ground: { kind: 'boards', boards: [ARENA_BOARD] }, center: { x: -32, z: -2 }, entry: { x: -18, z: -1 }, radius: 15, facing: { x: -32, z: -2 }, players: grid(-21, -8, 1, 4, 1, 3.6), spots: grid(-18.6, -8.4, 2, 8, 2, 2.2) }),
  v({ id: 'zone', kind: 'game', modes: ['battle_royale'], ground: { kind: 'boards', boards: [ZONE_BOARD] }, center: { x: 30, z: -10 }, entry: { x: 15, z: -6 }, radius: 17, facing: { x: 30, z: -10 }, players: grid(17.2, -19, 1, 8, 1, 2.2), spots: [...grid(14.6, -17, 1, 8, 1, 2.2), ...grid(21, 3.4, 9, 2, 2.2, 2.2)] }),
  v({ id: 'trophy', kind: 'hall', center: { x: 0, z: -34 }, entry: { x: 0, z: -20 }, radius: 17, facing: { x: 0, z: -36 }, players: [], spots: grid(-10, -26.6, 11, 2, 2, 2.6) }),
  v({ id: 'lounge', kind: 'hall', center: { x: 27, z: 27 }, entry: { x: 16, z: 22 }, radius: 12, facing: { x: 30, z: 30 }, players: [], spots: [...grid(20.4, 22, 1, 6, 1, 2.3), ...grid(23.4, 23.4, 6, 1, 2.3, 1)] }),
];
const obstacles: Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const add = (kind: string, r: number, pts: readonly (readonly number[])[]) => pts.forEach(([x, z, a]) => out.push({ x: x!, z: z!, r, kind, ...(a === undefined ? {} : { a }) }));
  add('tower', 3.2, [[-24, -26], [26, -33], [-43, 15], [46, 8]]);
  add('planter', 1.2, [[-9, -13], [9, -13], [-12, 21], [12, 21], [-16, 12], [10.5, 30], [-10.5, 30], [40, 17]]);
  add('light', 0.4, [[-12, -3], [12, -3], [-7, 28], [7, 28], [-17, -20], [17, -24], [-20, 16], [20, 15]]);
  add('block', 1.5, [[-35, -30, 0.4], [-31, -36, 0.9], [36, -28, 0.2], [44, -20, 0.7], [47, 20, 1.1], [-47, 26, 0.3], [-14, 38, 0.6], [15, 41, 0.2], [42, 27, 0.5]]);
  add('palm', 0.7, [[-46, -18], [-50, 2], [-26, 45], [26, 46], [50, -6], [-49, 9], [-34, 42]]);
  return out;
})();
const by = Object.fromEntries(venues.map((x) => [x.id, x]));
export const BATTLE: IslandDef = {
  id: 'battle', theme: 'battle', name: { ja: 'バトル島', en: 'Battle Island' }, about: { ja: '光る看板と大型スクリーンの近未来スポーツ街。シューティング、バトルロイヤル、チーム戦、大会の島。', en: 'A near-future sports district of bright signs and big screens. Shooting, battle royale, team matches and tournaments.' },
  map: { x: 80, y: 32 }, waterR: 62, walkR: 57, venues, port: 'b_port', plaza: 'b_plaza', obstacles,
  solids: [{ k: 'circle', x: 0, z: 8, r: PYLON_R + 0.6 }, boardSolid(ARENA_BOARD, 0.9), boardSolid(ZONE_BOARD, 0.9), { k: 'rect', ...DOME }, { k: 'rect', ...LOUNGE }, { k: 'rect', ...COURT }],
  paths: [[{ x: -9, z: 5 }, by.arena!.entry, 0.06], [{ x: 9, z: 4 }, by.zone!.entry, -0.06], [{ x: 0, z: -2 }, { x: 0, z: -28 }, 0], [{ x: 0, z: 18 }, { x: 0, z: 49 }, 0], [{ x: 7, z: 15 }, by.lounge!.entry, 0.08], [{ x: -8, z: 15 }, { x: -20, z: 24 }, -0.08]],
};
