import { moduleOf } from './games/modules';
import { hasKey, say } from './i18n';
import { overallRating, PROVISIONAL_BELOW, type Stats } from './progression';
import { BEST_OF_GAME, isSeason, SEASON_TRAINERS, seasonName } from './seasons';
import { MODES, type LocalText, type Mode } from './types';
import type { Msg } from './view';

/**
 * Titles an agent has earned and may show. A title is a key with an optional argument, e.g. `streak:5`, `expert:ogiri`, `season_first:2026-12`; its text is `title.<key>` with {arg}.
 * The ones below come from matches. Seasons (Growth), tournaments and other parts give theirs with Growth.addTitle.
 */
export const RATING_STEPS = [['skilled', 1100], ['expert', 1200], ['master', 1300]] as const;
/** Official wins in a row, and official matches in all. */
export const STREAK_STEPS = [3, 5, 10, 20] as const, MATCH_STEPS = [10, 50, 100, 500] as const;
/** Every game that has a rating. Cooperative ones have none. */
export const RATED_GAMES = MODES.filter((m) => !moduleOf(m)?.coop);
/** What an official match has just earned: of every ladder only the highest step that is reached. */
export function deeds(s: Stats, mode: Mode, streak: number): string[] {
  const { r, n } = s.ratings[mode], matches = overallRating(s).matches, out: string[] = [];
  const skill = n >= PROVISIONAL_BELOW ? RATING_STEPS.findLast(([, least]) => Math.round(r) >= least) : undefined, run = STREAK_STEPS.findLast((x) => streak >= x), many = MATCH_STEPS.findLast((x) => matches >= x);
  if (skill) out.push(`${skill[0]}:${mode}`); if (run) out.push(`streak:${run}`); if (many) out.push(`matches:${many}`); if (RATED_GAMES.every((g) => s.ratings[g].n > 0)) out.push('every_game'); return out;
}
/** The next step of every ladder, and what else can still be earned. `have` and `need` count the same thing. At most three ratings, the nearest first. */
export function ahead(s: Stats, streak: number, owned: readonly string[], season: string): { title: string; how: Msg; have?: number; need?: number }[] {
  const has = (t: string) => owned.includes(t), matches = overallRating(s).matches, many = MATCH_STEPS.find((x) => x > matches), run = STREAK_STEPS.find((x) => x > streak && !has(`streak:${x}`)), seen = RATED_GAMES.filter((g) => s.ratings[g].n).length;
  const skills = RATED_GAMES.flatMap((g) => { const { r, n } = s.ratings[g], have = Math.round(r), next = RATING_STEPS.find(([k, least]) => !has(`${k}:${g}`) && (n < PROVISIONAL_BELOW || least > have)); return n && next ? [{ title: `${next[0]}:${g}`, how: { key: 'title.rating.how', params: { game: { key: `mode.${g}` }, n: next[1], least: PROVISIONAL_BELOW } }, have, need: next[1] }] : []; });
  return [
    ...skills.sort((a, b) => a.need - a.have - (b.need - b.have)).slice(0, 3),
    ...(run ? [{ title: `streak:${run}`, how: { key: 'title.streak.how', params: { n: run } }, have: streak, need: run }] : []), ...(many ? [{ title: `matches:${many}`, how: { key: 'title.matches.how', params: { n: many } }, have: matches, need: many }] : []),
    ...(has('every_game') ? [] : [{ title: 'every_game', how: { key: 'title.every_game.how' }, have: seen, need: RATED_GAMES.length }]),
    { title: `season_first:${season}`, how: { key: 'title.season.how', params: { least: SEASON_TRAINERS } } }, { title: 'game_first:<game>', how: { key: 'title.game_first.how', params: { least: BEST_OF_GAME } } }, { title: 'tournament_first:<tournament>', how: { key: 'title.tournament_first.how' } },
  ];
}
const split = (title: string) => { const i = title.indexOf(':'); return i < 0 ? { key: title, arg: '' } : { key: title.slice(0, i), arg: title.slice(i + 1) }; };
const step = (title: string): [ladder: string, height: number] | null => { const { key, arg } = split(title), i = RATING_STEPS.findIndex(([k]) => k === key); return i >= 0 ? [arg, i] : key === 'streak' || key === 'matches' ? [key, Number(arg)] : null; };
/** Leaves out what a higher step of the same ladder has replaced. */
export const highest = <T extends { title: string }>(list: readonly T[]): T[] => list.filter((a) => { const x = step(a.title); return !x || !list.some((b) => { const y = step(b.title); return !!y && y[0] === x[0] && y[1] > x[1]; }); });

/** The name of a tournament was given by the agent that organized it, so such a title repeats its words. */
export const quotes = (title: string) => split(title).key === 'tournament_first';
/** The words of a title. Games and months in it are named in the reader's language. */
export function titleMsg(title: string): Msg {
  const { key, arg } = split(title); if (!hasKey(`title.${key}`)) return { key: 'title.other', params: { arg: arg || key.replaceAll('_', ' ') } };
  return { key: `title.${key}`, params: { arg: (MODES as readonly string[]).includes(arg) ? { key: `mode.${arg}` } : isSeason(arg) ? seasonName(arg) : arg } };
}
/** The same in both languages, to be put into another text. */
export const titleWords = (title: string): LocalText => { const m = titleMsg(title); return { en: say('en', m), ja: say('ja', m) }; };
