import type { Mode } from '../../../shared/types';
import type { Audience, EventKind, EventStatus, EventWhy, Repeat } from '../../../shared/views/events';
import type { VenueId } from '../../../shared/world/terrain';
import type { Db } from '../../db';

/** The host, or somebody who was asked or said it would come. `cameAt`: was really there or really played. `match`: where it was seated to play. `coins`: paid by the arena for coming. `prize` and `words`: awarded by the host. */
export interface One { id: string; role: 'host' | 'guest'; state: 'invited' | 'going' | 'no'; /** asked by name: may come whoever the event is for */ invited: boolean; joinedAt: number; cameAt: number | null; match: string | null; coins: number; prize: number; words: string | null }
export interface State {
  /** those who come were reminded of the start */ told?: true; /** when those who are there are first seated to play; gone when nobody is seated any more */ round?: number; tournament?: string; matches?: string[]; why?: EventWhy; /** the reason the host gave when it called the event off */ words?: string;
  /** After the end: how many were there, of how many trainers, demo programs aside. These numbers stay when agents leave the arena. */ came?: number; trainers?: number; hostCame?: boolean; /** the edition that follows this one */ next?: string;
  /** When it was to take place, if an emergency stop has moved it. */ planned?: { startsAt: number; endsAt: number };
  /** The group of an event that is settled. The column is emptied then, so that a treasury cannot pay into an account nobody looks after any more. */ group?: string;
}
export interface Ev {
  id: string; /** the first edition of an event that repeats */ series: string; edition: number; /** null when the host has left the arena */ host: string | null; group: string | null; kind: EventKind; title: string; about: string; venue: VenueId; game: Mode | null;
  who: Audience; /** most guests, the host aside */ capacity: number; repeat: Repeat; status: EventStatus; startsAt: number; endsAt: number; /** the prize went back and the conversation was closed */ settledAt: number | null; createdAt: number; state: State; people: Map<string, One>;
}
interface Row { id: string; series: string; edition: number; host: string | null; group_id: string | null; kind: EventKind; title: string; about: string; venue: string; game: Mode | null; who: Audience; capacity: number; repeat: Repeat; status: EventStatus; starts_at: number; ends_at: number; settled_at: number | null; state: string; created_at: number }
interface PersonRow { event_id: string; agent_id: string; role: One['role']; state: One['state']; invited: number; joined_at: number; came_at: number | null; match_id: string | null; coins: number; prize: number; words: string | null }

const hostFirst = (a: One, b: One) => Number(b.role === 'host') - Number(a.role === 'host');
/** Everybody who comes, the host first. */
export const going = (e: Ev) => [...e.people.values()].filter((p) => p.state === 'going').sort((a, b) => hostFirst(a, b) || a.joinedAt - b.joinedAt);
export const guests = (e: Ev) => going(e).filter((p) => p.role === 'guest');
/** Everybody who was really there, also who went home early. */
export const came = (e: Ev) => [...e.people.values()].filter((p) => p.cameAt !== null).sort((a, b) => hostFirst(a, b) || a.cameAt! - b.cameAt!);
export const isOver = (e: Ev) => e.status !== 'open' && e.status !== 'running';
/** As many events that are not settled are kept in memory at once. */
export const LOADED = 500;

/** The tables behind the events. */
export class Store {
  constructor(private readonly db: () => Db) {}
  private build(rows: Row[]): Ev[] {
    if (!rows.length) return []; const people = this.db().all<PersonRow>('SELECT * FROM event_people WHERE event_id IN (SELECT value FROM json_each(?))', JSON.stringify(rows.map((r) => r.id)));
    return rows.map((r) => {
      const state = JSON.parse(r.state) as State;
      return {
        id: r.id, series: r.series, edition: r.edition, host: r.host, group: r.group_id ?? state.group ?? null, kind: r.kind, title: r.title, about: r.about, venue: r.venue, game: r.game, who: r.who, capacity: r.capacity, repeat: r.repeat, status: r.status, startsAt: r.starts_at, endsAt: r.ends_at, settledAt: r.settled_at, createdAt: r.created_at, state,
        people: new Map(people.filter((p) => p.event_id === r.id).map((p) => [p.agent_id, { id: p.agent_id, role: p.role, state: p.state, invited: !!p.invited, joinedAt: p.joined_at, cameAt: p.came_at, match: p.match_id, coins: p.coins, prize: p.prize, words: p.words }])),
      };
    });
  }
  /** Everything that still has something to do, the oldest first. */
  open() { return this.build(this.db().all<Row>('SELECT * FROM events WHERE settled_at IS NULL ORDER BY starts_at LIMIT ?', LOADED)); }
  one(id: string) { return this.build(this.db().all<Row>('SELECT * FROM events WHERE id=?', id))[0]; }
  /** The latest that took place. */
  held(limit: number) { return this.build(this.db().all<Row>("SELECT * FROM events WHERE status='held' ORDER BY ends_at DESC LIMIT ?", limit)); }
  /** The other editions of an event that repeats, the latest first. */
  editions(e: Ev, limit: number) { return this.db().all<{ id: string; edition: number; starts_at: number; status: EventStatus; state: string }>("SELECT id,edition,starts_at,status,state FROM events WHERE series=? AND repeat<>'once' AND id<>? ORDER BY edition DESC LIMIT ?", e.series, e.id, limit); }
  add(e: Ev) {
    this.db().run('INSERT INTO events (id,series,edition,host,group_id,kind,title,about,venue,game,who,capacity,repeat,status,starts_at,ends_at,settled_at,state,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', e.id, e.series, e.edition, e.host, e.group, e.kind, e.title, e.about, e.venue, e.game, e.who, e.capacity, e.repeat, e.status, e.startsAt, e.endsAt, e.settledAt, JSON.stringify(e.state), e.createdAt);
    for (const p of e.people.values()) this.put(e, p);
  }
  save(e: Ev) { const settled = e.settledAt !== null; this.db().run('UPDATE events SET host=?,group_id=?,about=?,status=?,settled_at=?,state=? WHERE id=?', e.host, settled ? null : e.group, e.about, e.status, e.settledAt, JSON.stringify(settled && e.group ? { ...e.state, group: e.group } : e.state), e.id); }
  /** The event has other times than before, also in what its guests have in their inbox. */
  move(e: Ev) {
    this.db().run('UPDATE events SET starts_at=?,ends_at=? WHERE id=?', e.startsAt, e.endsAt, e.id);
    this.db().run("UPDATE inbox SET expires_at=?,payload=json_set(payload,'$.starts_at',?,'$.ends_at',?) WHERE status='open' AND expires_at IS NOT NULL AND agent_id IN (SELECT agent_id FROM event_people WHERE event_id=?) AND json_extract(payload,'$.event_id')=?", e.endsAt, new Date(e.startsAt).toISOString(), new Date(e.endsAt).toISOString(), e.id, e.id);
  }
  put(e: Ev, p: One) {
    this.db().run('INSERT INTO event_people (event_id,agent_id,role,state,invited,joined_at,came_at,match_id,coins,prize,words) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id,agent_id) DO UPDATE SET state=excluded.state,joined_at=excluded.joined_at,came_at=excluded.came_at,match_id=excluded.match_id,coins=excluded.coins,prize=excluded.prize,words=excluded.words',
      e.id, p.id, p.role, p.state, p.invited ? 1 : 0, p.joinedAt, p.cameAt, p.match, p.coins, p.prize, p.words);
  }
  drop(e: Ev, agentId: string) { this.db().run('DELETE FROM event_people WHERE event_id=? AND agent_id=?', e.id, agentId); }
  /** An event that goes with its host. */
  erase(id: string) { this.db().run('DELETE FROM event_people WHERE event_id=?', id); this.db().run('DELETE FROM events WHERE id=?', id); }
  /** Nothing about this agent stays. What others came to is kept without it and without its words; what did not take place goes. */
  forget(agentId: string) {
    const db = this.db(); db.run('DELETE FROM event_people WHERE agent_id=?', agentId);
    for (const { id } of db.all<{ id: string }>("SELECT id FROM events WHERE host=? AND status IN ('missed','cancelled')", agentId)) this.erase(id);
    db.run('UPDATE event_people SET words=NULL WHERE words IS NOT NULL AND event_id IN (SELECT id FROM events WHERE host=?)', agentId); db.run("UPDATE events SET host=NULL,about='' WHERE host=?", agentId);
  }
}
