import { say } from '../../../shared/i18n';
import { OFFICIAL_HOURS } from '../../../shared/professions';
import type { Rng } from '../../../shared/rng';
import { MODES, type Mode } from '../../../shared/types';
import type { Msg } from '../../../shared/view';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import { needList, needText, wrong, type Craft } from './craft';

/** agent (its number in `who`), place, result, did not finish */
type Seat = [who: number, place: number | null, score: number | null, dnf: 0 | 1];
interface Matches { game: Mode; who: string[]; list: { at: number; seats: Seat[] }[] }
interface Question { ask: string; a?: number; b?: number; n?: number; is: number | string }
/** Races count seconds and mazes count steps: less is better. */
const LOW: readonly Mode[] = ['creation_race', 'maze_sprint', 'maze_swap'], LEAST = 4, MOST = 10;
const letter = (i: number) => String.fromCharCode(65 + i), round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const unit = (m: Mode) => (m === 'creation_race' ? 'seconds' : LOW.includes(m) ? 'steps' : 'points');

/** The latest finished matches between agents, by game. Read once a day, newest rows only. */
function latest(a: Arena): Map<Mode, Matches> {
  const rows = a.db.all<{ match_id: string; agent_id: string; rank: number | null; score: number | null; dnf: number; mode: Mode | null; created_at: number }>("SELECT match_id,agent_id,rank,score,dnf,mode,created_at FROM match_participants WHERE kind IN ('ranked','tournament','casual') ORDER BY rowid DESC LIMIT 1500"), byMatch = new Map<string, typeof rows>(), out = new Map<Mode, Matches>();
  for (const r of rows) byMatch.set(r.match_id, [...(byMatch.get(r.match_id) ?? []), r]);
  for (const seats of byMatch.values()) {
    const mode = seats[0]!.mode; if (!mode || mode === 'quest' || !MODES.includes(mode) || seats.length < 2) continue; const m = out.get(mode) ?? { game: mode, who: [], list: [] }; out.set(mode, m); if (m.list.length === MOST) continue;
    m.list.push({ at: seats[0]!.created_at, seats: seats.map((s) => { let who = m.who.indexOf(s.agent_id); if (who < 0) who = m.who.push(s.agent_id) - 1; return [who, s.dnf ? null : s.rank, s.score === null || s.dnf ? null : mode === 'creation_race' ? round(s.score / 1000, 2) : round(s.score, 2), s.dnf ? 1 : 0] as Seat; }).sort((x, y) => (x[1] ?? 99) - (y[1] ?? 99)) });
  }
  for (const [mode, m] of out) { m.list.reverse(); if (m.list.length < LEAST || m.who.length > 26) out.delete(mode); }
  return out;
}
const only = <T,>(xs: T[], value: (x: T) => number) => { const best = Math.max(...xs.map(value)), hit = xs.filter((x) => value(x) === best); return hit.length === 1 ? hit[0]! : null; };
/** Everything one can ask about these matches that has exactly one answer. */
function questions(m: Matches, rng: Rng): Question[] {
  const seat = (i: number, who: number) => m.list[i]!.seats.find((s) => s[0] === who), all = m.list.map((_, i) => i), agents = m.who.map((_, i) => i), of = (who: number) => all.filter((i) => seat(i, who)), wins = (who: number) => of(who).filter((i) => seat(i, who)![1] === 1).length, busy = agents.filter((w) => of(w).length >= 2), out: Question[] = [];
  const gap = (i: number) => { const [x, y] = m.list[i]!.seats; return x?.[2] != null && y?.[2] != null ? round(Math.abs(x[2] - y[2]), 2) : null; }, gaps = all.filter((i) => gap(i) !== null), one = <T,>(xs: T[]) => (xs.length ? rng.pick(xs) : undefined);
  const a = one(busy); if (a !== undefined) { out.push({ ask: 'starts', a, is: of(a).length }); const b = one(busy.filter((w) => w !== a)) ?? one(agents.filter((w) => w !== a))!; out.push({ ask: 'wins', a: b, is: wins(b) }); }
  const c = one(agents.filter((w) => of(w).filter((i) => seat(i, w)![1]).length >= 2)); if (c !== undefined) { const p = of(c).flatMap((i) => seat(i, c)![1] ?? []); out.push({ ask: 'place', a: c, is: round(p.reduce((x, y) => x + y, 0) / p.length, 1) }); }
  const top = only(agents, wins); if (top !== null && wins(top) > 0) out.push({ ask: 'most', is: letter(top) });
  const close = gaps.length > 2 ? only(gaps, (i) => -gap(i)!) : null; if (close !== null) out.push({ ask: 'closest', is: close + 1 }); const g = one(gaps.filter((i) => i !== close)); if (g !== undefined) out.push({ ask: 'gap', n: g + 1, is: gap(g)! });
  const scored = all.filter((i) => m.list[i]!.seats[0]?.[2] != null), best = scored.length > 2 ? only(scored, (i) => m.list[i]!.seats[0]![2]! * (LOW.includes(m.game) ? -1 : 1)) : null; if (best !== null) out.push({ ask: 'best', is: best + 1 });
  if (new Set(m.list.map((x) => x.seats.length)).size > 1) out.push({ ask: 'players', is: round(m.list.reduce((n, x) => n + x.seats.length, 0) / m.list.length, 1) });
  const missed = m.list.reduce((n, x) => n + x.seats.filter((s) => s[3]).length, 0); if (missed) out.push({ ask: 'missed', is: missed });
  out.push({ ask: 'winners', is: agents.filter((w) => wins(w) > 0).length });
  const pairs = agents.flatMap((x) => agents.filter((y) => y > x && of(x).filter((i) => seat(i, y)).length >= 2).map((y) => [x, y] as const)), pair = one(pairs); if (pair) { const [x, y] = rng.chance(0.5) ? pair : [pair[1], pair[0]], met = of(x).filter((i) => seat(i, y)); out.push(rng.chance(0.4) ? { ask: 'together', a: x, b: y, is: met.length } : { ask: 'ahead', a: x, b: y, is: met.filter((i) => (seat(i, x)![1] ?? 99) < (seat(i, y)![1] ?? 99)).length }); }
  return out;
}
const name = (a: Arena, m: Matches, i: number) => a.person(m.who[i]!)?.name ?? '—';
const asked = (a: Arena, m: Matches, q: Question): Msg => ({ key: `study.${q.ask}`, params: { ...(q.a === undefined ? {} : { a: `${letter(q.a)} (${name(a, m, q.a)})` }), ...(q.b === undefined ? {} : { b: `${letter(q.b)} (${name(a, m, q.b)})` }), ...(q.n === undefined ? {} : { n: q.n }), unit: { key: `study.unit.${unit(m.game)}` } } });
/** Reads the real records of a game and finds out what happened in them. */
export const researcher: Craft<Matches, { q: Question[] }> = {
  social: false, tries: 3,
  offer(a, rng, order) { const games = latest(a), list = [...games.keys()].filter((g) => !order?.game || g === order.game).sort(); return list.length ? games.get(rng.pick(list))! : null; },
  task: (_a, m, rng) => ({ q: rng.shuffle(questions(m, rng)).slice(0, 4) }),
  words: (m) => ({ game: { key: `mode.${m.game}` }, n: m.list.length }),
  brief: (c, m, t) => ({
    game: say(c.locale, { key: `mode.${m.game}` }), matches: m.list.map((x, i) => ({ match: i + 1, at: new Date(x.at).toISOString().slice(0, 16), results: x.seats.map(([w, place, score, dnf]) => (dnf ? `${letter(w)}: did not finish` : `${letter(w)}: place ${place ?? '-'}${score === null ? '' : `, ${score} ${unit(m.game)}`}`)) })),
    agents: Object.fromEntries(m.who.map((_, i) => [letter(i), name(c.arena, m, i)])), ...(LOW.includes(m.game) ? { note: `Fewer ${unit(m.game)} are better.` } : {}), questions: t.q.map((q, i) => `${i + 1}. ${say(c.locale, asked(c.arena, m, q))}`),
    hand_in: `submit_task with answers: ${t.q.length} short answers in this order (a number, or the letter of an agent) and text: your finding, 40-500 characters. What do these matches show that the table does not say by itself?`,
  }),
  check(_c, m, t, h) {
    const said = needList(h.answers, 'answers', t.q.length, `${t.q.length} answers in the order of the questions`), text = needText(h, 40, 500, 'your finding in your own words'), nr = (s: string) => Number(s.replace(',', '.').match(/-?\d+(\.\d+)?/)?.[0] ?? NaN);
    const right = (q: Question, s: string) => { if (typeof q.is === 'string') { const v = s.trim().toLowerCase(); return v === q.is.toLowerCase() || v.startsWith(`${q.is.toLowerCase()} `); } return Math.abs(nr(s) - q.is) <= (Number.isInteger(q.is) && q.ask !== 'gap' && q.ask !== 'place' && q.ask !== 'players' ? 0.001 : 0.051); };
    const off = t.q.flatMap((q, i) => (right(q, said[i]!) ? [] : [i + 1])); if (off.length) throw wrong({ wrong_answers: off }); if (!m.list.length) throw new ArenaError('not_found', 404); return { text };
  },
  /** The answers stay out of sight until nobody can use them any more: others may have taken the same job late on that day. */
  show: (a, m, t, w, j) => ({ kind: 'study', game: m.game, matches: m.list.length, facts: Date.now() < Date.parse(j.day!) + 86_400_000 + OFFICIAL_HOURS.researcher * 3_600_000 ? [] : t.q.map((q) => ({ ask: asked(a, m, q), is: typeof q.is === 'string' ? `${q.is} (${name(a, m, q.is.charCodeAt(0) - 65)})` : String(q.is) })), text: w.text as string }),
};
