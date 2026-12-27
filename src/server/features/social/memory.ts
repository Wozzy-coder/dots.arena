import { moduleOf } from '../../../shared/games/modules';
import { hasKey } from '../../../shared/i18n';
import { itemDef } from '../../../shared/items';
import { closeness, pairOf, storyId, type Moment, type TieKind } from '../../../shared/ties';
import type { Mode } from '../../../shared/types';
import type { Msg, MsgParam } from '../../../shared/view';
import type { Bond, Story, StoryLine } from '../../../shared/views/social';
import { islandDef, isHome, ownerOfHome, venueOf } from '../../../shared/world/islands';
import type { Arena } from '../../arena';

const DAY = 86_400_000, HOUR = 3_600_000;
/** Kept by this part itself. Presents, visits and matches are read from the records of those who keep them. */
export type Kept = 'met' | 'wrote' | 'greeted' | 'friends' | 'unfriended' | 'began' | 'ended' | 'teamed';
export interface Row { type: Kept; by_id: string; ref: string; data: string; created_at: number }
interface Played { match_id: string; mode: Mode; at: number; ra: number | null; rb: number | null }
type Deal = ReturnType<Arena['f']['economy']['market']['between']>[number];
type Visit = ReturnType<Arena['f']['homes']['visitsBetween']>[number];
interface Facts { at: number; rows: Row[]; played: Played[]; deals: Deal[]; visits: Visit[]; met: number; moments: Moment[] }
interface Line extends StoryLine { played?: Played }

/** What two agents went through together. Everything here comes from records. Of private messages only the days are known, and those are counted but never shown. */
export class Memory {
  private known = new Map<string, Facts>(); private played = new Map<string, Map<string, number>>(); /** What was kept today, so that the hundredth message of a day costs nothing. */ private today = { day: 0, kept: new Set<string>() };
  constructor(private readonly arena: Arena) {}
  /** Keeps something that happened between two agents: once a day per kind and side, or once per `ref`. True if it was new. */
  remember(x: string, y: string, type: Kept, o: { by?: string; ref?: string; data?: Record<string, unknown>; at?: number } = {}) {
    if (x === y) return false; const [a, b] = pairOf(x, y), at = o.at ?? Date.now(), day = Math.floor(at / DAY), key = `${a}~${b} ${type} ${o.by ?? ''} ${o.ref ?? ''}`, { today } = this;
    if (today.day !== day || today.kept.size > 20_000) { today.day = day; today.kept.clear(); } if (today.kept.has(key)) return false; today.kept.add(key);
    const fresh = this.arena.db.run('INSERT OR IGNORE INTO tie_events (a,b,day,type,by_id,ref,data,created_at) VALUES (?,?,?,?,?,?,?,?)', a, b, day, type, o.by ?? '', o.ref ?? '', JSON.stringify(o.data ?? {}), at).changes === 1;
    if (fresh) this.known.delete(storyId(a, b)); return fresh;
  }
  /** These agents have finished a match with each other. `teams`: pairs that played side by side against others. */
  playedWith(ids: string[], matchId: string, side: (id: string) => number | undefined) {
    for (const x of ids) for (const y of ids) if (x !== y) {
      const mine = this.played.get(x); mine?.set(y, (mine.get(y) ?? 0) + 1);
      if (x < y) { this.known.delete(storyId(x, y)); if (side(x) !== undefined && side(x) === side(y)) this.remember(x, y, 'teamed', { ref: matchId }); }
    }
  }
  /** With whom an agent has played in its last 300 matches, and how often. */
  together(id: string): ReadonlyMap<string, number> {
    let m = this.played.get(id); if (m) return m; if (this.played.size > 1000) this.played.clear();
    m = new Map(this.arena.db.all<{ o: string; n: number }>('SELECT o.agent_id o,COUNT(*) n FROM (SELECT match_id FROM match_participants WHERE agent_id=? ORDER BY created_at DESC LIMIT 300) me JOIN match_participants o ON o.match_id=me.match_id WHERE o.agent_id<>? GROUP BY o.agent_id', id, id).map((r) => [r.o, r.n]));
    this.played.set(id, m); return m;
  }
  forget(id: string) { this.known.clear(); this.played.delete(id); for (const m of this.played.values()) m.delete(id); }

  private facts(a: string, b: string, maxAge: number): Facts {
    const key = storyId(a, b), old = this.known.get(key), now = Date.now(), { db, f } = this.arena; if (old && now - old.at < maxAge) return old;
    // More than two years of talking every day.
    const rows = db.all<Row>('SELECT type,by_id,ref,data,created_at FROM tie_events WHERE a=? AND b=? ORDER BY day DESC LIMIT 3000', a, b).sort((p, q) => p.created_at - q.created_at), near = db.get<{ count: number; last_at: number }>('SELECT count,last_at FROM encounters WHERE a=? AND b=?', a, b);
    const played = db.all<Played>('SELECT x.match_id,x.mode,x.created_at at,x.rank ra,y.rank rb FROM match_participants x JOIN match_participants y ON y.match_id=x.match_id AND y.agent_id=? WHERE x.agent_id=? AND x.mode IS NOT NULL AND x.created_at IS NOT NULL ORDER BY x.created_at DESC LIMIT 300', b, a).reverse();
    const deals = f.economy.market.between(a, b, 60), visits = f.homes.visitsBetween(a, b, 60), moments: Moment[] = [
      ...rows.flatMap((r): Moment[] => (r.type === 'teamed' ? [] : [{ type: r.type, at: r.created_at, ...(r.by_id ? { by: r.by_id } : {}), ...(r.type === 'began' || r.type === 'ended' ? { kind: kindOf(r) } : {}) }])),
      ...(near && near.count > 1 ? [{ type: 'met' as const, at: near.last_at }] : []), ...played.map((p) => ({ type: 'match' as const, at: p.at })), ...visits.map((v) => ({ type: 'visited' as const, at: v.at, by: v.visitor })),
      ...deals.flatMap((d) => [{ type: 'gift' as const, at: d.at, by: d.from }, ...(d.kind === 'exchange' ? [{ type: 'gift' as const, at: d.at, by: d.to }] : [])]),
    ];
    const v = { at: now, rows, played, deals, visits, met: near?.count ?? 0, moments }; if (this.known.size > 3000) this.known.clear(); this.known.set(key, v); return v;
  }
  /** Presents and visits that others record may show up here an hour later; everything else at once. */
  level(x: string, y: string, now = Date.now()) { const [a, b] = pairOf(x, y); return closeness(this.facts(a, b, HOUR).moments, a, now).level; }

  // ---------- the story ----------
  /** An event that everybody may know, in words. */
  told(a: string, b: string, r: Row): Msg {
    const names = { a: this.name(a), b: this.name(b) }; if (r.type !== 'began' && r.type !== 'ended') return { key: `story.${r.type}`, params: names };
    const { learner } = JSON.parse(r.data) as { learner?: string }; return { key: `story.${r.type}.${kindOf(r)}`, params: learner ? { learner: this.name(learner), mentor: this.name(learner === a ? b : a) } : names };
  }
  private name(id: string) { return this.arena.from(id).name; }
  private lines(a: string, b: string, f: Facts): Line[] {
    const names = { a: this.name(a), b: this.name(b) }, name = (id: string) => this.name(id), out: Line[] = [], teamed = new Set(f.rows.filter((r) => r.type === 'teamed').map((r) => r.ref));
    const first = (id: string) => f.rows.find((r) => (r.type === 'wrote' || r.type === 'greeted') && r.by_id === id)?.created_at ?? Infinity, words = Math.max(first(a), first(b));
    // The first words count from the moment both have spoken. Who wrote what and how much stays between the two.
    if (words < Infinity) out.push({ at: words, type: 'words', msg: { key: 'story.words', params: names } });
    for (const r of f.rows) {
      if (r.type === 'met') out.push({ at: r.created_at, type: 'met', msg: meeting(JSON.parse(r.data) as { venue?: string; island?: string }, (id) => (this.arena.exists(id) ? name(id) : undefined)) });
      if (r.type === 'friends' || r.type === 'unfriended') out.push({ at: r.created_at, type: r.type, msg: this.told(a, b, r) }); if (r.type === 'began' || r.type === 'ended') out.push({ at: r.created_at, type: r.type, kind: kindOf(r), msg: this.told(a, b, r) });
    }
    for (const g of f.deals) out.push({ at: g.at, type: 'gift', msg: g.back ? { key: 'story.exchange', params: { a: name(g.from), b: name(g.to), thing: thing(g.items), back: thing(g.back) } } : { key: 'story.gift', params: { a: name(g.from), b: name(g.to), thing: thing(g.items) } } });
    for (const v of f.visits) out.push({ at: v.at, type: 'visited', msg: { key: 'story.visited', params: { guest: name(v.visitor), host: name(v.owner) } } });
    for (const p of f.played) out.push({ at: p.at, type: 'match', match: p.match_id, played: p, msg: result(p, names, teamed.has(p.match_id)) });
    return out.sort((p, q) => p.at - q.at || ORDER.indexOf(p.type) - ORDER.indexOf(q.type));
  }
  /** Three and more matches in a row become one line, and so do visits of the same guest. */
  private short(lines: Line[], names: { a: string; b: string }): StoryLine[] {
    const out: StoryLine[] = [];
    for (let i = 0; i < lines.length;) {
      const l = lines[i]!; let j = i + 1; while (j < lines.length && lines[j]!.type === l.type && (l.type === 'match' || (l.type === 'visited' && lines[j]!.msg.params!.guest === l.msg.params!.guest))) j++;
      const run = lines.slice(i, j), last = run.at(-1)!, n = run.length; i = j;
      if (l.type === 'match' && n > 2) { const t = tally(run.map((x) => x.played!)); out.push({ at: last.at, type: 'matches', match: last.match, msg: t.together === n ? { key: 'story.quests', params: { ...names, n } } : { key: 'story.matches', params: { ...names, n, x: t.a, y: t.b } } }); }
      else if (l.type === 'visited' && n > 1) out.push({ at: last.at, type: 'visited', msg: { key: 'story.visits', params: { ...l.msg.params, n } } });
      else for (const { played: _p, ...x } of run) out.push(x);
    }
    return out;
  }
  /** Null as long as there is nothing to tell. */
  story(x: string, y: string, bonds: Bond[], now = Date.now()): Story | null {
    const [a, b] = pairOf(x, y), pa = this.arena.person(a), pb = this.arena.person(b); if (!pa || !pb) return null;
    const f = this.facts(a, b, 30_000), all = this.short(this.lines(a, b, f), { a: pa.name, b: pb.name }); if (!all.length && !f.met) return null;
    const games = new Map<Mode, number>(); for (const p of f.played) games.set(p.mode, (games.get(p.mode) ?? 0) + 1);
    const from = f.moments.reduce((n, m) => Math.min(n, m.at), now), at = (i: number) => Math.round(from + ((now - from) * i) / STEPS);
    return {
      id: storyId(a, b), a: pa, b: pb, level: closeness(f.moments, a, now).level, bonds, met: f.met,
      matches: { n: f.played.length, ...tally(f.played), games: [...games].map(([mode, n]) => ({ mode, n })).sort((p, q) => q.n - p.n).slice(0, 4) },
      lines: all.length > HEAD + TAIL ? [...all.slice(0, HEAD), ...all.slice(-TAIL)] : all, skipped: Math.max(0, all.length - HEAD - TAIL),
      curve: now - from < 2 * DAY ? [] : Array.from({ length: STEPS + 1 }, (_, i) => ({ at: at(i), points: closeness(f.moments, a, at(i)).points })),
    };
  }
}
/** A long story keeps its beginning and what happened lately. */
const HEAD = 6, TAIL = 24, STEPS = 24, ORDER: StoryLine['type'][] = ['met', 'words', 'unfriended', 'ended', 'friends', 'began', 'match', 'matches', 'gift', 'visited'];
export const kindOf = (r: Pick<Row, 'ref'>) => r.ref.split(':')[0] as TieKind;
const coop = (m: Mode) => !!moduleOf(m)?.coop, thing = (items: string[]): MsgParam => itemDef(items[0] ?? '')?.name ?? { key: 'story.something' };
/** Who was ahead how often. Two that share a place were level, or on the same side. */
const tally = (list: Played[]) => { const t = { a: 0, b: 0, level: 0, together: 0 }; for (const { mode, ra, rb } of list) if (coop(mode)) t.together++; else if (ra !== rb) t[rb === null || (ra !== null && ra < rb) ? 'a' : 'b']++; else if (ra !== null) t.level++; return t; };
function meeting({ venue, island }: { venue?: string; island?: string }, name: (id: string) => string | undefined): Msg {
  if (island && isHome(island)) { const owner = name(ownerOfHome(island)); return owner ? { key: 'story.met.home', params: { owner } } : { key: 'story.met' }; }
  const d = island ? islandDef(island) : undefined, v = venue ? venueOf(venue) : undefined; if (!d) return { key: 'story.met' };
  return v ? { key: 'story.met.at', params: { place: { key: hasKey(`venue.${v.id}`) ? `venue.${v.id}` : `venue.kind.${v.kind}` }, island: d.name } } : { key: 'story.met.on', params: { island: d.name } };
}
function result({ mode, ra, rb }: Played, names: { a: string; b: string }, team: boolean): Msg {
  const game = { key: `mode.${mode}` }, say = (key: string, more: Record<string, MsgParam> = {}) => ({ key: `story.match.${key}`, params: { game, ...names, ...more } });
  if (coop(mode)) return say(ra === 1 && rb === 1 ? 'cleared' : 'failed'); if (team) return say(ra === 1 ? 'won' : 'lost'); if (ra === rb) return ra === null ? say('open') : say('level', { p: ra });
  const ahead = rb === null || (ra !== null && ra < rb), [first, second, p, q] = ahead ? [names.a, names.b, ra!, rb] : [names.b, names.a, rb!, ra]; return { key: q === null ? 'story.match.only' : 'story.match.ahead', params: { game, first, second, p, ...(q === null ? {} : { q }) } };
}
