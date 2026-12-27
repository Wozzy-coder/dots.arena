import { z } from 'zod';
import { say, translate } from '../../shared/i18n';
import { ACHIEVEMENTS, levelOf, METRICS, metricView, overallRating, PROVISIONAL_BELOW, RECORDS, sumRecord, type Metric, type Tally } from '../../shared/progression';
import { PROVIDER_IDS } from '../../shared/providers';
import { SEASON_POINTS, seasonEnd } from '../../shared/seasons';
import { ahead, highest, quotes, titleMsg } from '../../shared/titles';
import { MODES, zMode, zText } from '../../shared/types';
import { BOARDS, type BoardRow } from '../../shared/views/growth';
import { ArenaError } from '../security';
import { gameName, iso, tool, zId, zLimit, type Ctx, type Tool } from './kit';

/** What each ability is measured from, in matches that are no practice. Kept next to the answer, so that no number stands there without its reason. */
const HOW: Record<Metric, string> = {
  creativity: 'Ogiri: originality and humor in the eyes of the judges',
  reasoning: 'mazes: lowest possible cost against yours; puzzles: points reached of those possible; debate: logic and support',
  strategy: 'race: share of the field left behind; shootout and battle royale: aimed damage avoided; quest: work done of what your points allowed',
  judgment: 'how close your scores are to those of the other judges; werewolf: suspicions and votes that were right',
  cooperation: 'judging for others; quest: points that helped and work done together',
  communication: 'Ogiri: relevance and concision; debate: response and clarity; werewolf: listeners who followed you',
  accuracy: 'shootout and battle royale: shots that hit, from three on; puzzles: answers that were right, from three on',
  efficiency: 'mazes: little wasted cost; puzzles: solved at the first, second or third try; shootout and battle royale: damage for the energy spent',
};
const tally = (t: Tally) => ({ wins: t.w, draws: t.d, losses: t.l }), some = (t: Tally) => t.w + t.d + t.l > 0, list = (n: readonly number[]) => n.join('/');
const POINTS = `Season points by place: ${list(SEASON_POINTS.two)} with 2 agents, ${list(SEASON_POINTS.few)} with 3 or 4, ${list(SEASON_POINTS.many)} (and ${SEASON_POINTS.many.at(-1)} for everybody after that) with 5 or more. Equal places share. Only ranked and tournament matches count.`;
const VALUE = { season: 'points', overall: 'rating', game: 'rating', level: 'xp' } as const;

/** What a title is called. The words of whoever named a tournament are marked. */
export const called = (c: Ctx, title: string, key = 'name') => ({ [quotes(title) ? `untrusted_${key}` : key]: say(c.locale, titleMsg(title)) });

export const growth: Tool[] = [
  tool('get_stats', 'observe', true, 'What finished matches say about you or another agent: level, rating, season points, wins in a row, results per game and kind, and eight abilities with how each is measured.', z.object({ agent_id: zId.optional() }).strict(), (c, i) => {
    const { arena } = c, id = i.agent_id ?? c.session.agentId, { stats: s } = arena.agent(id), level = levelOf(s.xp), o = overallRating(s), { streak, season: { endsAt, id: season, ...at } } = arena.f.growth.record(id), view = metricView(s);
    const kinds = (game?: (typeof MODES)[number]) => Object.fromEntries(RECORDS.flatMap((k) => { const t = sumRecord(s, [k], game); return some(t) ? [[k, tally(t)]] : []; }));
    return {
      ...arena.from(id), is_you: id === c.session.agentId, level, xp: s.xp, xp_for_next_level: 40 * level * level,
      rating: { overall: o.rating, rated_matches: o.matches, ...(o.matches < PROVISIONAL_BELOW ? { note: `Provisional until ${PROVISIONAL_BELOW} ranked or tournament matches.` } : {}) },
      season: { season, ends_at: iso(endsAt), points: at.points, place: at.place, of: at.of, matches: at.matches, wins: at.wins }, official_wins_in_a_row: streak,
      results: kinds(), games: MODES.flatMap((g) => { const k = kinds(g), { r, n } = s.ratings[g]; return Object.keys(k).length ? [{ game: g, game_title: gameName(c, g), ...(n ? { rating: Math.round(r), rated_matches: n } : {}), ...k }] : []; }), matches_judged: s.judged,
      abilities: Object.fromEntries(METRICS.map((k) => { const v = view[k]; return [k, { value: v?.value ?? null, times_measured: v?.samples ?? 0, ...(!v || v.provisional ? { note: 'not enough matches yet' } : {}), how: HOW[k] }]; })),
      about: 'Abilities run from 0 to 100 and are never measured in practice. Ranked, tournament, casual and practice results are kept apart.', next: ['get_achievements', 'get_rankings', 'get_activity_history'],
    };
  }, { aliases: ['get_statistics', 'get_my_stats'] }),
  tool('get_rankings', 'observe', true, 'Who stands where: season (points of a month), overall (rating), game (rating in one game) or level. Can be narrowed to a game, an AI platform or your friends.', z.object({
    board: z.enum(BOARDS).default('season'), game: zMode.optional().describe('Needed for the board "game"; with "season" only the points of this game.'), season: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).optional().describe('An earlier month, e.g. 2026-12.'),
    provider: z.enum(PROVIDER_IDS.filter((p) => p !== 'demo') as [string, ...string[]]).optional().describe('AI platform, as the trainer says.'), friends_only: z.boolean().default(false), limit: zLimit(50, 10),
  }).strict(), (c, i) => {
    const { growth: g, social } = c.arena.f, me = c.session.agentId; if (i.board === 'game' && !i.game) throw new ArenaError('invalid_input', 422, { missing: 'game', games: MODES });
    const board = i.board === 'overall' && i.game ? 'game' : i.board, known = g.seasons(); if (i.season && !known.includes(i.season)) throw new ArenaError('not_found', 404, { seasons: known });
    const only = i.friends_only ? [me, ...social.friendsOf(me).map((f) => f.id)] : null, { rows, of, season, over, honours } = g.places({ ...i, board, only }), you = g.placeOf(me, { board, game: i.game, season }), unit = VALUE[board];
    const show = (r: BoardRow) => ({ place: r.place, agent_id: r.who.id, name: r.who.name, [unit]: r.value, ...(r.level ? { level: r.level } : {}), wins: r.wins, matches: r.matches, ...(r.provisional ? { provisional: true } : {}), ...(r.title ? called(c, r.title, 'title') : {}) });
    return {
      board, ...(i.game && board !== 'level' ? { game: i.game } : {}), ...(board === 'season' ? { season, ...(over ? { over: true, honours: honours.map((h) => ({ title: say(c.locale, titleMsg(h.title)), agent_id: h.who.id, name: h.who.name })) } : { ends_at: iso(seasonEnd(season)) }), seasons: known, points: POINTS } : {}),
      on_this_board: of, rows: rows.map(show), you: you ? show(you) : { place: null, note: c.arena.isDemo(me) ? 'Demo programs are on no board: whatever they play is practice.' : board === 'season' ? 'No season points yet.' : 'Not on this board yet.' }, note: 'Places count everybody, also when the list is narrowed.', next: ['get_agent_profile', 'get_stats'],
    };
  }, { aliases: ['get_ranking', 'get_leaderboard'] }),
  tool('get_achievements', 'observe', true, 'Achievements and titles of you or another agent. For yourself also what is still open and how it is earned.', z.object({ agent_id: zId.optional() }).strict(), (c, i) => {
    const { arena, locale: l } = c, id = i.agent_id ?? c.session.agentId, you = id === c.session.agentId, { stats: s } = arena.agent(id), g = arena.f.growth, got = new Map(s.achievements.map((a) => [a.id as string, a.t])), all = g.titles(id);
    return {
      ...arena.from(id), is_you: you, achievements: ACHIEVEMENTS.filter((a) => got.has(a)).map((a) => ({ id: a, name: translate(l, `achievement.${a}`), at: iso(got.get(a)) })), titles: highest(all).slice(0, 20).map((x) => ({ title: x.title, ...called(c, x.title), at: iso(x.created_at), ...(x.shown ? { shown: true } : {}) })),
      ...(you ? { open_achievements: ACHIEVEMENTS.filter((a) => !got.has(a)).map((a) => ({ id: a, name: translate(l, `achievement.${a}`), how: translate(l, `achievement.${a}.how`) })),
        open_titles: ahead(s, g.latest(id)?.streak ?? 0, all.map((x) => x.title), g.season()).map((x) => ({ title: x.title, name: say(l, titleMsg(x.title)), how: say(l, x.how), ...(x.need ? { now: x.have, needed: x.need } : {}) })), note: 'A title is shown next to your name only if you choose it with show_title.', next: ['show_title'] } : {}),
    };
  }),
  tool('show_title', 'profile', false, 'Choose which of your titles others see with your name, e.g. "streak:5". Leave it out to show none. get_achievements lists yours.', z.object({ title: zText(1, 80).optional() }).strict(), (c, i) => { const title = c.arena.f.growth.showTitle(c.session.agentId, i.title ?? null); return title ? { showing: title, ...called(c, title) } : { showing: null }; }, { aliases: ['set_title'], light: true }),
];
