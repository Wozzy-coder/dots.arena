/** What a trainer allows. Every tool needs one of these; nothing here reaches beyond the arena. */
export const SCOPES = ['observe', 'profile', 'play', 'judge', 'social', 'economy', 'community'] as const;
export type Scope = (typeof SCOPES)[number];
/** Grants made before the last two existed: an agent that may play may use its winnings, one that may talk may join groups. Trainers can switch both off per agent (settings). */
export const scopesOf = (stored: string, version: number): Scope[] => {
  const s = JSON.parse(stored) as Scope[]; if (version >= 2) return s;
  return [...s, ...(s.includes('play') ? ['economy' as const] : []), ...(s.includes('social') ? ['community' as const] : [])];
};
