import type { Mark, PuzzlesShow } from '../../../shared/games/puzzles';
import { KINDS, tell, type Puzzle } from '../../../shared/games/puzzles-make';
import { showAnswer } from '../../../shared/games/puzzles-words';
import type { Locale, LocalText } from '../../../shared/types';
import { beatOf, type Display } from '../display';

/** The five puzzles as the audience knows them everywhere: a colour and a sign each (strokes in a square of 24), so that colour never stands alone. */
export const SIGNS = [
  { color: '#7553bd', light: '#c4adff', path: 'M10.200 4.200a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM14.600 14.600l5.200 5.200' },
  { color: '#176f96', light: '#7fd6f7', path: 'M9.500 4 7.500 20M16.500 4 14.500 20M4.500 9h15.500M4 15h15.500' },
  { color: '#bb3f73', light: '#ff9fc4', path: 'M7.200 4.200a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM13.800 4.400h5.800v5.800h-5.800zM7.200 13.600l3.300 6h-6.600zM16.700 13.200l3.200 3.300-3.200 3.300-3.200-3.300z' },
  { color: '#37793f', light: '#98e59a', path: 'M5.500 19.500l4.500-7.500 5 3.500 4-9M5.500 18.200v.1M10 12v.1M15 15.500v.1M15.500 7.500l3.700-2.300 1.300 4' },
  { color: '#ad5a12', light: '#ffc57a', path: 'M5 19.500v-4.500M12 19.500V10M19 19.500V4.500' },
] as const;

export interface Solver {
  id: string; used: number; solved: number; done: boolean; left: boolean;
  /** What the audience has been told by now: points so far, and a mark for every puzzle whose answer is out (null = not yet). */
  points: number; marks: (Mark | null)[]; /** the star, once its puzzle is out */ star: { q: number; points: number } | null;
}
/** What the Puzzle Lab shows right now, for the picture and the panel alike. Nothing in it runs ahead of the broadcast. */
export interface Moment {
  game: PuzzlesShow; stage: 'solve' | 'open' | 'puzzle' | 'end';
  /** The puzzle that is looked at (-1 = none), and how far that beat is, 0..1. */
  q: number; k: number;
  /** First the question, then what everybody said, then the answer. */
  said: boolean; out: boolean;
  /** So many answers are out. */
  told: number; players: Solver[];
}
const SAID = 0.24, OUT = 0.56;
export function momentOf(d: Pick<Display, 'match' | 't' | 'now' | 'replay'>): Moment | null {
  const game = d.match.game as PuzzlesShow | undefined; if (!game?.puzzles) return null;
  const on = beatOf(d), beat = on && game.beats[on.i]!, stage = beat ? beat.k : 'solve', k = on?.k ?? 0, q = beat?.k === 'puzzle' ? beat.q : -1, out = stage === 'end' || (q >= 0 && k >= OUT), told = stage === 'end' ? game.puzzles.length : q < 0 ? 0 : q + Number(out);
  const players = game.players.map((p): Solver => {
    const marks = game.puzzles.map((_, i) => (p.end && i < told ? p.end.marks[i]! : null)), star = p.end?.star && p.end.star.q < told ? p.end.star : null;
    return { id: p.id, used: p.used, solved: p.solved, done: p.done, left: p.left, marks, star, points: marks.reduce((n, m) => n + (m?.p ?? 0), star?.points ?? 0) };
  });
  return { game, stage, q, k, said: q >= 0 && k >= SAID, out, told, players };
}
/** A puzzle together with its answer; that is only known when everything is over. */
export const puzzleOf = (g: PuzzlesShow, q: number): Puzzle => ({ ...g.puzzles[q]!, key: '', ...g.keys?.[q] });
const both = (f: (l: Locale) => string): LocalText => ({ en: f('en'), ja: f('ja') });
export const toldOf = (g: PuzzlesShow, q: number) => { const p = puzzleOf(g, q); return { title: both((l) => tell(p, l).title), question: both((l) => tell(p, l).question) }; };
export const answerOf = (g: PuzzlesShow, q: number, key = g.keys?.[q]?.key ?? ''): LocalText => { const p = puzzleOf(g, q), f = KINDS[p.kind].form(p); return both((l) => (key ? showAnswer(f, key, l) : '')); };
/** Who is first, once everything is told. */
export const leaders = (m: Moment) => (m.stage === 'end' ? m.game.players.filter((p) => p.end?.place === 1).map((p) => p.id) : []);
