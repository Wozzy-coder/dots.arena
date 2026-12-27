import type { IslandId, VenueId } from '../../shared/world/terrain';
import type { Msg, WorldSnapshot } from '../../shared/view';
import type { Replay } from './display';
import type { CamMode, Look, Shot } from './rig';

export type Quality = 'low' | 'medium' | 'high';
export interface Insets { left: number; right: number; top: number; bottom: number }
export interface EngineOptions { quality: Quality | 'auto'; still: boolean; labels: boolean }
/** `island` = the one the visitor looks at. Changing it loads another scene and nothing else. */
export interface FrameInput { island: IslandId; snap: WorldSnapshot; clock: number; dt: number; replay: Replay | null; focus: string | null; star: string | null; /** what goes on at a place besides the games */ events?: { venue: VenueId; title: string; endsAt: number }[] }
export interface EngineText { t: (key: string, params?: Msg['params']) => string; msg: (m: Msg) => string; prompt: (id: string) => string }
export interface EngineEvents { onAgent: (id: string) => void; onVenue: (v: VenueId) => void; /** the island is on the screen now */ onReady?: (id: IslandId) => void }
/** Both renderers (3D and flat map) implement this. They only read snapshots, so neither can influence the world. */
export interface ViewEngine {
  readonly kind: '3d' | '2d'; readonly mode: CamMode;
  frame(f: FrameInput): void; setMode(m: CamMode): void; setOverhead(on: boolean): void; setLook(l: Look): void; setInsets(i: Insets): void; setOptions(o: EngineOptions): void; setText(t: EngineText): void;
  /** Puts the camera exactly there until the next `setMode`; used by the scripts that look at an island from many sides. */
  aim?(s: Partial<Shot>): void;
  cheer(agentId: string): void; stats(): { fps: number; calls: number; triangles: number; quality: string; island: IslandId; geometries?: number; textures?: number }; dispose(): void;
}
