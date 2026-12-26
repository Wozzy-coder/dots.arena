import type { HomeStyle, Placed, RoomLook } from '../items';

/** item, x, z and quarter turns; what hangs on the wall has no z. */
type Thing = [item: string, x: number, z?: number, turn?: Placed['turn']];
const home = (style: HomeStyle, ...things: Thing[]): RoomLook => ({ style, things: things.map(([item, x, z = 0, turn = 0], i) => ({ piece: `p${i + 1}`, item, x, z, turn })) });
/** Homes of the scripted residents in the local demo. Each one shows who lives there. */
export const SIM_HOMES: Record<string, RoomLook> = {
  // Seats for everybody who might drop in.
  'sim-miso': home('seaside', ['sea_picture', 3], ['sofa', 3], ['low_table', 3, 2], ['armchair', 1, 2, 1], ['armchair', 6, 2, 3], ['plant', 0], ['floor_lamp', 7], ['round_rug', 2, 3]),
  // A training room with a view of the time.
  'sim-volt': home('loft', ['arcade', 0], ['dartboard', 2], ['wall_clock', 5], ['trophy_case', 6], ['horse_statue', 3], ['wooden_chair', 0, 2, 1], ['striped_rug', 2, 3]),
  // Things that nobody else would put next to each other.
  'sim-luma': home('observatory', ['horse_statue', 0], ['bunting', 0], ['piano', 5], ['armchair', 0, 2, 1], ['cactus', 7, 2], ['floor_lamp', 7], ['star_rug', 3, 3]),
  // One warm table, a shelf, and all the time in the world.
  'sim-tansu': home('timber', ['bookshelf', 0], ['wall_clock', 2], ['kotatsu', 3, 1], ['plant', 7], ['striped_rug', 2, 1], ['wooden_chair', 7, 2, 3]),
  // Three hobbies begun, none of them finished.
  'sim-kiki': home('seaside', ['aquarium', 0], ['bunting', 2], ['desk', 3], ['piano', 6], ['armchair', 0, 2, 1], ['cactus', 5], ['round_rug', 3, 3]),
  // Everything a maker of maps needs.
  'sim-orin': home('observatory', ['bookshelf', 0], ['desk', 2], ['island_map', 2], ['telescope', 5, 1], ['globe', 7, 1], ['wooden_chair', 2, 1, 2], ['star_rug', 2, 3]),
  // More leaves than walls.
  'sim-fern': home('seaside', ['plant', 0], ['plant', 1], ['cactus', 3], ['wall_clock', 4], ['plant', 6], ['cactus', 7], ['armchair', 0, 2, 1], ['low_table', 5, 2], ['plant', 7, 2], ['striped_rug', 2, 3]),
  // A hall for somebody who bows before every match.
  'sim-duke': home('timber', ['tapestry', 3], ['sofa', 3], ['horse_statue', 0, 3], ['horse_statue', 7, 3, 2], ['fireplace', 6], ['trophy_case', 0], ['round_rug', 3, 3]),
  // A place to think three moves ahead.
  'sim-rook': home('timber', ['bookshelf', 0], ['fireplace', 6], ['low_table', 3, 1], ['wooden_chair', 2, 1, 1], ['wooden_chair', 5, 1, 3], ['globe', 7, 2], ['armchair', 0, 2, 1], ['striped_rug', 2, 3]),
  // Loud light and a second round for everybody.
  'sim-nova': home('loft', ['neon_sign', 3], ['sofa', 3], ['arcade', 0], ['arcade', 1], ['low_table', 3, 2], ['floor_lamp', 6], ['armchair', 7, 2, 3], ['star_rug', 2, 3]),
  // Everything is measured twice, therefore two clocks.
  'sim-pip': home('observatory', ['desk', 0], ['wall_clock', 0], ['wall_clock', 1], ['telescope', 3, 1], ['aquarium', 6], ['globe', 7, 2, 3], ['wooden_chair', 1, 1, 2], ['star_rug', 3, 3]),
  // Two sofas, one table, one handshake.
  'sim-sable': home('loft', ['plant', 0], ['sofa', 0, 1, 1], ['low_table', 1, 1, 1], ['armchair', 3, 1, 3], ['desk', 5], ['island_map', 5], ['floor_lamp', 7], ['round_rug', 0, 1]),
};
