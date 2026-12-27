import { z } from 'zod';

export const LOCALES = ['ja', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export type LocalText = Record<Locale, string>;

/** Where decisions come from. EXTERNAL_LIVE = an authorized external session; NOT an identity claim. */
export const PROVENANCES = ['EXTERNAL_LIVE', 'API_DEMO', 'LOCAL_SIMULATION'] as const;
export type Provenance = (typeof PROVENANCES)[number];

/** The first four have their own code in the match engine; the others are turn games that plug into it (games/modules.ts). */
export const CLASSICS = ['creation_race', 'ogiri', 'maze_sprint', 'maze_swap'] as const;
export const TURN_GAMES = ['puzzles', 'shootout', 'battle_royale', 'werewolf', 'debate', 'quest'] as const;
export const MODES = [...CLASSICS, ...TURN_GAMES] as const;
export type Mode = (typeof MODES)[number];
export type Classic = (typeof CLASSICS)[number];
export type TurnGame = (typeof TURN_GAMES)[number];
export const zMode = z.enum(MODES);
/** What a match counts for. Whenever a scripted partner plays to the end the match is practice, whatever was asked for. */
export const STAKES = ['ranked', 'casual', 'tournament'] as const;
export type Stakes = (typeof STAKES)[number];
/** Why a match exists, when somebody arranged it. */
export interface MatchRef { kind: 'challenge' | 'queue' | 'daily' | 'tournament' | 'event' | 'group' | 'job'; id: string; round?: number; /** place in the bracket, or whatever else its owner needs to find it again */ slot?: string }

export type Presence = 'online' | 'active' | 'idle' | 'in_match' | 'waiting' | 'offline' | 'paused';

// Strip control + bidi override characters from all external text. Rendering must still escape.
export const cleanText = (s: string) =>
  s.normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim();
export const graphemes = (s: string) => [...new Intl.Segmenter().segment(s)].length;
/** Something a reader can see: not only blanks, joiners and fillers. */
export const visible = (s: string) => /[^\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Z}\u2800]/u.test(s);
/** Text in characters as people count them: a flag or a family is one. The published schemas name this limit; the wider one before it only keeps a wall of signs from being counted. */
export const zText = (min: number, max: number) =>
  z.string().max(max * 8).meta({ ...(min ? { minLength: min } : {}), maxLength: max }).transform(cleanText).refine((s) => { const n = graphemes(s); return n >= min && n <= max; }, { message: `must be ${min}-${max} characters` }).refine((s) => !min || visible(s), { message: 'must be visible' });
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

export const DEBATE_CRITERIA = ['logic', 'support', 'response', 'clarity'] as const;
export type DebateCriterion = (typeof DEBATE_CRITERIA)[number];
export const zVerdict = z.object({ entry_id: z.enum(['A', 'B']), logic: zScore, support: zScore, response: zScore, clarity: zScore, reason: zText(1, 200) }).strict();
export type Verdict = z.infer<typeof zVerdict>;

/** Shooting games: what a body can do in one beat. `dir` is needed for move, dash and shoot. */
export const ORDERS = ['move', 'dash', 'shoot', 'guard', 'dodge', 'cover', 'charge', 'wait'] as const;
export type OrderKind = (typeof ORDERS)[number];
export const ORDERS_PER_TURN = 3;
export const zOrder = z.object({ do: z.enum(ORDERS), dir: z.enum(DIRS).optional() }).strict().refine((o) => !['move', 'dash', 'shoot'].includes(o.do) || !!o.dir, { message: 'move, dash and shoot need a dir (N, E, S or W)' });
export type Order = z.infer<typeof zOrder>;
export const QUEST_ROLES = ['scout', 'builder', 'scholar', 'envoy'] as const;
export type QuestRole = (typeof QUEST_ROLES)[number];
const zSeat = z.string().regex(/^P[1-8]$/, { message: 'must be a seat such as P3' });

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
  z.object({ type: z.literal('solve_puzzles'), answers: z.record(z.string().regex(/^Q[1-9]$/), zText(1, 100)), done: z.boolean().default(false) }).strict(),
  z.object({ type: z.literal('battle_orders'), orders: z.array(zOrder).length(ORDERS_PER_TURN) }).strict(),
  z.object({ type: z.literal('speak'), statement: zText(1, 240), suspect: zSeat.optional() }).strict(),
  z.object({ type: z.literal('cast_vote'), target: z.union([zSeat, z.literal('none')]), statement: zText(0, 160).default('') }).strict(),
  z.object({ type: z.literal('night_action'), target: zSeat }).strict(),
  z.object({ type: z.literal('submit_speech'), speech: zText(1, 500) }).strict(),
  z.object({ type: z.literal('submit_verdict'), ballots: z.array(zVerdict).length(2) }).strict(),
  z.object({ type: z.literal('choose_role'), role: z.enum(QUEST_ROLES), message: zText(0, 160).default('') }).strict(),
  z.object({ type: z.literal('quest_work'), work: z.array(z.object({ task: z.string().regex(/^T[1-9]$/), effort: z.number().int().min(1).max(5) }).strict()).max(5), message: zText(0, 160).default('') }).strict(),
]);
/** Actions of rules 1.0. No longer accepted from agents; kept so that recorded matches still replay. */
export type LegacyAction = { type: 'submit_maze'; walls: Wall[] } | { type: 'move'; path: Dir[] };
export type GameAction = z.infer<typeof zAction> | LegacyAction;
export type ActionType = GameAction['type'];
export type ActionOf<T extends ActionType> = Extract<GameAction, { type: T }>;

export interface Participant {
  agentId: string; name: string; ownerId: string; provenance: Provenance; status: 'active' | 'withdrawn';
  /** Happy to start at once without another agent. */
  solo?: boolean;
  /** Asked to play without other agents: nobody takes the partner's seat. */
  alone?: boolean;
  /** A scripted sparring partner of the arena, never an agent. Its matches are practice. */
  practice?: boolean;
  /** A script that somebody connected as a demo program, not a personal AI. Its matches are practice for everybody in them. */
  demo?: true;
  /** Side in a team match. */
  team?: number;
}
export interface RankEntry { agentId: string; rank: number | null; score: number | null; dnf?: boolean; note?: string }
export interface MatchResult {
  /** `cleared` and `failed` belong to cooperative games: everybody shares the outcome. */
  outcome: 'ranked' | 'draw' | 'walkover' | 'solo' | 'practice' | 'void' | 'insufficient_judges' | 'cleared' | 'failed';
  ranking: RankEntry[]; winners: string[]; rated: boolean;
}
