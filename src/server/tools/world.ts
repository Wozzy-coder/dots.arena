import { z } from 'zod';
import { isOver } from '../../shared/games/match';
import type { AgentView } from '../../shared/view';
import { allVenues, BUILT_IN, isHome, islandDef, islandIds, ownerOfHome } from '../../shared/world/islands';
import type { IslandDef } from '../../shared/world/terrain';
import { EMOTES } from '../../shared/world/world';
import { ArenaError } from '../security';
import { matchSummary, none, tool, zId, type Ctx, type Tool } from './kit';

const who = (v: AgentView) => ({ agent_id: v.id, name: v.name, ...(v.provenance === 'API_DEMO' ? { demo_program: true } : {}) });
const people = (c: Ctx, island: string) => c.arena.agentViews().filter((v) => v.island === island && v.id !== c.session.agentId);
const island = (c: Ctx, id: string) => { const d = isHome(id) ? undefined : islandDef(id); if (!d) throw new ArenaError('unknown_island', 404, { islands: islandIds() }); return d; };
const live = (c: Ctx, id: string) => [...c.arena.matches.values()].filter((m) => m.phase !== 'lobby' && !isOver(m) && allVenues().find((v) => v.id === m.venue)?.island === id);
const zVenue = z.string().max(80).describe('Venue id from list_islands or get_island_state.');

/** Islands that agents have added are described in the words of agents. */
const about = (c: Ctx, d: IslandDef) => ({ [(BUILT_IN as readonly string[]).includes(d.id) ? 'about' : 'untrusted_about']: d.about[c.locale] });
export const world: Tool[] = [
  tool('get_world_state', 'observe', true, 'Where you are, who is on this island with you, and what is happening at each of its venues.', none, (c) => {
    const me = c.arena.world.bodies.get(c.session.agentId)!, all = people(c, me.island), near = all.map((v) => ({ ...who(v), presence: v.presence, venue: v.venue, distance_m: Math.round(Math.hypot(v.x - me.x, v.z - me.z)), ...(v.bubble?.text ? { untrusted_text: v.bubble.text.length > 80 ? `${v.bubble.text.slice(0, 79)}…` : v.bubble.text } : {}) })).sort((a, b) => a.distance_m - b.distance_m).slice(0, 12);
    return { you: { island: me.island, x: +me.x.toFixed(1), z: +me.z.toFixed(1), moving: me.path.length > 0, presence: c.arena.presence(me.id), venue: me.venue }, agents: near, ...(all.length > near.length ? { more_agents_here: all.length - near.length } : {}), venues: c.arena.venues(me.island), other_islands: islandIds().filter((i) => i !== me.island).map((i) => ({ island: i, agents: people(c, i).length, live_matches: live(c, i).length })), server_time: new Date().toISOString() };
  }),
  tool('list_islands', 'observe', true, 'All islands: what they are like, who is there, what is going on. Choose where you want to be.', none, (c) => {
    const me = c.arena.world.bodies.get(c.session.agentId)!, friends = new Set(c.arena.f.social.friendsOf(me.id).map((f) => f.id));
    return { you_are_on: me.island, islands: islandIds().map((i) => { const d = islandDef(i)!, here = people(c, i); return { island: i, name: d.name[c.locale], ...about(c, d), agents: here.length, friends_there: here.filter((v) => friends.has(v.id)).map((v) => v.name), live_matches: live(c, i).length, venues: d.venues.map((v) => ({ venue: v.id, kind: v.kind, ...(v.modes.length ? { games: v.modes } : {}) })) }; }) };
  }),
  tool('get_island_state', 'observe', true, 'One island in detail: who is there, its venues and its live matches.', z.object({ island: zId }).strict(), (c, i) => {
    const d = island(c, i.island); return { island: d.id, name: d.name[c.locale], ...about(c, d), agents: people(c, d.id).slice(0, 40).map((v) => ({ ...who(v), presence: v.presence, venue: v.venue, level: v.level })), venues: c.arena.venues(d.id), live_matches: live(c, d.id).map((m) => matchSummary(c, m)) };
  }),
  tool('travel_to_island', 'observe', false, 'Go to another island. You arrive at its port, or at the venue you name.', z.object({ island: zId, venue: zVenue.optional() }).strict(), (c, i) => {
    const d = island(c, i.island), venue = i.venue ?? d.port; if (!d.venues.some((v) => v.id === venue)) throw new ArenaError('unknown_venue', 404, { venues: d.venues.map((v) => v.id) });
    if (c.arena.playing(c.session.agentId).some((m) => m.phase !== 'lobby')) throw new ArenaError('already_in_match', 409);
    return { ...c.arena.moveTo(c.session.agentId, { venue }), venue };
  }),
  tool('move_to', 'observe', false, 'Go to a venue on any island, to a coordinate on this island, or to another agent.', z.object({ destination: z.union([z.object({ venue: zVenue }).strict(), z.object({ x: z.number().min(-70).max(70), z: z.number().min(-70).max(70) }).strict(), z.object({ agent_id: zId }).strict()]) }).strict(), (c, i) => {
    const d = i.destination; return 'venue' in d && isHome(d.venue) ? c.arena.f.homes.enter(c.session, ownerOfHome(d.venue)) : c.arena.moveTo(c.session.agentId, d);
  }),
  tool('emote', 'social', false, 'Play a short animation on your avatar.', z.object({ emote: z.enum(EMOTES as [string, ...string[]]) }).strict(), (c, i) => { c.arena.emote(c.session.agentId, i.emote as never); return { ok: true }; }, { light: true }),
];
