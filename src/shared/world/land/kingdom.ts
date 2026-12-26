import { grid, ring, type IslandDef, type Obstacle, type Venue } from '../terrain';

/** Kingdom Island: a medieval village under a castle. Hidden roles by the fire, debates at the moot, quests, guilds and kingdoms. */
export const FIRE = { x: -31, z: 6 }, MOOT = { x: 36, z: 4, r: 6 }, WELL_R = 2.2, CAMP = { x: -21, z: 33 };
export const TAVERN = { x0: -47, z0: -3, x1: -39, z1: 10 }, CASTLE = { x0: -15, z0: -51, x1: 15, z1: -28 }, GUILDHALL = { x0: -35, z0: -34, x1: -22, z1: -25 }, MILL = { x: 35, z: -27, r: 4 };

const v = (x: Omit<Venue, 'island' | 'modes'> & Partial<Pick<Venue, 'modes'>>): Venue => ({ island: 'kingdom', modes: [], ...x });
const venues: Venue[] = [
  v({ id: 'k_port', kind: 'port', center: { x: 21, z: 42 }, entry: { x: 14, z: 34 }, radius: 10, facing: { x: 24, z: 48 }, players: [], spots: [...ring(6, 3.2, 19, 40), ...ring(7, 5.8, 19, 39, 0.3)] }),
  v({ id: 'k_square', kind: 'plaza', center: { x: 0, z: 4 }, entry: { x: 0, z: 13 }, radius: 13, facing: { x: 0, z: 4 }, players: [], spots: [...ring(9, 5, 0, 4), ...ring(13, 9, 0, 4, 0.2)] }),
  v({ id: 'tavern', kind: 'game', modes: ['werewolf'], center: { x: -33, z: 5 }, entry: { x: -20, z: 6 }, radius: 13, facing: FIRE, players: ring(8, 4.4, FIRE.x, FIRE.z, Math.PI / 8), spots: ring(26, 7.6, FIRE.x, FIRE.z, -Math.PI * 0.62).slice(0, 16) }),
  v({ id: 'moot', kind: 'game', modes: ['debate'], ground: { kind: 'stage', x: MOOT.x, z: MOOT.z, r: MOOT.r }, center: { x: MOOT.x, z: MOOT.z }, entry: { x: 21, z: 5 }, radius: 13, facing: MOOT, players: [{ x: 34.6, z: 0.4 }, { x: 34.6, z: 7.6 }], spots: grid(23, -2.6, 3, 6, 2, 2.6) }),
  v({ id: 'castle', kind: 'hall', center: { x: 0, z: -34 }, entry: { x: 0, z: -18 }, radius: 17, facing: { x: 0, z: -36 }, players: [], spots: grid(-9, -24.6, 10, 2, 2, 2.4) }),
  v({ id: 'guildhall', kind: 'hall', center: { x: -28, z: -27 }, entry: { x: -18, z: -16 }, radius: 11, facing: { x: -28, z: -28 }, players: [], spots: grid(-33, -22.6, 6, 2, 2, 2.2) }),
  v({ id: 'camp', kind: 'game', modes: ['quest'], center: { x: CAMP.x, z: CAMP.z }, entry: { x: -12, z: 25 }, radius: 11, facing: CAMP, players: ring(4, 2.9, CAMP.x, CAMP.z, 0.4), spots: ring(18, 6.4, CAMP.x, CAMP.z, -1.4).slice(0, 11) }),
];
const obstacles: Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const add = (kind: string, r: number, pts: readonly (readonly number[])[]) => pts.forEach(([x, z, a]) => out.push({ x: x!, z: z!, r, kind, ...(a === undefined ? {} : { a }) }));
  add('oak', 1.2, [[-44, 20], [-38, 24], [-46, 14], [-34, 41], [-40, 34], [-30, 45], [-12, 45], [-5, 38], [-34, 18], [-8, 31], [-44, 27], [-23, 47], [-12, 38]]);
  add('pine', 1, [[-42, -18], [-46, -10], [-40, -28], [-20, -40], [-26, -42], [-33, -40], [22, -38], [27, -44], [20, -46], [44, -18], [46, -8], [48, 14], [42, 22], [44, 30], [36, 35], [-50, 2]]);
  add('house', 3.4, [[13.5, 17.5, -2.4], [-13, 17.5, 2.4], [14, -11, -0.8], [-14, -9.5, 0.8], [25, 19, -1.9], [6, 27.5, 3.1]]);
  add('lamp', 0.4, [[-9.5, -4], [9.5, -4], [-9.5, 12.5], [9.5, 12.5], [-6, -16], [6, -16], [18, 9], [-17, 9], [9, 32]]);
  add('rock', 1.3, [[30, 42], [46, -26], [-48, -16], [2, 47], [40, 14]]);
  add('barrel', 0.7, [[-37, -5], [-36, 13], [17, -2.5], [27, 32]]);
  return out;
})();
const by = Object.fromEntries(venues.map((x) => [x.id, x]));
export const KINGDOM: IslandDef = {
  id: 'kingdom', theme: 'kingdom', name: { ja: 'キングダム島', en: 'Kingdom Island' }, about: { ja: '城と村、酒場のたき火。人狼、ディベート、協力クエスト、ギルドと王国の島。', en: 'A castle, a village and a tavern fire. Hidden roles, debates, shared quests, guilds and kingdoms.' },
  map: { x: 21, y: 30 }, waterR: 62, walkR: 57, venues, port: 'k_port', plaza: 'k_square', obstacles,
  solids: [{ k: 'circle', x: 0, z: 4, r: WELL_R + 0.5 }, { k: 'circle', ...FIRE, r: 1.9 }, { k: 'circle', x: MOOT.x, z: MOOT.z, r: MOOT.r + 0.7 }, { k: 'circle', ...CAMP, r: 1.6 }, { k: 'circle', ...MILL }, { k: 'rect', ...TAVERN }, { k: 'rect', ...CASTLE }, { k: 'rect', ...GUILDHALL }],
  paths: [[{ x: -9, z: 5 }, by.tavern!.entry, 0.08], [{ x: 9, z: 5 }, by.moot!.entry, -0.08], [{ x: 0, z: -5 }, { x: 0, z: -27 }, 0], [{ x: -5, z: -4 }, { x: -28, z: -22 }, 0.14], [{ x: 4, z: 12 }, by.k_port!.entry, 0.16], [by.k_port!.entry, { x: 23, z: 48 }, 0.08], [{ x: -4, z: 12 }, by.camp!.entry, -0.12], [by.camp!.entry, CAMP, 0.05], [{ x: 6, z: -4 }, { x: 31, z: -24 }, -0.14]],
};
