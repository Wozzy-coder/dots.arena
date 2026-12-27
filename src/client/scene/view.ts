import type * as THREE from 'three';
import type { IslandDef, Vec, Venue, VenueId } from '../../shared/world/terrain';
import type { Pose } from './avatars';
import type { Display } from './display';
import type { EngineText, FrameInput, Quality } from './engine';
import type { Particles } from './particles';
import type { Shot } from './rig';
import type { Shape, Solids } from './solid';

/** Where a player is drawn while a match is shown. `glide` = moved exactly as given, `stage` = its bubble may show what it said on stage. */
export interface Placement { x: number; y: number; z: number; heading: number; scale: number; pose: Pose; saddle?: THREE.Object3D; glide?: boolean; stage?: boolean; /** what it says or did, shown above its head */ says?: string; /** how high its eyes are, in its own size, when they have to look over something */ eyes?: number; /** something to read stands in front of its feet, so its name never goes there */ desk?: boolean }
export type Place = (agentId: string, p: Placement) => void;
export interface ViewFrame {
  time: number; dt: number; still: boolean; place: Place; tx: EngineText; name: (agentId: string) => string;
  /** Low quality, and so far away that the simplest shapes will do. */
  far?: boolean;
  /** The player through whose eyes the visitor looks. Nothing of its own may stand in the way. */
  eyes?: string | null;
}
/** Colours an island gives to the games played on it, so that they look at home there. */
export interface Tint { wall: [string, string]; floor: string; trim: string; accent: string; dark: string; light: string }
export interface ViewKit { venue: Venue; tint: Tint; fx: Particles; solids: Solids }
/** Draws the match that is shown at one venue. It only reads: the match, and how far its broadcast is. */
export interface VenueView {
  root: THREE.Object3D;
  update(d: Display | null, f: ViewFrame): void;
  /** A better camera than the fixed one for this moment. `wide` = width of the free part of the screen, as a share of its height. */
  shot?(d: Display, wide?: number): Partial<Shot> | null;
  /** One text above the venue, e.g. the question everybody answers. The first line is a heading. Without `at` it stands still under the header. */
  card?(d: Display, tx: EngineText): { text: string; /** in small letters below */ note?: string; at?: { x: number; y: number; z: number } } | null;
  /** Direction somebody looks who is carried, e.g. a rider: body and gaze. */
  facing?(agentId: string): { body: number; ahead: number } | null;
  dispose?(): void;
}
/** Light and air of an island. Colours are CSS colours. */
export interface Air {
  sky: { top: string; low: string; glow: string; sun: [number, number, number]; stars?: boolean };
  /** null = no sea in sight, e.g. inside a room */
  sea: { near: string; deep: string; far: string; foam: string } | null; fog: string;
  hemi: { up: string; down: string; power: number }; sun: { color: string; power: number; from: [number, number, number] };
}
export interface IslandScene {
  root: THREE.Object3D; air: Air; tint: Tint;
  /** Camera positions: `home` for the whole island, and one per venue. A venue without one gets a sensible default. */
  shots: Partial<Record<'home' | VenueId, Shot>>;
  /** Where the name of a venue floats. Default: 3.2 m above its centre. */
  signs?: Partial<Record<VenueId, { x?: number; y?: number; z?: number }>>;
  /** What the camera must not enter, besides the obstacles of the island's data. */
  shapes?: Shape[];
  /** Radius of the coast at an angle, for the sea. */
  coast?: Coast;
  update?(time: number, dt: number, still: boolean, f: FrameInput): void;
  quality?(q: Quality): void;
}
export interface Coast { r: number; waves: [n: number, height: number, phase: number][] }
export type BuildIsland = (def: IslandDef) => IslandScene;
export const venueFrom = (def: IslandDef, id: VenueId) => def.venues.find((v) => v.id === id)!;
export type { Vec };
