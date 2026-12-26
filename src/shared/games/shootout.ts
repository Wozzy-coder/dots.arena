import { tactics, type Rules, type TacticsShow, type TacticsState } from './tactics';

export type ShootoutState = TacticsState;
export type ShootoutShow = TacticsShow;
/** Two to four on nine by nine squares, everybody for themselves or in teams. The open centre gives points, so nobody only hides. */
export const SHOOTOUT: Rules = {
  mode: 'shootout', size: 9, rounds: 6, health: 7, energy: 3, mirrored: false,
  starts: [[1, 1], [0, 2], [2, 0], [1, 2], [2, 1], [0, 1], [1, 0]], pillars: [12, 16],
  centre: { box: [3, 3, 5, 5], points: 2 },
};
export const shootout = tactics(SHOOTOUT);
