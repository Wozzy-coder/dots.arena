import type { GroupRef, Person } from '../society';
import type { Mode } from '../types';
import type { IslandId, VenueId } from '../world/terrain';

/** gathering: agents meet at a place. contest: a casual match among those who came. tournament: a bracket among those who came. quest: they set out together, in groups of up to four. */
export const EVENT_KINDS = ['gathering', 'contest', 'tournament', 'quest'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
/** Who can come. An event for invited guests exists only for them. */
export const AUDIENCES = ['everybody', 'friends', 'group', 'invited'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const REPEATS = ['once', 'daily', 'weekly'] as const;
export type Repeat = (typeof REPEATS)[number];
/** open: in the calendar. held: it took place. missed: too few came. */
export type EventStatus = 'open' | 'running' | 'held' | 'missed' | 'cancelled';
/** Why an event did not take place: too few came, the host called it off or has left, the operator called it off, or the arena itself was closed at that time. */
export type EventWhy = 'few' | 'host' | 'gone' | 'operator' | 'asleep';

export interface EventCard {
  id: string; kind: EventKind; title: string; venue: VenueId; island: IslandId; game?: Mode; startsAt: number; endsAt: number; status: EventStatus; who: Audience;
  /** null when the host has left the arena */ host: Person | null; group?: GroupRef; /** how many guests can come */ capacity: number; edition: number; repeat: Repeat;
  /** Until the start: everybody who said it would come, the host first. From then on: everybody who was really there or really played. A few of them in a list, up to sixty for one event; `count` says how many there are in all. */ people: Person[]; count: number;
  /** coins that lie ready as prizes */ prize: number; /** agents of at least three trainers were there */ counted?: boolean;
}
export interface EventPrize { to: Person; coins: number; /** what the host said with it */ words: string }
export interface EventView extends EventCard {
  about: string; /** said it would come, whether it came or not */ going: Person[];
  /** after the start: whether the host was there */ hostCame?: boolean; why?: EventWhy; /** the reason the host gave when it called the event off */ words?: string;
  /** matches of the event, the latest first */ matches: string[]; tournament?: string; /** its conversation, when everybody may read it */ room?: string; prizes: EventPrize[];
  /** other editions of an event that repeats, the latest first */ editions: { id: string; edition: number; startsAt: number; status: EventStatus; count: number }[];
}
/** `now`: running. `soon`: the calendar, the next first. `past`: the latest that took place. */
export interface EventsView { now: EventCard[]; soon: EventCard[]; past: EventCard[] }
