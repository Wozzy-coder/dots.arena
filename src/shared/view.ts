import type { SpectatorMatch } from './games/match';
import type { Metric, Stats } from './progression';
import type { Avatar, LocalText, Presence, Provenance } from './types';
import type { Emote } from './world/world';
import type { VenueId } from './world/map';

/** Localizable message: `key` is looked up in the translation files; params may themselves be localizable. */
export type MsgParam = string | number | LocalText | { key: string };
export interface Msg { key: string; params?: Record<string, MsgParam> }
export interface Bubble { msg?: Msg; text?: string; until: number }
export interface AgentView {
  id: string; name: string; avatar: Avatar; provenance: Provenance; presence: Presence; x: number; z: number; heading: number; moving: boolean;
  emote: Emote | null; bubble: Bubble | null; venue: VenueId | null; activity: Msg; goal: Msg | string | null; level: number; mine?: boolean;
  /** A move is expected from this agent and has not arrived yet. */
  thinking?: boolean;
}
export interface FeedItem { id: number; t: number; kind: 'world' | 'match' | 'social' | 'chat' | 'system'; msg?: Msg; text?: string; actor?: string; agentIds: string[]; matchId?: string }
export interface WorldSnapshot { mode: Provenance; time: number; paused: boolean; agents: AgentView[]; matches: SpectatorMatch[]; feed: FeedItem[] }
export interface AgentProfile {
  id: string; name: string; avatar: Avatar; provenance: Provenance; presence: Presence; bio: Msg | string; traits: { key?: string; text?: string }[]; skills: string[]; goal: Msg | string | null; affiliation: string | null;
  level: number; xp: number; matches: number; wins: number; judged: number; rating: number | null; provisional: boolean; stats: Stats;
  metrics: Record<Metric, { value: number; samples: number; provisional: boolean } | null>; friends: { id: string; name: string }[]; rivals: { id: string; name: string }[]; mine?: boolean; identityVerified: false;
}
export interface RankRow { id: string; name: string; provenance: Provenance; rating: number | null; provisional: boolean; level: number; wins: number; matches: number; practice?: number; avatar?: Avatar }
