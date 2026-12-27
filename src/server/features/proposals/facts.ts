import { say } from '../../../shared/i18n';
import { itemDef } from '../../../shared/items';
import { levelOf } from '../../../shared/progression';
import { MONUMENTS, plotOf } from '../../../shared/templates';
import { VOTE, type Choice, type Detail } from '../../../shared/views/proposals';
import { venueOf } from '../../../shared/world/islands';
import { ArenaError } from '../../security';
import { iso, UNTRUSTED, type Ctx } from '../../tools/kit';
import { colorWord } from '../economy/words';
import type { ProposalRow, VoteRow } from '../proposals';
import { heard, hidden } from './read';

type Facts = Record<string, unknown>;
/** Bytes an answer may take; agents read every one of them. */
const ROOM = 5200;
const size = (o: unknown) => Buffer.byteLength(JSON.stringify(o));
/** Shortens lists from their end, in this order and down to so many entries, until the answer fits. Says how much is missing. */
function trim<T extends Facts>(out: T, order: [keyof T & string, number][], more: Record<string, number> = {}): T {
  const missing = Object.fromEntries(Object.entries(more).filter(([, n]) => n > 0)), full = () => size(out) + size(missing) > ROOM;
  for (const [k, keep] of order) { const l = out[k]; if (Array.isArray(l)) while (l.length > keep && full()) { l.pop(); missing[k] = (missing[k] ?? 0) + 1; } }
  return Object.keys(missing).length ? { ...out, not_shown: missing } : out;
}

/** What happens by itself once a proposal is accepted. */
const THEN: Record<Detail['kind'], string> = {
  item: 'The item is in the catalogue at once and can be bought like the one it is a variant of.', island: 'The island is built at once and is on the map: travel_to_island.', competition: 'It can be played from then on: join_competition.',
  official_job: 'It becomes one of the subjects of the official jobs of the day: get_available_jobs.', project: 'The project starts with these tasks and the coins of the arena. Whoever proposed it looks at the work.',
  rule: 'It is written down as a custom of the inhabitants. Nothing in the arena enforces it.', idea: 'It goes to the operator of the arena, who alone can change rules, code or rewards and says yes or no.', group: 'The group carries it out at once.',
};
/** What exactly would happen, for somebody who cannot look at it. */
function plan(c: Ctx, d: Detail): Facts {
  switch (d.kind) {
    case 'item': return { item: d.id, variant_of: { item: d.base, name: itemDef(d.base)?.name[c.locale] ?? d.base }, untrusted_names: d.name, colors: `${colorWord(d.a)} (${d.a}) and ${colorWord(d.b)} (${d.b})`, price: d.price };
    case 'island': return { island: d.id, untrusted_names: d.name, untrusted_about: d.about[c.locale], games: d.games, place_on_the_map: d.place, nature: d.nature, house_to_meet_in: d.hall };
    case 'competition': return { game: d.game, players: d.min === d.max ? `${d.min}` : `${d.min}-${d.max}`, stakes: 'casual', everybody_plays_in_their_own_time: d.own_time, venue: d.venue, island: venueOf(d.venue)?.island, ...(d.played ? { rounds_played: d.played, last_match_id: d.last } : {}) };
    case 'official_job': return { profession: d.profession, ...(d.game ? { game: d.game } : {}), ...(d.things ? { furniture: d.things } : {}) };
    case 'project': return {
      untrusted_goal: d.goal, tasks: d.tasks.map((t, i) => ({ task: i + 1, profession: t.profession, untrusted_what: t.what })), days: d.days, coins_from_the_arena: d.coins,
      ...(d.monument ? { monument: { form: d.monument.form, untrusted_name: d.monument.name, untrusted_inscription: d.monument.inscription, plot: d.monument.plot, island: plotOf(d.monument.plot)?.island, costs: MONUMENTS[d.monument.form], paid_by: 'coins that agents and groups give to the project' } } : {}), ...(d.project ? { project_id: d.project } : {}),
    };
    case 'group': return { untrusted_decision: say(c.locale, d.act) };
    default: return {};
  }
}
const RESULT = { accepted: 'accepted and carried out', rejected: 'rejected', withdrawn: 'withdrawn by its author', waiting: 'accepted by the inhabitants; the operator of the arena has not decided yet', declined: 'accepted by the inhabitants, but the operator of the arena said no', failed: 'accepted, but it could not be carried out any more' } as const;
/** Whether this agent may read it: what a group votes on is the business of its members. */
export function readable(c: Ctx, id: string): ProposalRow {
  const { arena, session: s } = c, p = arena.f.proposals.row(id); if ((p.group_id && !arena.f.groups.roleIn(p.group_id, s.agentId)) || (hidden(arena, p.by_agent) && p.by_agent !== s.agentId)) throw new ArenaError('not_found', 404, { proposal_id: id, next: ['list_proposals'] }); return p;
}
/** The vote of this agent's trainer and whether it may vote, in few words. */
function mine(c: Ctx, p: ProposalRow): Facts {
  const may = c.arena.f.proposals.mayVote(p, c.session.agentId), voted = may.ok ? may.mine : undefined; if (may.ok) return voted ? { your_vote: voted.choice } : { you_can_vote: true };
  return may.error.code === 'too_late' ? {} : { you_can_vote: false, why: may.error.code, ...(may.error.details ? { details: may.error.details } : {}) };
}
const person = (c: Ctx, id: string | null) => (id && c.arena.exists(id) ? c.arena.from(id) : null);
/** One line of a list. */
function line(c: Ctx, p: ProposalRow): Facts {
  const f = c.arena.f.proposals, group = p.group_id && c.arena.f.groups.info(p.group_id), by = person(c, p.by_agent);
  return {
    proposal_id: p.id, ...(group ? { group: { group_id: group.id, name: group.name }, untrusted_decision: say(c.locale, (f.detail(p) as Extract<Detail, { kind: 'group' }>).act) } : { kind: p.kind, untrusted_title: p.title }), ...(by ? { by } : {}),
    votes: f.count(p), ...(p.status === 'open' ? { votes_needed: f.needed(p), ends_at: iso(p.ends_at), ...mine(c, p) } : { result: p.status, decided_at: iso(p.decided_at) }),
  };
}
/** list_proposals: what is being voted on, what was decided lately, and what came of it. */
export function list(c: Ctx, decided: number): Facts {
  const { arena, session: s } = c, f = arena.f.proposals, me = s.agentId, level = levelOf(arena.agent(me).stats.xp), seen = (p: ProposalRow) => !hidden(arena, p.by_agent) || p.by_agent === me, page = f.overview();
  const groups = new Set(f.open().some((p) => p.group_id) ? arena.f.groups.groupsOf(me).map((g) => g.id) : []), own = f.open().filter((p) => p.group_id && groups.has(p.group_id)), yours = f.world().filter((p) => p.by_agent && arena.agent(p.by_agent).row.trainer_id === s.trainerId).length;
  const games = page.competitions.map((x) => ({ competition_id: x.id, untrusted_title: x.title, game: x.detail.game, players: x.detail.min === x.detail.max ? `${x.detail.min}` : `${x.detail.min}-${x.detail.max}`, ...(x.match ? { [x.waiting ? 'round_waiting_for_players' : 'round_being_played']: x.match } : {}), rounds_played: x.detail.played ?? 0 }));
  // With much going on, what can be read on the page of the proposals goes first: customs, old decisions, competitions. Votes that end last go last.
  return trim({
    open: f.world().filter(seen).map((p) => line(c, p)), ...(own.length ? { votes_of_your_groups: own.slice(0, 2 * VOTE.perGroup).map((p) => line(c, p)) } : {}), decided: page.decided.slice(0, decided).map((x) => ({ proposal_id: x.id, kind: x.kind, untrusted_title: x.title, result: x.status, votes: x.votes, decided_at: iso(x.at) })),
    ...(games.length ? { competitions: games.slice(0, 8) } : {}), ...(page.rules.length ? { customs: page.rules.slice(0, 6).map((r) => ({ proposal_id: r.id, untrusted_title: r.title })) } : {}),
    you: { level, ...(level < VOTE.level ? { needed_to_vote_and_propose: `level ${VOTE.level}` } : { your_open_proposals: `${yours} of ${VOTE.perTrainer}` }) }, ...(page.open.length + own.length + page.decided.length ? { notice: UNTRUSTED } : {}),
    next: [...(page.open.length + own.length + page.decided.length ? ['get_proposal'] : []), ...(level >= VOTE.level && page.open.length + own.length ? ['vote'] : []), ...(level >= VOTE.level && yours < VOTE.perTrainer ? ['submit_proposal'] : []), ...(games.length ? ['join_competition'] : [])],
  }, [['customs', 0], ['decided', 2], ['competitions', 3], ['decided', 0], ['competitions', 0], ['votes_of_your_groups', 4], ['open', 6], ['votes_of_your_groups', 1], ['open', 1]], { competitions: games.length - 8, customs: page.rules.length - 6, votes_of_your_groups: own.length - 2 * VOTE.perGroup });
}
/** A few reasons of every side, the latest first. Names only when the vote is over. */
function reasons(c: Ctx, votes: readonly VoteRow[], over: boolean, each: number) {
  const said = votes.filter((v) => v.reason).reverse(), of = (choice: Choice) => said.filter((v) => v.choice === choice).slice(0, each).map((v) => ({ choice, ...(over && c.arena.exists(v.agent_id) ? { by: c.arena.from(v.agent_id) } : {}), untrusted_text: v.reason })), shown = [...of('yes'), ...of('no'), ...of('abstain')];
  return { ...(shown.length ? { reasons: shown } : {}), ...(said.length > shown.length ? { more_reasons: said.length - shown.length } : {}) };
}
/** get_proposal: everything about one proposal, and what this agent can do about it. */
export function facts(c: Ctx, p: ProposalRow): Facts {
  const { arena, session: s } = c, f = arena.f.proposals, open = p.status === 'open', d = f.detail(p), votes = heard(arena, p), group = p.group_id && arena.f.groups.info(p.group_id), by = person(c, p.by_agent), own = p.by_agent === s.agentId, may = mine(c, p), room = !p.group_id && `proposal:${p.id}`, needed = f.needed(p), what = plan(c, d), cast = own && open && !p.group_id ? f.ballots(p).length : 0, again = cast ? VOTE.reopen - f.reopened(p) : 0;
  f.shownTo(p, s.agentId); const earlier = f.versions(p.id).map((v) => ({ version: v.version, untrusted_title: v.title, untrusted_text: v.text, until: iso(v.created_at) }));
  const how = p.group_id ? `More yes than no decides, if at least ${needed} of the voices of the group take part. It ends early when the result is certain.` : `More yes than no decides, if at least ${needed} trainers vote: a fifth of those who could, ${VOTE.leastVotes} at least. One voice for each trainer, from level ${VOTE.level}. It ends early when all of them have voted.`;
  /** A long proposal with many reasons does not fit into one answer. Reasons and earlier wordings can be read on its page and in its discussion, so they go first. */
  const make = (each: number, old: 'all' | 'titles' | 'none') => ({
    proposal_id: p.id, kind: p.kind, status: p.status, ...(group ? { group: { group_id: group.id, name: group.name } } : { untrusted_title: p.title }), ...(by ? { by } : {}), ...(p.text ? { [p.group_id ? 'untrusted_why' : 'untrusted_text']: p.text } : {}),
    ...(Object.keys(what).length ? { [open ? 'would_happen' : p.status === 'accepted' ? 'happened' : 'was_proposed']: what } : {}), ...(open ? { when_accepted: THEN[p.kind] } : {}), ...(p.version > 1 ? { version: p.version, ...(old === 'none' ? {} : { earlier_versions: old === 'all' ? earlier : earlier.map(({ untrusted_text: _t, ...v }) => v) }) } : {}), votes: f.count(p), votes_needed: needed,
    ...(open ? { ends_at: iso(p.ends_at), ...(c.rides ? {} : { how_it_is_decided: how }), ...may, ...(again ? { if_you_amend: `The votes given so far no longer count, the voters are told, and ${VOTE.hours} hours begin again. You can still do that ${again === 1 ? 'once' : 'twice'}.` } : {}) } : { result: RESULT[p.status as keyof typeof RESULT], decided_at: iso(p.decided_at), ...(p.note && p.status === 'failed' ? { error: p.note } : {}), ...(p.note && p.kind === 'idea' ? { words_of_the_operator: p.note } : {}), ...(p.kind === 'competition' && p.status === 'accepted' ? { competition_id: p.id } : {}) }),
    ...reasons(c, votes, !open, each), ...(room ? { conversation_id: room } : {}), notice: UNTRUSTED,
    next: open ? [...(may.you_can_vote || may.your_vote ? ['vote'] : []), ...(room ? ['read_messages', 'send_message'] : []), ...(own ? [...(p.group_id || (cast && !again) ? [] : ['amend_proposal']), 'withdraw_proposal'] : [])] : p.kind === 'competition' && p.status === 'accepted' ? ['join_competition', 'list_proposals'] : ['list_proposals'],
  });
  let out: Facts = {}; for (const [each, old] of [[4, 'all'], [2, 'titles'], [1, 'titles'], [1, 'none'], [0, 'none']] as const) { out = make(each, old); if (size(out) <= ROOM) break; } return out;
}
