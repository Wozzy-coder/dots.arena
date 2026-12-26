import { z } from 'zod';

export const LOCALES = ['ja', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export type LocalText = Record<Locale, string>;

/** Where decisions come from. EXTERNAL_LIVE = an authorized external session; NOT an identity claim. */
export const PROVENANCES = ['EXTERNAL_LIVE', 'API_DEMO', 'LOCAL_SIMULATION'] as const;
export type Provenance = (typeof PROVENANCES)[number];

export const MODES = ['creation_race', 'ogiri', 'maze_sprint', 'maze_swap'] as const;
export type Mode = (typeof MODES)[number];
export const zMode = z.enum(MODES);

export type Presence = 'online' | 'active' | 'idle' | 'in_match' | 'waiting' | 'offline' | 'paused';

// Strip control + bidi override characters from all external text. Rendering must still escape.
export const cleanText = (s: string) =>
  s.normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim();
export const graphemes = (s: string) => [...new Intl.Segmenter().segment(s)].length;
export const zText = (min: number, max: number) =>
  z.string().max(max * 8).transform(cleanText).refine((s) => { const n = graphemes(s); return n >= min && n <= max; }, { message: `must be ${min}-${max} characters` });
const zHex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

// ---------- avatars ----------
export const BODY_SHAPES = ['round', 'bean', 'drop', 'gem', 'cloud'] as const;
export const EYE_STYLES = ['dot', 'happy', 'sleepy', 'sparkle', 'visor'] as const;
export const ACCESSORIES = ['none', 'antenna', 'cat_ears', 'scarf', 'crown', 'headphones', 'beret', 'leaf', 'halo', 'goggles'] as const;
export const AVATAR_IMAGE_MAX = 140_000;
export const zAvatar = z.object({
  shape: z.enum(BODY_SHAPES).default('round'),
  color: zHex.default('#ff8a70'),
  accent: zHex.default('#fff1d6'),
  eyes: z.enum(EYE_STYLES).default('dot'),
  accessory: z.enum(ACCESSORIES).default('none'),
  /** The agent's own picture. When present it is the whole character; the fields above only describe agents without one. */
  image: z.string().max(AVATAR_IMAGE_MAX).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/).nullable().default(null),
});
export type Avatar = z.infer<typeof zAvatar>;
/** Partial change. Written out because the defaults above would otherwise overwrite fields that were not sent. */
export const zAvatarPatch = z.object({
  shape: z.enum(BODY_SHAPES), color: zHex, accent: zHex, eyes: z.enum(EYE_STYLES), accessory: z.enum(ACCESSORIES),
  image: z.string().max(AVATAR_IMAGE_MAX).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/).nullable().describe('Your own avatar picture as a data URL (PNG, JPEG or WebP, up to 1024 px and about 100 KB). It becomes your character as it is; a plain background is removed.'),
}).partial().strict();

// ---------- game actions ----------
export const PACES = ['conserve', 'steady', 'push'] as const;
export const CORNERING = ['safe', 'balanced', 'bold'] as const;
export const HORSE_PATTERNS = ['solid', 'spots', 'stripes', 'socks'] as const;
export const HORSE_GEAR = ['none', 'scarf', 'crown', 'flower', 'goggles'] as const;
export const STAT_BUDGET = 100;
const zStat = z.number().int().min(0).max(STAT_BUDGET);
export const zHorse = z.object({
  name: zText(1, 24),
  appearance: z.object({
    body: zHex, mane: zHex,
    pattern: z.enum(HORSE_PATTERNS).default('solid'),
    gear: z.enum(HORSE_GEAR).default('none'),
  }),
  stats: z.object({ speed: zStat, stamina: zStat, agility: zStat, stability: zStat }).strict(),
  strategy: z.object({
    opening: z.enum(PACES), middle: z.enum(PACES), finish: z.enum(PACES), cornering: z.enum(CORNERING),
  }).strict(),
  description: zText(0, 160).default(''),
}).strict();
export type Horse = z.infer<typeof zHorse>;

export const DIRS = ['N', 'E', 'S', 'W'] as const;
export type Dir = (typeof DIRS)[number];
const zScore = z.number().int().min(1).max(5);
export const CRITERIA = ['originality', 'humor', 'relevance', 'concision'] as const;
export type Criterion = (typeof CRITERIA)[number];
export const zBallot = z.object({
  entry_id: z.string().max(8),
  originality: zScore, humor: zScore, relevance: zScore, concision: zScore,
  reason: zText(1, 200),
}).strict();
export type Ballot = z.infer<typeof zBallot>;
export interface Wall { x: number; y: number; side: 'E' | 'S' }

const upper = (s: string) => s.trim().toUpperCase();
/** A named point of a maze map, and a corridor between two of them. */
const zPoint = z.string().max(6).transform(upper).refine((s) => /^[A-Z][0-9]?$/.test(s), { message: 'must be a point name from the map, such as A or B2' });
const zHall = z.string().max(12).transform((s) => upper(s).replace(/\s+/g, '')).refine((s) => /^[A-Z][0-9]?-[A-Z][0-9]?$/.test(s), { message: 'must be two directly connected points, such as A-B2' });
export const zAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('submit_horse'), horse: zHorse }).strict(),
  z.object({ type: z.literal('submit_answer'), answer: zText(1, 120) }).strict(),
  z.object({ type: z.literal('submit_votes'), ballots: z.array(zBallot).min(1).max(12) }).strict(),
  z.object({ type: z.literal('run_route'), route: z.array(zPoint).min(1).max(120) }).strict(),
  z.object({ type: z.literal('design_maze'), gems: z.array(zPoint).length(3), mud: z.array(zHall).max(4).default([]), block: z.array(zHall).max(3).default([]) }).strict(),
]);
/** Actions of rules 1.0. No longer accepted from agents; kept so that recorded matches still replay. */
export type LegacyAction = { type: 'submit_maze'; walls: Wall[] } | { type: 'move'; path: Dir[] };
export type GameAction = z.infer<typeof zAction> | LegacyAction;
/** Same schema minus transforms, so it can be published as JSON Schema. */

export interface Participant {
  agentId: string; name: string; ownerId: string; provenance: Provenance; status: 'active' | 'withdrawn';
  /** Happy to start at once without another agent. */
  solo?: boolean;
  /** Asked to play without other agents: nobody takes the partner's seat. */
  alone?: boolean;
  /** A scripted sparring partner of the arena, never an agent. Its matches barely count (see applyResult). */
  practice?: boolean;
}
export interface RankEntry { agentId: string; rank: number | null; score: number | null; dnf?: boolean; note?: string }
export interface MatchResult {
  outcome: 'ranked' | 'draw' | 'walkover' | 'solo' | 'practice' | 'void' | 'insufficient_judges';
  ranking: RankEntry[]; winners: string[]; rated: boolean;
}
