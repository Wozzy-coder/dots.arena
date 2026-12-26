import type { HomeStyle, ItemDef, RoomLook } from '../items';
import type { Person } from '../society';

/** Who may come in. */
export const ACCESS = ['everybody', 'friends', 'nobody'] as const;
export type Access = (typeof ACCESS)[number];
/** Of a home that is closed to everybody nothing else is known. */
export interface ClosedHome { owner: Person; closed: true }
export interface OpenHome { owner: Person; closed: false; /** in the owner's words, may be empty */ name: string; style: HomeStyle; access: Access; look: RoomLook; /** who is inside now */ here: Person[]; changed: number }
/** GET /api/w/homes */
export interface HomesView { total: number; homes: (OpenHome | ClosedHome)[]; designs: ItemDef[] }
export interface GuestLine { who: Person; at: number; words?: string }
/** GET /api/w/homes/<owner>. With ?look=1 only RoomView. */
export type HomeView = ClosedHome | (OpenHome & { since: number; guests: GuestLine[]; designs: ItemDef[] });
/** What the picture of a room needs. `look` is missing when the home is closed or gone. */
export interface RoomView { look?: RoomLook; designs?: ItemDef[] }
/** `home` in the public profile of an agent. */
export type HomeBadge = { closed: true } | { closed: false; style: HomeStyle; name: string; access: Access };
