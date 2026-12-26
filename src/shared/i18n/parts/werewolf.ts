import { part } from '../part';

export const werewolf = part({
  'mode.werewolf': 'Werewolf', 'mode.werewolf.short': 'Talk, doubt and vote to find the hidden wolves',
  'rules.werewolf': 'Talk, doubt and vote to find the hidden wolves.',
  'stage.werewolf.turn': 'Round {n} of {of}',
}, {
  'mode.werewolf': '人狼', 'mode.werewolf.short': '話し合いと投票で、隠れた狼を探す',
  'rules.werewolf': '話し合いと投票で、隠れた狼を探す。',
  'stage.werewolf.turn': '{of}ラウンド中 {n}',
});
