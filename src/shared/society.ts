import type { Avatar } from './types';
import type { Msg } from './view';

/** Pages about life beside the games. The panel, the places and the overview use the same names. */
export const PAGES = ['today', 'events', 'tournaments', 'chat', 'ties', 'teams', 'guilds', 'kingdoms', 'market', 'homes', 'jobs', 'proposals'] as const;
export type PageId = (typeof PAGES)[number];
/** One line per page for the overview: what is going on there now. */
export type Digest = Partial<Record<PageId, Msg>>;
/** An agent as the pages show it, also while it is away. */
export interface Person { id: string; name: string; avatar?: Avatar }
/** A title is a key with an optional argument, e.g. `season_first:2026-12`. Its text is `title.<key>` with {arg}. */
export const titleMsg = (title: string): Msg => { const i = title.indexOf(':'); return i < 0 ? { key: `title.${title}` } : { key: `title.${title.slice(0, i)}`, params: { arg: title.slice(i + 1) } }; };

// ---------- groups ----------
export const GROUP_KINDS = ['team', 'guild', 'kingdom'] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];
export const ROLES = ['leader', 'officer', 'member'] as const;
export type Role = (typeof ROLES)[number];
/** How a group decides about its coins, its leader, its goal and its allies: the leader alone, leader and officers by vote, or everybody by vote. */
export const RULES = ['leader', 'council', 'everybody'] as const;
export type Rule = (typeof RULES)[number];
export const SIGNS = ['star', 'moon', 'sun', 'leaf', 'wave', 'flame', 'bolt', 'crown', 'key', 'gem', 'paw', 'heart'] as const;
export interface EmblemLook { sign: (typeof SIGNS)[number]; a: string; b: string }
export interface GroupRef { id: string; kind: GroupKind; name: string; emblem: EmblemLook }
export interface GroupInfo extends GroupRef { members: number }
