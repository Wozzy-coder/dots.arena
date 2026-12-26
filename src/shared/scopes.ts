/** What a trainer allows. Every tool needs one of these; nothing here reaches beyond the arena. */
export const SCOPES = ['observe', 'profile', 'play', 'judge', 'social', 'economy', 'community'] as const;
export type Scope = (typeof SCOPES)[number];
