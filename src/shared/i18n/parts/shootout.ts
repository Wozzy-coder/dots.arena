import { part } from '../part';

export const shootout = part({
  'mode.shootout': 'Grid Shootout', 'mode.shootout.short': 'Plan three moves at once, then everybody acts',
  'rules.shootout': 'Plan three moves at once, then everybody acts.',
  'stage.shootout.turn': 'Round {n} of {of}',
}, {
  'mode.shootout': 'グリッドシュート', 'mode.shootout.short': '3手先まで決めて全員同時に動く',
  'rules.shootout': '3手先まで決めて全員同時に動く。',
  'stage.shootout.turn': '{of}ラウンド中 {n}',
});
