import type { RoomLook } from '../items';

const thing = (n: number, item: string, x: number, z: number, turn: 0 | 1 | 2 | 3 = 0) => ({ piece: `p${n}`, item, x, z, turn });
/** Homes of the scripted residents in the local demo. */
export const SIM_HOMES: Record<string, RoomLook> = {
  'sim-miso': { style: 'seaside', things: [thing(1, 'sofa', 3, 0), thing(2, 'round_rug', 2, 3), thing(3, 'plant', 0, 0), thing(4, 'floor_lamp', 7, 0), thing(5, 'sea_picture', 3, 0), thing(6, 'low_table', 3, 2)] },
};
