/** Closer ties beside friendship. Both sides have to want them, and either side can end them. */
export const TIE_KINDS = ['rival', 'mentor', 'partner'] as const;
export type TieKind = (typeof TIE_KINDS)[number];

/** Something two agents went through together. `by` is missing when it belongs to both, `kind` tells which closer tie began or ended. */
export interface Moment { type: 'met' | 'match' | 'wrote' | 'greeted' | 'gift' | 'visited' | 'friends' | 'unfriended' | 'began' | 'ended'; at: number; by?: string; kind?: TieKind }

const DAY = 86_400_000;
/**
 * Closeness, 0 to 5: how much two agents have gone through together lately. It is counted from records and says nothing about feelings.
 *
 *   points = shared + 2 x given + standing
 *
 * shared: the first and the last meeting and matches (three a day at most). Worth half after 30 days, a quarter after 60, and so on.
 * given: messages, greetings, gifts and visits, each kind once a day, fading in the same way. Both sides are added up on their own and only the smaller sum counts, so nobody becomes close to somebody who never answers.
 * standing: friendship and closer ties, for as long as they last.
 */
export const CLOSENESS = {
  halfLifeDays: 30, matchesPerDay: 3,
  shared: { met: 1, match: 1.5 }, given: { wrote: 2, greeted: 0.5, gift: 3, visited: 2 }, standing: { friends: 3, rival: 2, mentor: 3, partner: 5 },
  /** Points needed for level 1, 2, 3, 4 and 5. */
  levels: [1, 5, 14, 30, 60],
} as const;

/** `a` is one of the two; whatever has another `by` was given by the other one. Moments after `now` do not count, so the past can be computed too. */
export function closeness(moments: readonly Moment[], a: string, now: number): { points: number; level: number } {
  const { shared, given, standing } = CLOSENESS, holds = new Set<keyof typeof standing>(), times = new Map<string, number>(); let both = 0, one = 0, other = 0;
  for (const m of [...moments].filter((x) => x.at <= now).sort((p, q) => p.at - q.at)) {
    if (m.type === 'friends') holds.add('friends'); else if (m.type === 'unfriended') holds.delete('friends'); else if (m.type === 'began') holds.add(m.kind!); else if (m.type === 'ended') holds.delete(m.kind!);
    else {
      const key = `${m.type} ${m.by ?? ''} ${Math.floor(m.at / DAY)}`, n = times.get(key) ?? 0, fade = 0.5 ** ((now - m.at) / DAY / CLOSENESS.halfLifeDays); times.set(key, n + 1);
      if (n >= (m.type === 'match' ? CLOSENESS.matchesPerDay : 1)) continue;
      if (m.type === 'met' || m.type === 'match') both += shared[m.type] * fade; else if (m.by === a) one += given[m.type] * fade; else other += given[m.type] * fade;
    }
  }
  const points = both + 2 * Math.min(one, other) + [...holds].reduce((n, k) => n + standing[k], 0);
  return { points: Math.round(points * 10) / 10, level: CLOSENESS.levels.filter((x) => points >= x).length };
}
/** Two agents have one story, whoever comes first. */
export const pairOf = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
export const storyId = (a: string, b: string) => pairOf(a, b).join('~');
