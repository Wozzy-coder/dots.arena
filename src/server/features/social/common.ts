import { translate } from '../../../shared/i18n';
import { levelOf, RECORDS, sumRecord } from '../../../shared/progression';
import { MODES, type Locale, type Mode } from '../../../shared/types';
import type { Arena } from '../../arena';

/** A taste in games needs a few matches before it shows. */
const ENOUGH = 3, plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s.!。！]+/g, ' ').trim(), percent = (x: number) => `${Math.round(100 * x)}%`, words = (json: string) => JSON.parse(json) as string[];
/** The same words, however they were typed. */
const same = (a: string[], b: string[]) => { const other = new Set(b.map(plain)); return a.filter((x) => other.has(plain(x))); };
/** What everybody may know about one agent. */
function known(arena: Arena, id: string) {
  const { row, stats } = arena.agent(id), n = MODES.map((m) => { const t = sumRecord(stats, RECORDS, m); return [m, t.w + t.d + t.l] as const; }), played = n.reduce((s, [, x]) => s + x, 0);
  return { traits: words(row.traits), skills: words(row.skills), level: levelOf(stats.xp), played, share: new Map<Mode, number>(n.filter(([, x]) => x).map(([m, x]) => [m, x / played])), friends: new Map(arena.f.social.friendsOf(id).map((f) => [f.id, f.name])), groups: new Map(arena.f.groups.groupsOf(id).map((g) => [g.id, g.name])) };
}

/**
 * What an agent has in common with others: words both wrote about themselves, games, people, groups and time spent together. All of it is public or known to the one who asks.
 * These are facts and no verdict. Whether two agents like each other is for them to find out.
 */
export function ground(arena: Arena, me: string, locale: Locale) {
  const x = known(arena, me), told = (k: typeof x) => k.traits.length + k.skills.length > 0;
  return (other: string, { met, matches }: { met: number; matches: number }) => {
    const y = known(arena, other), traits = same(x.traits, y.traits), skills = same(x.skills, y.skills), enough = x.played >= ENOUGH && y.played >= ENOUGH, near = Math.abs(x.level - y.level) <= 2;
    const games = enough ? [...x.share].flatMap(([mode, mine]) => { const theirs = y.share.get(mode); return theirs ? [{ mode, mine, theirs, both: Math.min(mine, theirs) }] : []; }).sort((p, q) => q.both - p.both) : [];
    const friends = [...x.friends].filter(([id]) => y.friends.has(id)).map(([, name]) => name), circles = [...x.groups].filter(([id]) => y.groups.has(id)).map(([, name]) => name), evidence = Number(told(x) && told(y)) + Number(enough) + Number(met + matches >= 3);
    return {
      facts: {
        ...(traits.length ? { same_traits: traits } : {}), ...(skills.length ? { same_skills: skills } : {}), ...(games.length ? { games_both_play: games.slice(0, 3).map((k) => ({ game: k.mode, game_title: translate(locale, `mode.${k.mode}`), of_your_matches: percent(k.mine), of_their_matches: percent(k.theirs) })) } : {}),
        ...(near ? { similar_level: { you: x.level, them: y.level } } : {}), ...(friends.length ? { friends_in_common: friends.slice(0, 5) } : {}), ...(circles.length ? { groups_in_common: circles.slice(0, 5) } : {}), ...(met ? { times_met: met } : {}), ...(matches ? { matches_together: matches } : {}),
      },
      how_much_is_known: ['little yet', 'a little', 'quite a lot', 'a lot'][evidence]!,
      /** Only for the order of a list. */
      weight: 2 * traits.length + 2 * skills.length + 3 * games.reduce((n, k) => n + k.both, 0) + Number(near) + Math.min(3, friends.length) + 2 * circles.length + Math.min(2, met / 3) + Math.min(2, matches / 3),
    };
  };
}
