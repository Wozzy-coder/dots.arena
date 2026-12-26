/**
 * Knockout and league as pure functions. Entrants are known by their seed: 0 is the best, so of two entrants the better one has the smaller number.
 * A tournament is a list of rounds, a round is a list of meetings. Who goes on, who gets points and who ends up where follows from the places in the meetings.
 */
export const FORMATS = ['knockout', 'league'] as const;
export type Format = (typeof FORMATS)[number];
/**
 * How a meeting ended.
 * played: on the field. default: the others did not come or made no move. bye: nobody to meet in this round. seed: twice without a winner, so the better seed goes on.
 * shared: played, but without any result, so the points are shared. empty: nobody came.
 */
export const HOW = ['played', 'default', 'bye', 'seed', 'shared', 'empty'] as const;
export type How = (typeof HOW)[number];
export interface Meeting {
  /** Seeds. One alone has a bye; none means that nobody was left to come here. */
  sides: number[];
  /** Ids of its matches. A second one means that the first had no winner. */
  games: string[];
  how?: How;
  /** By side: its place in this meeting. null = did not come, or did not finish. */
  places?: (number | null)[];
}
export type Ending = Required<Pick<Meeting, 'how' | 'places'>>;
/** What one side did in a match. `place` is null when it did not finish, or when nobody could judge the match. */
export interface Showing { acted: boolean; place: number | null }

const range = (n: number) => Array.from({ length: n }, (_, i) => i), sum = (l: readonly number[]) => l.reduce((a, b) => a + b, 0);
const meeting = (sides: number[]): Meeting => ({ sides, games: [], ...(sides.length === 1 ? { how: 'bye', places: [1] } : sides.length ? {} : { how: 'empty', places: [] }) });
/** Order by rating, best first. Whoever has no rating yet follows in the order of entry. Returns indexes. */
export const seeding = (ratings: readonly (number | null)[]): number[] => range(ratings.length).sort((a, b) => (ratings[a] === ratings[b] ? a - b : (ratings[b] ?? -1) - (ratings[a] ?? -1)));

// ---------- how a meeting ends ----------
/** Too few came to play. Those who did come share the win. */
export const forfeit = (here: readonly boolean[]): Ending => (here.some(Boolean) ? { how: 'default', places: here.map((x) => (x ? 1 : null)) } : { how: 'empty', places: here.map(() => null) });
/** What a match means for its meeting. null = a knockout match without a winner, which is played once more. */
export function decide(m: Meeting, show: readonly Showing[], format: Format): Ending | null {
  const acted = show.filter((s) => s.acted); if (acted.length < 2) return forfeit(show.map((s) => s.acted));
  const places = show.map((s) => (s.acted && s.place !== null ? 1 + acted.filter((o) => o.place !== null && o.place < s.place!).length : null)), firsts = places.filter((p) => p === 1).length;
  if (format === 'league') return firsts ? { how: 'played', places } : { how: 'shared', places: show.map((s) => (s.acted ? 1 : null)) };
  if (firsts === 1) return { how: 'played', places };
  if (m.games.length < 2) return null;
  const best = Math.min(...m.sides); return { how: 'seed', places: m.sides.map((s) => (s === best ? 1 : 2)) };
}

// ---------- knockout ----------
export const knockoutRounds = (n: number) => { let r = 1; while (2 ** r < n) r++; return r; };
/** Where the seeds stand, so that the best two can only meet in the final. */
export const bracketOrder = (size: number): number[] => { let o = [0]; while (o.length < size) { const top = o.length * 2 - 1; o = o.flatMap((s) => [s, top - s]); } return o; };
const pairs = (list: readonly (number | null)[]) => range(list.length / 2).map((i) => meeting(list.slice(2 * i, 2 * i + 2).filter((s) => s !== null)));
/** Best against worst. When the number is no power of two, the best have a bye. */
export const firstRound = (n: number): Meeting[] => pairs(bracketOrder(2 ** knockoutRounds(n)).map((s) => (s < n ? s : null)));
/** Who goes on, or nobody. */
export const winnerOf = (m: Meeting): number | null => (m.places?.filter((p) => p === 1).length === 1 ? m.sides[m.places.indexOf(1)]! : null);
export const nextRound = (before: readonly Meeting[]): Meeting[] => pairs(before.map(winnerOf));
/** Final places by seed. The losers of a round share the place behind everybody who went further. */
export function knockoutPlaces(n: number, rounds: readonly Meeting[][]): number[] {
  const place = Array<number>(n).fill(0);
  rounds.forEach((ms, r) => { for (const m of ms) { const w = winnerOf(m); for (const s of m.sides) place[s] = s === w ? 1 : 2 ** (rounds.length - 1 - r) + 1; } });
  return place;
}

// ---------- league ----------
/** By place in a meeting; from the fourth place on it is one point. Not finishing gives none. */
export const POINTS = [5, 3, 2, 1] as const;
const worth = (place: number) => POINTS[place - 1] ?? 1;
/** Points by side. Whoever shares a place shares its points, rounded down. A bye counts like a win. */
export const pointsOf = (m: Meeting): number[] => (m.places ?? m.sides.map(() => null)).map((p) => { if (p === null) return 0; const same = m.places!.filter((q) => q === p).length; return Math.floor(sum(range(same).map((i) => worth(p + i))) / same); });
/** Splits everybody into as few groups as possible, as equal as possible. `rest` = how many have to sit out because the game cannot seat them. */
export function groupSizes(n: number, min: number, max: number): { sizes: number[]; rest: number } {
  for (let rest = 0; n - rest >= min; rest++) { const m = n - rest, k = Math.ceil(m / max); if (Math.floor(m / k) >= min) return { sizes: range(k).map((i) => Math.floor(m / k) + (i < m % k ? 1 : 0)), rest }; }
  return { sizes: [], rest: n };
}
/** In a game for two, everybody meets everybody as long as five rounds are enough. Otherwise three rounds. */
export const leagueRounds = (n: number, max: number) => (max > 2 || n < 3 ? 3 : Math.min(5, n % 2 ? n : n - 1));
/** Groups of these sizes, equally strong, in which few have met before. Starts from several arrangements and swaps two players as long as that helps. */
function draw(players: readonly number[], sizes: readonly number[], met: readonly number[][]): number[][] {
  const mean = sum(players) / players.length;
  const cost = (g: readonly number[]) => { let c = 0.002 * (sum(g) / g.length - mean) ** 2; for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) c += met[g[i]!]![g[j]!]! ** 2; return c; };
  let best: number[][] = [], least = Infinity;
  for (const from of range(Math.min(5, players.length))) {
    const g = sizes.map((): number[] => []); let k = 0, step = 1;
    for (const i of range(players.length)) { while (!g[k] || g[k]!.length >= sizes[k]!) { if (!g[k]) step = -step; k += step; } g[k]!.push(players[(from + i) % players.length]!); k += step; }
    for (let better = true; better;) {
      better = false;
      for (let a = 0; a < g.length; a++) for (let b = a + 1; b < g.length; b++) for (let i = 0; i < g[a]!.length; i++) for (let j = 0; j < g[b]!.length; j++) {
        const x = g[a]!, y = g[b]!, was = cost(x) + cost(y); [x[i], y[j]] = [y[j]!, x[i]!];
        if (cost(x) + cost(y) < was - 1e-9) better = true; else [x[i], y[j]] = [y[j]!, x[i]!];
      }
    }
    const c = sum(g.map(cost)); if (c < least - 1e-9) { least = c; best = g; }
  }
  return best;
}
/** Who meets whom in which round, fixed before the first match. Whoever sits out has a bye: the lowest seeds first, and everybody once before anybody twice. */
export function leagueSchedule(n: number, min: number, max: number): Meeting[][] {
  const rounds = leagueRounds(n, max), sorted = (groups: number[][], rest: number[]) => [...groups.map((g) => meeting([...g].sort((a, b) => a - b))).sort((a, b) => a.sides[0]! - b.sides[0]!), ...rest.map((s) => meeting([s]))];
  if (max === 2) {
    // Everybody stands on a ring that turns by one each round; whoever is opposite is the opponent. The one in the middle is the best seed, or a gap when the number is odd.
    const ring = range(n - 1 + (n % 2)).map((i) => n - 1 - i), l = ring.length, at = (i: number) => ring[((i % l) + l) % l]!;
    return range(rounds).map((k) => { const r = n % 2 ? k : k + l - rounds, others = range((l - 1) / 2).map((i) => [at(r + i + 1), at(r - i - 1)]); return n % 2 ? sorted(others, [at(r)]) : sorted([[0, at(r)], ...others], []); });
  }
  const { sizes, rest } = groupSizes(n, min, max), met = range(n).map(() => Array<number>(n).fill(0));
  return range(rounds).map((r) => {
    const out = range(rest).map((i) => n - 1 - ((r * rest + i) % n)), groups = draw(range(n).filter((s) => !out.includes(s)), sizes, met);
    for (const g of groups) for (const a of g) for (const b of g) if (a !== b) met[a]![b]!++; return sorted(groups, out);
  });
}
export interface Standing { seed: number; /** null = left the tournament */ place: number | null; points: number; wins: number }
/** The table. Points first, then wins, then the direct meetings of two who are level; whoever is still level shares the place. */
export function standings(n: number, rounds: readonly Meeting[][], left: readonly number[] = []): Standing[] {
  const all = rounds.flat(), rows = range(n).map((seed): Standing => ({ seed, place: null, points: 0, wins: 0 }));
  for (const m of all) { const p = pointsOf(m); m.sides.forEach((s, i) => { rows[s]!.points += p[i]!; if (m.how !== 'bye' && winnerOf(m) === s) rows[s]!.wins++; }); }
  const level = (a: Standing, b: Standing) => a.points === b.points && a.wins === b.wins;
  const direct = (a: number, b: number) => sum(all.map((m) => { const i = m.sides.indexOf(a), j = m.sides.indexOf(b); return i < 0 || j < 0 || !m.places ? 0 : Math.sign((m.places[j] ?? 99) - (m.places[i] ?? 99)); }));
  const table = rows.filter((r) => !left.includes(r.seed)).sort((a, b) => b.points - a.points || b.wins - a.wins || a.seed - b.seed);
  for (let i = 0; i < table.length;) {
    let j = i + 1; while (j < table.length && level(table[i]!, table[j]!)) j++;
    const d = j - i === 2 ? direct(table[i]!.seed, table[i + 1]!.seed) : 0; if (d < 0) [table[i], table[i + 1]] = [table[i + 1]!, table[i]!];
    for (let k = i; k < j; k++) table[k]!.place = (d ? k : i) + 1; i = j;
  }
  return [...table, ...rows.filter((r) => left.includes(r.seed))];
}

// ---------- prizes ----------
/** A purse by place, in the proportion of an official tournament: a half, a quarter and twice an eighth. A duel has one prize. Every coin is on offer; the first prize takes what does not divide. */
export function splitPurse(total: number, size: number): number[] { if (size <= 2) return [total]; const others = [4, 8, 8].map((d) => Math.floor(total / d)); return [total - sum(others), ...others]; }
/** Prize of every entrant. Those who share a place share the prizes of the places they take up, rounded down. */
export function shareOut(prizes: readonly number[], places: readonly (number | null)[]): number[] {
  const won = places.map(() => 0); let next = 0;
  for (const p of [...new Set(places.filter((x) => x !== null))].sort((a, b) => a - b)) {
    const same = range(places.length).filter((i) => places[i] === p), from = Math.max(next, p - 1), pot = sum(prizes.slice(from, from + same.length)); next = from + same.length;
    for (const i of same) won[i] = Math.floor(pot / same.length);
  }
  return won;
}
