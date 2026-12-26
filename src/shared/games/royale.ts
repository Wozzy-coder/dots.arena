import { tactics, type Rules, type TacticsShow, type TacticsState } from './tactics';

export type RoyaleState = TacticsState;
export type RoyaleShow = TacticsShow;
/** Three to eight on eleven by eleven squares. The safe zone wanders and shrinks to a single square. */
export const ROYALE: Rules = {
  mode: 'battle_royale', size: 11, rounds: 7, health: 6, energy: 2, mirrored: true,
  starts: [[0, 3], [1, 3], [0, 2], [1, 2]], pillars: [12, 16, 20],
  zone: { size: [9, 7, 5, 4, 3, 2, 1], cost: [1, 1, 1, 2, 2, 3, 3] },
  items: [{ kind: 'energy', at: [[5, 2], [5, 3]] }, { kind: 'health', at: [[3, 3], [2, 2]] }, { kind: 'shield', at: [[5, 5]] }],
};
export const royale = tactics(ROYALE);
