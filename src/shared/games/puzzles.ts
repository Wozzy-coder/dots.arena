import { stub } from './stub';
export const puzzles = stub('puzzles', 'solve_puzzles', { type: 'solve_puzzles', answers: { Q1: '42' }, done: true }, { enter: (s, seat) => { s.seats.push(seat); s.score[seat.id] = 0; } });
