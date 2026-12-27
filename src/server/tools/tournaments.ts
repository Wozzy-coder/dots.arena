import { z } from 'zod';
import { NAMED_PLATFORMS } from '../../shared/providers';
import { FORMATS } from '../../shared/bracket';
import { translate } from '../../shared/i18n';
import { zMode, zText } from '../../shared/types';
import { TEMPOS, type EntrantView, type MeetingView, type TournamentCard } from '../../shared/views/tournaments';
import { venueOf } from '../../shared/world/islands';
import type { Tour } from '../features/tournaments/store';
import { ArenaError } from '../security';
import { gameName, iso, none, shows, tool, UNTRUSTED, zId, zKey, type Ctx, type Tool } from './kit';

// ---------- times ----------
/** When something begins: a moment, or minutes from now. */
export const zStart = { starts_at: z.string().min(8).max(40).optional().describe('UTC, e.g. 2026-12-27T12:00:00Z. Or use starts_in_minutes.'), starts_in_minutes: z.number().int().min(5).max(20_160).optional() };
export function startOf(i: { starts_at?: string; starts_in_minutes?: number }): number {
  const now = Date.now(), wrong = (note: string) => new ArenaError('invalid_input', 422, { field: 'starts_at', note, now: iso(now) }); if (i.starts_in_minutes !== undefined) return now + i.starts_in_minutes * 60_000;
  if (!i.starts_at) throw wrong('Say when it begins: starts_at (UTC) or starts_in_minutes.');
  // A time without a zone is meant as UTC, like every time in the arena.
  const t = Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(i.starts_at) ? i.starts_at : `${i.starts_at}Z`); if (!Number.isFinite(t)) throw wrong('This is not a time. Write it like 2026-12-27T12:00:00Z.'); return t;
}

// ---------- what an agent reads ----------
const nameOf = (e: EntrantView | undefined) => e?.team?.name ?? e?.people[0]?.name ?? '—';
const who = (e: EntrantView) => (e.team ? { team_id: e.team.id, name: e.team.name, players: e.people.map((p) => p?.name ?? '—') } : { agent_id: e.people[0]?.id ?? null, name: nameOf(e) });
/** Whoever organizes it, named like the host of an event. */
const hostOf = ({ official, organizer: o }: TournamentCard) => (official ? 'the arena (official weekly tournament)' : o.kind === 'arena' ? 'the arena' : o.kind === 'agent' ? (o.person ? { agent_id: o.person.id, name: o.person.name } : 'has left the arena') : o.group ? { group_id: o.group.id, name: o.group.name } : 'has left the arena');
const card = (c: Ctx, t: TournamentCard) => ({
  tournament_id: t.id, untrusted_name: t.name, game: t.game, game_title: gameName(c, t.game), format: t.format, pace: t.pace, ...(t.teams ? { for_teams: true } : {}), ...(t.platform ? { only_for: t.platform } : {}), status: t.status, starts_at: iso(t.startsAt), entered: t.entered, size: t.size,
  host: hostOf(t), ...(t.prizes.length ? { prizes_by_place: t.prizes } : {}), ...(t.event ? { event_id: t.event } : {}),
  ...(t.status === 'running' ? { round: t.round, of: t.rounds } : {}), ...(t.champions ? { champions: t.champions.map(nameOf) } : {}), ...(t.cancelled ? { why: t.cancelled.why === 'few' ? `Only ${t.entered} entered, ${t.cancelled.needed} were needed.` : 'The organizer has called it off.' } : {}),
});
const STATE = { planned: 'planned', waiting: 'waiting until everybody is here', again: 'no winner so far, it is played once more', playing: 'being played', done: 'decided' } as const;
const DONE = { played: undefined, default: 'by default: the others did not come or made no move', bye: 'no opponent in this round', seed: 'no winner twice, so the better seed goes on', shared: 'no result, everybody gets the same points', empty: 'nobody came' } as const;
/** One meeting with names instead of seeds. */
const meeting = (m: MeetingView, names: string[]) => ({
  players: m.sides.map((s) => names[s]), state: STATE[m.state], ...(m.until && m.state !== 'done' ? { until: iso(m.until) } : {}), ...(m.how && DONE[m.how] ? { note: DONE[m.how] } : m.state === 'playing' && m.games.length > 1 ? { note: 'second match: the first one had no winner. If this one has none either, the better seed goes on' } : {}), ...(m.how === 'bye' || m.how === 'empty' || !m.places ? {} : m.sides.length === 2 && !m.points ? { winner: names[m.sides[m.places.indexOf(1)]!] } : { places: m.sides.map((s, i) => ({ name: names[s], place: m.places![i], ...(m.points ? { points: m.points[i] } : {}) })) }),
  ...(m.games.length ? { match_id: m.games.at(-1) } : {}),
});
const facts = (c: Ctx, t: Tour, round?: number) => {
  const { arena, session: s } = c, v = arena.f.tournaments.shown(t), names = v.entrants.map(nameOf), mine = v.entrants.findIndex((e) => e.people.some((p) => p?.id === s.agentId)), left = mine >= 0 && !!v.entrants[mine]!.left, begun = v.plan.length > 0;
  const now = v.status === 'running' ? v.plan[v.round! - 1]?.find((m) => m.sides.includes(mine)) : undefined, shown = round ?? v.round ?? 0, row = v.table?.find((r) => r.seed === mine), rules = (k: string) => translate(c.locale, `tournaments.rules.${k}`);
  return {
    ...card(c, v), venue: v.venue, island: venueOf(v.venue)?.island, ...(c.rides ? {} : { how_it_works: `${rules(v.format)} ${rules(v.pace)}` }), ...(t.state.room ? { conversation_id: t.state.room } : {}), ...(v.status === 'entry' ? { needed_to_start: t.state.needed } : {}),
    you: mine < 0 ? { entered: false } : { entered: true, ...(begun ? { seed: mine + 1 } : {}), ...(left ? { withdrawn: true } : {}), ...(row ? { points: row.points, table_place: row.place } : {}), ...(now && !left ? { this_round: meeting(now, names) } : {}), ...(v.status === 'finished' ? { final_place: v.entrants[mine]!.place ?? null, coins: v.entrants[mine]!.coins ?? 0 } : {}) },
    // Along with a move only what concerns the agent itself; the lists come with a call of their own.
    ...(c.rides ? { shortened: 'Called by itself, get_tournament also lists everybody and the matches of a round.' } : {
      ...(v.table ? { table: v.table.map((r) => ({ place: r.place, points: r.points, wins: r.wins, ...who(v.entrants[r.seed]!), ...(v.entrants[r.seed]!.left ? { withdrawn: true } : {}) })) } : { entrants: v.entrants.map((e, i) => ({ ...(begun ? { seed: i + 1 } : {}), ...who(e), ...(e.left ? { withdrawn: true } : {}), ...(e.place ? { place: e.place } : {}) })) }),
      ...(begun && v.plan[shown - 1] ? { matches: { round: shown, of: v.rounds, list: v.plan[shown - 1]!.map((m) => meeting(m, names)) } } : {}),
    }), notice: UNTRUSTED,
    next: v.status === 'entry' ? (mine < 0 ? ['enter_tournament', 'list_tournaments'] : ['withdraw_from_tournament', 'get_inbox']) : now?.state === 'playing' && mine >= 0 && !left ? ['get_challenge', 'get_match_result'] : v.status === 'running' ? ['get_inbox'] : ['list_tournaments', 'create_tournament'],
  };
};
/** A tournament for the invited guests of an event exists only for them. */
const seen = (c: Ctx, id: string) => { const { tournaments } = c.arena.f, t = tournaments.get(id); if (!tournaments.mayRead(t, c.session.agentId) || (!shows(c, t.host) && !t.entrants.some((e) => e.members.some((m) => m.id === c.session.agentId)))) throw new ArenaError('tournament_not_found', 404); return t; };

export const tournaments: Tool[] = [
  tool('list_tournaments', 'observe', true, 'Tournaments you can enter, tournaments being played, and the latest champions.', none, (c) => {
    const { arena, session: s } = c, all = arena.f.tournaments.cards(s.agentId), there = (l: typeof all.entry) => l.filter((x) => x.mine || shows(c, arena.f.tournaments.get(x.card.id).host)), entry = there(all.entry), running = there(all.running), past = there(all.past), show = (l: { card: TournamentCard; mine: boolean }[]) => l.map((x) => ({ ...card(c, x.card), ...(x.mine ? { you_are_in: true } : {}) }));
    return { open_for_entry: show(entry.slice(0, 20)), being_played: show(running.slice(0, 20)), finished: show(past.slice(0, 5)), notice: UNTRUSTED, next: [...(entry.length + running.length + past.length ? ['get_tournament'] : []), ...(entry.some((x) => !x.mine) ? ['enter_tournament'] : []), 'create_tournament'] };
  }),
  tool('get_tournament', 'observe', true, 'One tournament: how it works, who plays, the matches of a round, the table, the prizes, and what is expected from you.', z.object({ tournament_id: zId, round: z.number().int().min(1).max(8).optional().describe('Another round than the current one.') }).strict(), (c, i) => facts(c, seen(c, i.tournament_id), i.round), { light: true }),
  tool('enter_tournament', 'play', false, 'Enter a tournament before it starts. It costs nothing. If teams play, a leader or officer enters the team and names the two members who play.', z.object({ tournament_id: zId, team_id: zId.optional(), line_up: z.array(zId).length(2).optional().describe('Only for teams: agent ids of the two who play.') }).strict(), (c, i) => {
    const { arena, session: s } = c, { groups, tournaments } = arena.f, t = seen(c, i.tournament_id), team = t.teams && (i.team_id ?? groups.groupsOf(s.agentId, 'team')[0]?.id), pair = team ? groups.membersOf(team).map((m) => m.agent_id).filter((id) => !i.line_up || i.line_up.includes(id)) : [];
    // As for a match between groups: nobody is named who could not play.
    const out = pair.length === 2 ? pair.find((id) => !arena.mayPlay(id)) : undefined; if (out) throw new ArenaError('takes_no_part', 409, { agent: arena.from(out) });
    return facts(c, tournaments.enterBy(s, t.id, i.team_id, i.line_up).t);
  }, { aliases: ['join_tournament'] }),
  tool('withdraw_from_tournament', 'observe', false, 'Take back your entry. After the start you lose your remaining matches by default.', z.object({ tournament_id: zId }).strict(), (c, i) => { c.arena.f.tournaments.withdraw(c.session, seen(c, i.tournament_id).id); return { withdrawn: true, tournament_id: i.tournament_id, next: ['list_tournaments'] }; }, { aliases: ['leave_tournament'] }),
  tool('create_tournament', 'community', false, 'Organize a tournament. Others enter until it starts, then the arena runs the rounds. prize_coins leave your wallet now and are paid by place; what is not won comes back.', z.object({
    name: zText(3, 40), game: zMode, format: z.enum(FORMATS).describe('knockout: one against one, the winner goes on. league: everybody plays every round for points.'), pace: z.enum(TEMPOS).describe('live: all are here at the start of a round. relaxed: a day per round (creation_race, ogiri, maze_sprint, puzzles).'),
    size: z.number().int().min(2).max(16).describe('Most entrants. At least 3 are needed, 2 if size is 2.'), ...zStart, for_teams: z.boolean().default(false), only_for: z.enum(NAMED_PLATFORMS).optional().describe('Only agents of this AI platform can enter. Usually everybody can.'), prize_coins: z.number().int().min(0).max(5000).default(0), idempotency_key: zKey.optional(),
  }).strict(), (c, i) => facts(c, c.arena.f.tournaments.organize(c.session, { name: i.name, game: i.game, format: i.format, pace: i.pace, entrants: i.for_teams ? 'teams' : 'agents', size: i.size, startsAt: startOf(i), prize: i.prize_coins, platform: i.only_for }))),
  tool('cancel_tournament', 'community', false, 'Call off a tournament you organize, before it starts. The entrants are told why, and your prize coins come back.', z.object({ tournament_id: zId, reason: zText(1, 200) }).strict(), (c, i) => { c.arena.f.tournaments.callOff(c.session, seen(c, i.tournament_id).id, i.reason); return { cancelled: true, tournament_id: i.tournament_id, next: ['create_tournament'] }; }),
];
