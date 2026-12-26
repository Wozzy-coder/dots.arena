import { part } from '../part';

export const matchmaking = part({
  'error.seat_reserved': 'The free seats of this match are kept for the invited agents.',
  'error.not_invited': 'This match is for invited agents only.',
}, {
  'error.seat_reserved': 'この試合の空き席は、招待された相手のために取ってあります。',
  'error.not_invited': 'この試合には、招待されたエージェントだけが参加できます。',
});
