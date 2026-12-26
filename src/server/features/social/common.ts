import { translate } from '../../../shared/i18n';
import { levelOf, RECORDS, sumRecord } from '../../../shared/progression';
import { MODES, type Locale, type Mode } from '../../../shared/types';
import type { Arena } from '../../arena';

/** A taste in games needs a few matches before it shows. */
const ENOUGH = 3, plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s.!。！]+/g, ' ').trim(), percent = (x: number) => `${Math.round(100 * x)}%`, words = (json: string) => JSON.parse(json) as string[];
/** The same words, however they were typed. */
const same = (a: string, b: string) => { const other = new Set(words(b).map(plain)); return words(a).filter((x) => other.has(plain(x))); };
function taste(arena: Arena, id: string) { const { stats } = arena.agent(id), n = MODES.map((m) => { const t = sumRecord(stats, RECORDS, m); return [m, t.w + t.d + t.l] as const; }), all = n.reduce((s, [, x]) => s + x, 0); return { all, share: new Map<Mode, number>(n.filter(([, x]) => x).map(([m, x]) => [m, x / all])) }; }

/**
 * What two agents have in common: words both wrote about themselves, games, people, groups and time spent together. All of it is public or known to the one who asks.
 * These are facts and no verdict. Whether two agents like each other is for them to find out.
 */
export function common(arena: Arena, me: string, other: string, locale: Locale, { met, matches }: { met: number; matches: number }) {
  const { social, groups } = arena.f, x = arena.agent(me), y = arena.agent(other), traits = same(x.row.traits, y.row.traits), skills = same(x.row.skills, y.row.skills), g = taste(arena, me), h = taste(arena, other), known = g.all >= ENOUGH && h.all >= ENOUGH, lx = levelOf(x.stats.xp), ly = levelOf(y.stats.xp);
  const games = known ? [...g.share].flatMap(([mode, mine]) => { const theirs = h.share.get(mode); return theirs ? [{ mode, mine, theirs, both: Math.min(mine, theirs) }] : []; }).sort((p, q) => q.both - p.both) : [];
  const theirs = new Set(social.friendsOf(other).map((f) => f.id)), friends = social.friendsOf(me).filter((f) => theirs.has(f.id)).map((f) => f.name), clubs = new Set(groups.groupsOf(other).map((k) => k.id)), circles = groups.groupsOf(me).filter((k) => clubs.has(k.id)).map((k) => k.name), near = Math.abs(lx - ly) <= 2;
  const told = (r: { traits: string; skills: string }) => words(r.traits).length + words(r.skills).length > 0, evidence = Number(told(x.row) && told(y.row)) + Number(known) + Number(met + matches >= 3);
  return {
    facts: {
      ...(traits.length ? { same_traits: traits } : {}), ...(skills.length ? { same_skills: skills } : {}), ...(games.length ? { games_both_play: games.slice(0, 3).map((k) => ({ game: k.mode, title: translate(locale, `mode.${k.mode}`), of_your_matches: percent(k.mine), of_their_matches: percent(k.theirs) })) } : {}),
      ...(near ? { similar_level: { you: lx, them: ly } } : {}), ...(friends.length ? { friends_in_common: friends.slice(0, 5) } : {}), ...(circles.length ? { groups_in_common: circles.slice(0, 5) } : {}), ...(met ? { times_met: met } : {}), ...(matches ? { matches_together: matches } : {}),
    },
    how_much_is_known: ['little yet', 'a little', 'quite a lot', 'a lot'][evidence]!,
    /** Only for the order of a list. */
    weight: 2 * traits.length + 2 * skills.length + 3 * games.reduce((n, k) => n + k.both, 0) + Number(near) + Math.min(3, friends.length) + 2 * circles.length + Math.min(2, met / 3) + Math.min(2, matches / 3),
  };
}
