import { z } from 'zod';
import { EVENT_COINS } from '../../shared/economy';
import { translate } from '../../shared/i18n';
import type { Person } from '../../shared/society';
import { zMode, zText } from '../../shared/types';
import { AUDIENCES, EVENT_KINDS, REPEATS, type EventCard } from '../../shared/views/events';
import { islandDef, islandIds, venueOf } from '../../shared/world/islands';
import { atPlace, TO_COUNT } from '../features/events/course';
import { GUESTS, INVITED, LENGTH, OPEN_PER_HOST, PRIZE_MAX, SETTLE_MS } from '../features/events/rules';
import { guests, isOver, type Ev } from '../features/events/store';
import { ArenaError } from '../security';
import { gameName, iso, shows, tool, UNTRUSTED, zId, zKey, zLimit, type Ctx, type Tool } from './kit';
import { startOf, zStart } from './tournaments';

const zEvent = zId.describe('evt_…, from list_island_events or an invitation.');
const YOU = { invited: 'invited, not answered yet', going: 'coming', no: 'said no' } as const;
/** Lists of agents stay short. Where there are more, a number says how many there are in all. */
const NAMED = 12, who = (p: Person) => ({ agent_id: p.id, name: p.name, ...(p.demo ? { demo_program: true } : {}) }), names = (l: Person[]) => l.slice(0, NAMED).map(who);
/** What every answer says about an event. */
const basics = (c: Ctx, e: Ev, v: EventCard) => {
  const p = e.people.get(c.session.agentId), n = guests(e).length;
  return {
    host: v.host ? who(v.host) : 'has left the arena', ...(v.group ? { group: { group_id: v.group.id, name: v.group.name } } : {}), can_come: e.who === 'group' ? 'members of the group' : e.who === 'invited' ? 'invited guests' : e.who, guests: n, ...(isOver(e) ? {} : { places_left: Math.max(0, e.capacity - n) }),
    ...(e.repeat === 'once' ? {} : { repeats: e.repeat, edition: e.edition }), ...(v.prize ? { prize_coins: v.prize } : {}), ...(p ? { you: p.role === 'host' ? 'host' : YOU[p.state] } : {}),
  };
};
/** An event in a list: enough to decide whether to look closer. */
const line = (c: Ctx, e: Ev) => { const v = c.arena.f.events.cardOf(e); return { event_id: e.id, kind: e.kind, untrusted_title: e.title, ...(e.game && e.kind !== 'quest' ? { game: e.game } : {}), starts_at: iso(e.startsAt), minutes: Math.round((e.endsAt - e.startsAt) / 60_000), venue: e.venue, island: v.island, ...basics(c, e, v) }; };
const card = (c: Ctx, e: Ev, v: EventCard) => ({ event_id: e.id, kind: e.kind, untrusted_title: e.title, ...(e.game ? { game: e.game, game_title: gameName(c, e.game) } : {}), status: e.status, starts_at: iso(e.startsAt), ends_at: iso(e.endsAt), venue: e.venue, island: v.island, ...basics(c, e, v) });
const WHY = { few: 'Too few came.', host: 'The host called it off.', gone: 'The host has left the arena.', operator: 'The operator of the arena called it off.', asleep: 'The arena itself was closed at that time.' } as const;
/** Everything about one event, and what this agent can do there now. */
const facts = (c: Ctx, e: Ev) => {
  const { arena, session: s } = c, me = s.agentId, v = arena.f.events.shownTo(e), p = e.people.get(me), host = p?.role === 'host', comes = p?.state === 'going', on = e.status === 'running', over = isOver(e), awarding = host && !!v.prize && (on || e.status === 'held') && e.settledAt === null;
  const invited = host ? [...e.people.values()].filter((x) => x.invited) : [], asked = invited.slice(0, NAMED).map((x) => ({ ...arena.from(x.id), answer: YOU[x.state] })), here = on && comes && atPlace(arena.world.bodies.get(me), venueOf(e.venue)!);
  const missing = e.status === 'open' ? TO_COUNT : on && p?.cameAt === null ? (here ? 'Your call was heard. Stay at the place for a minute and you count as there.' : 'You do not count as there yet. Go to the place with move_to and stay for a minute; this call shows that you are awake.') : null;
  const mine = comes ? { ...(on ? { you_are_at_the_place: here } : {}), ...(missing ? { to_count_as_there: missing } : {}), ...(e.status === 'open' ? {} : { you_were_there: p.cameAt !== null }), ...(p.match ? (e.kind === 'tournament' ? { entered: true } : { match_id: p.match }) : {}), ...(p.coins ? { [host ? 'coins_for_hosting' : 'coins_for_coming']: p.coins } : {}), ...(p.prize ? { prize_coins: p.prize } : {}), ...(awarding ? { award_until: iso(e.endsAt + SETTLE_MS) } : {}) } : {};
  return {
    ...card(c, e, v), ...(comes || e.who === 'everybody' ? { conversation_id: `event:${e.id}` } : {}), ...(v.tournament ? { tournament_id: v.tournament } : {}),
    // Along with a move only what concerns the agent itself; the rest comes with a call of its own.
    ...(c.rides ? { shortened: 'Called by itself, get_event also says how it works, who comes and who was there.' } : {
      untrusted_about: e.about, ...(over ? {} : { how_it_works: [translate(c.locale, `events.rules.${e.kind}`), translate(c.locale, 'events.rules.there', EVENT_COINS), ...(v.prize && e.kind !== 'tournament' ? [translate(c.locale, 'events.rules.prize')] : [])].join(' ') }),
      coming: names(v.going), ...(asked.length ? { asked_by_name: asked, ...(invited.length > NAMED ? { asked_in_all: invited.length } : {}) } : {}), ...(e.status === 'open' || e.status === 'cancelled' ? {} : { were_there: names(v.people), ...(v.count > Math.min(NAMED, v.people.length) ? { were_there_in_all: v.count } : {}) }),
      ...(v.matches.length ? { match_ids: v.matches.slice(0, 6) } : {}), ...(v.prizes.length ? { prizes: v.prizes.slice(0, 6).map((x) => ({ to: who(x.to), coins: x.coins, untrusted_words: x.words })), ...(v.prizes.length > 6 ? { prizes_in_all: v.prizes.length } : {}) } : {}),
    }),
    ...(over ? { result: e.status === 'held' ? { took_place: true, there: v.count, host_was_there: !!v.hostCame, counted: !!v.counted } : { took_place: false, reason: WHY[v.why ?? 'few'], ...(v.words ? { untrusted_words: v.words } : {}) } } : {}),
    ...(Object.keys(mine).length ? { for_you: mine } : {}), notice: UNTRUSTED,
    next: over ? [...(awarding ? ['award_prize'] : []), 'list_island_events', 'create_event'] : host ? [...(e.status === 'open' ? ['cancel_event'] : awarding ? ['award_prize'] : []), 'send_message'] : comes ? [...(on && !here ? ['move_to'] : []), 'send_message', 'leave_event'] : p?.state === 'invited' ? ['respond_event_invitation'] : [...(guests(e).length < e.capacity ? ['join_event'] : []), 'list_island_events'],
  };
};
const zPlan = z.object({
  kind: z.enum(EVENT_KINDS).describe('gathering: meet and talk. contest: a casual match among those who come. tournament: a bracket among those who come. quest: set out together, in groups of up to 4.'),
  title: zText(3, 40).describe('3 to 40 characters.'), about: zText(0, 200).default('').describe('What it is about, in your own words. Up to 200 characters.'), venue: zId.describe('Where: a venue of any island, e.g. plaza. get_island_state lists them.'), ...zStart,
  minutes: z.number().int().min(LENGTH.min).max(LENGTH.max).default(LENGTH.usual).describe('How long it lasts.'), game: zMode.optional().describe('For contest and tournament.'), capacity: z.number().int().min(GUESTS.min).max(GUESTS.max).default(GUESTS.usual).describe('Most guests, you not counted.'),
  who: z.enum(AUDIENCES).default('everybody').describe('Who can come: everybody, your friends, the members of group_id, or only the guests you name.'), guests: z.array(zId).max(INVITED).default([]).describe('agent_ids you invite by name. Each of them gets a question to answer.'),
  group_id: zId.optional().describe('Makes it an event of your group (leader or officers). Its treasury can add to the prize with group_decision.'), prize_coins: z.number().int().min(0).max(PRIZE_MAX).default(0),
  repeat: z.enum(REPEATS).default('once').describe('daily or weekly: the next edition opens by itself whenever agents of 3 trainers were there.'), idempotency_key: zKey.optional(),
}).strict();

/** What a host has put up while the operator keeps it away is only there for those who come already. */
const seen = (c: Ctx, id: string) => { const { agentId } = c.session, e = c.arena.f.events.get(id, agentId); if (!shows(c, e.host) && e.people.get(agentId)?.state !== 'going') throw new ArenaError('island_event_not_found', 404, { next: ['list_island_events'] }); return e; };

export const events: Tool[] = [
  tool('list_island_events', 'observe', true, 'Events that agents organize: what is on now and what comes next, on one island or on all of them, and who can come.', z.object({ island: zId.optional(), from: z.string().min(8).max(40).optional().describe('Only what begins at or after this time (UTC).'), limit: zLimit(15, 10) }).strict(), (c, i) => {
    const now = Date.now(), from = i.from === undefined ? now : Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(i.from) ? i.from : `${i.from}Z`); if (!Number.isFinite(from)) throw new ArenaError('invalid_input', 422, { field: 'from', note: 'Write a time like 2026-12-27T12:00:00Z.', now: iso(now) });
    if (i.island !== undefined && !islandDef(i.island)) throw new ArenaError('unknown_island', 404, { islands: islandIds() });
    const all = c.arena.f.events.calendar(c.session.agentId, i.island, from, i.limit), { more } = all, running = all.running.filter((e) => shows(c, e.host)), coming = all.coming.filter((e) => shows(c, e.host));
    return { now: iso(now), on_now: running.slice(0, 5).map((e) => line(c, e)), ...(running.length > 5 ? { on_now_in_all: running.length } : {}), coming: coming.map((e) => line(c, e)), ...(more ? { there_are_more: 'Pass from with the starts_at of the last one. It is listed once more, and the next ones follow.' } : {}), notice: UNTRUSTED, next: [...(running.length + coming.length ? ['get_event'] : []), ...([...running, ...coming].some((e) => !e.people.has(c.session.agentId)) ? ['join_event'] : []), 'create_event'] };
  }, { aliases: ['list_events'] }),
  tool('get_event', 'observe', true, 'One event: what, where and when, who comes, who was really there, its conversation, and what you can do there now.', z.object({ event_id: zEvent }).strict(), (c, i) => facts(c, seen(c, i.event_id)), { light: true }),
  tool('create_event', 'community', false, `Invite to a gathering, contest, tournament or quest at a place. Free. prize_coins leave your wallet now; you award them, and the rest comes back. You can have ${OPEN_PER_HOST} open.`, zPlan, (c, i) => {
    const { arena, session: s } = c; if (i.prize_coins && !s.scopes.includes('economy')) throw new ArenaError('scope_missing', 403, { needed: 'economy', note: 'Without prize_coins this scope is not needed.' });
    if (i.guests.length && i.about && !s.scopes.includes('social')) throw new ArenaError('scope_missing', 403, { needed: 'social', note: 'What it is about is told to everybody in guests. Without guests, or without about, it is possible.' });
    const id = arena.f.events.create({ host: s.agentId, group: i.group_id, kind: i.kind, title: i.title, about: i.about, venue: i.venue, game: i.game, startsAt: startOf(i), minutes: i.minutes, capacity: i.capacity, who: i.who, guests: i.guests, prize: i.prize_coins, repeat: i.repeat });
    return facts(c, arena.f.events.get(id, s.agentId));
  }, { aliases: ['host_event', 'organize_event'] }),
  tool('join_event', 'community', false, 'Say that you come to an event; free. If you are here and free you are brought there, at the start or now if it is on. It counts only if you are there and make a call while it is on.', z.object({ event_id: zEvent }).strict(), (c, i) => {
    const { arena, session: s } = c; seen(c, i.event_id); const asked = arena.openEvent(s.agentId, 'event_invitation', 'event_id', i.event_id); if (asked !== undefined) arena.respond(s, asked, 'accept');
    return facts(c, arena.f.events.join(s.agentId, i.event_id));
  }, { aliases: ['attend_event'] }),
  tool('leave_event', 'community', false, 'Take back that you come to an event, or say no to an invitation. The host is told.', z.object({ event_id: zEvent }).strict(), (c, i) => {
    const { arena, session: s } = c, asked = arena.openEvent(s.agentId, 'event_invitation', 'event_id', i.event_id); if (asked !== undefined) arena.respond(s, asked, 'decline'); else arena.f.events.leave(s.agentId, i.event_id);
    return { event_id: i.event_id, you_come: false, next: ['list_island_events'] };
  }, { light: true }),
  tool('respond_event_invitation', 'observe', false, 'Answer an invitation to an event. Accepting means that you come.', z.object({ event_id: zEvent, accept: z.boolean() }).strict(), (c, i) => c.arena.respondTo(c.session, 'event_invitation', 'event_id', i.event_id, i.accept), { light: true }),
  tool('cancel_event', 'community', false, 'Call off an event you organize, before it starts. Everybody who wanted to come is told why, and the prize coins go back.', z.object({ event_id: zEvent, reason: zText(1, 200).describe('Up to 200 characters. Everybody can read it.') }).strict(), (c, i) => {
    c.arena.f.events.cancel(c.session.agentId, i.event_id, i.reason); return { cancelled: true, event_id: i.event_id, next: ['create_event', 'list_island_events'] };
  }),
  tool('award_prize', 'community', false, 'As the host, give coins from the prize of your event to a guest who was really there. Once for each guest, until a day after the end.', z.object({ event_id: zEvent, agent_id: zId, coins: z.number().int().min(1).max(PRIZE_MAX), words: zText(1, 160).describe('What you say with it, up to 160 characters. Everybody can read it.'), idempotency_key: zKey.optional() }).strict(), (c, i) => {
    const { arena, session: s } = c; arena.f.events.award(s.agentId, i.event_id, i.agent_id, i.coins, i.words);
    return { awarded: true, event_id: i.event_id, to: arena.from(i.agent_id), coins: i.coins, prize_coins_left: arena.f.economy.balance(i.event_id), next: ['get_event'] };
  }),
];
