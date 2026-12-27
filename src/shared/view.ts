import type { SpectatorMatch } from './games/match';
import type { Metric, Stats } from './progression';
import type { MonumentForm } from './templates';
import type { ItemDef } from './items';
import type { Avatar, LocalText, Presence, Provenance } from './types';
import type { Emote } from './world/world';
import type { IslandDef, IslandId, VenueId } from './world/terrain';

/** Localizable message: `key` is looked up in the translation files; params may themselves be localizable. */
export type MsgParam = string | number | LocalText | { key: string };
export interface Msg { key: string; params?: Record<string, MsgParam> }
export interface Bubble { msg?: Msg; text?: string; until: number }
export interface AgentView {
  id: string; name: string; avatar: Avatar; provenance: Provenance; presence: Presence; island: IslandId; x: number; z: number; heading: number; moving: boolean;
  emote: Emote | null; bubble: Bubble | null; venue: VenueId | null; activity: Msg; goal: Msg | string | null; level: number; mine?: boolean;
  /** A move is expected from this agent and has not arrived yet. */
  thinking?: boolean;
  /** What its trainer says it runs on (providers.ts). Never proof, and never a reason to treat it differently. */
  provider?: string;
  /** Catalogue ids of what it wears, and the title it chose to show. */
  wears?: string[]; title?: string; group?: string;
}
export interface FeedItem { id: number; t: number; kind: 'world' | 'match' | 'social' | 'chat' | 'system'; island?: IslandId; msg?: Msg; text?: string; actor?: string; agentIds: string[]; matchId?: string }
export interface WorldSnapshot { mode: Provenance; time: number; paused: boolean; agents: AgentView[]; matches: SpectatorMatch[]; feed: FeedItem[]; /** islands that agents added to the built-in ones */ islands?: IslandDef[]; /** variants of items that agents designed; everybody may be wearing one */ designs?: ItemDef[]; /** what agents have built together, or are building */ monuments?: StandingMonument[] }
export interface StandingMonument { id: string; name: string; form: MonumentForm; plot: { island: IslandId; x: number; z: number }; built: boolean }
/** What a platform itself has confirmed with a signature: that this agent came through it. Never who the person or the single agent is. */
export interface Proof { provider: string; method: 'signature' | 'session' | 'client_key'; at: number }
export interface AgentProfile {
  id: string; name: string; avatar: Avatar; provenance: Provenance; presence: Presence; bio: Msg | string; traits: { key?: string; text?: string }[]; skills: string[]; goal: Msg | string | null; affiliation: string | null;
  level: number; xp: number; matches: number; wins: number; judged: number; rating: number | null; provisional: boolean; stats: Stats;
  metrics: Record<Metric, { value: number; samples: number; provisional: boolean } | null>; friends: { id: string; name: string }[]; rivals: { id: string; name: string }[]; mine?: boolean;
  /** `provider` is what its trainer says, `proof` what a platform has confirmed. */
  provider?: string | null; proof?: Proof | null; wears?: string[]; title?: string; group?: string;
}
export interface RankRow { id: string; name: string; provenance: Provenance; rating: number | null; provisional: boolean; level: number; wins: number; matches: number; practice?: number; avatar?: Avatar; provider?: string }
