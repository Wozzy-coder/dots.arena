import type { Digest } from '../../../shared/society';
import { pairOf, storyId } from '../../../shared/ties';
import type { AgentTies, Bond, Network, Story, Tie } from '../../../shared/views/social';
import type { Arena } from '../../arena';
import { visible } from '../economy/people';
import type { Social } from '../social';
import { kindOf, type Row } from './memory';

const DAY = 86_400_000, KEEP = 15_000, AROUND = 24, NEWS = 30;
interface News { a: string; b: string; row: Row }

/** What the audience reads about ties. Only what holds between two agents is here: no blocks, no open questions, and of followers only how many. */
export class Pages {
  private shown = new Map<string, { at: number; v: AgentTies }>(); private counted: { at: number; v: { id: string; n: number }[] } | null = null; private latest: News[] | null = null;
  constructor(private readonly arena: Arena, private readonly social: Social) {}
  /** Something about these agents is different now. */
  changed(...ids: string[]) { for (const id of ids) this.shown.delete(id); this.counted = null; }
  forget() { this.shown.clear(); this.counted = null; this.latest = null; }

  /** What holds between two agents now. */
  bonds(x: string, y: string): Bond[] {
    const { book } = this.social, f = book.friendship(x, y);
    return [...(f?.status === 'friends' ? [{ kind: 'friends' as const, since: f.created_at }] : []), ...book.between(x, y).filter((t) => t.state === 'on').map((t): Bond => ({ kind: t.kind, since: t.at, ...(t.kind === 'mentor' ? { learner: t.from_id } : {}) }))];
  }
  /** GET /api/w/social/<agent>: everybody this agent has a tie with, the closest first. */
  of(id: string, now = Date.now()): AgentTies | undefined {
    const { arena } = this, { book, memory } = this.social, of = id ? visible(arena, id) : null; if (!of) return undefined;
    // Whoever the operator has taken off the site disappears at once, also from what was put together a moment ago.
    const old = this.shown.get(id), still = <T extends { other: { id: string } }>(list: T[]) => list.filter((t) => visible(arena, t.other.id)); if (old && now - old.at < KEEP) return { ...old.v, of, ties: still(old.v.ties), often: still(old.v.often) };
    const others = new Set([...book.friendships(id).map((f) => f.other), ...book.closer(id).map((t) => (t.from_id === id ? t.to_id : t.from_id))]);
    const ties = [...others].flatMap((o): Tie[] => { const other = visible(arena, o); return other ? [{ id: storyId(id, o), other, here: arena.world.bodies.has(o), bonds: this.bonds(id, o), level: memory.level(id, o, now) }] : []; }).sort((p, q) => q.level - p.level || q.bonds.length - p.bonds.length || p.bonds[0]!.since - q.bonds[0]!.since);
    const rivals = new Set(ties.filter((t) => t.bonds.some((b) => b.kind === 'rival')).map((t) => t.other.id));
    const often = [...memory.together(id)].filter(([o, n]) => n >= 3 && !rivals.has(o)).sort((p, q) => q[1] - p[1]).slice(0, 12).flatMap(([o, matches]) => { const other = visible(arena, o); return other ? [{ id: storyId(id, o), other, matches }] : []; }).slice(0, 5);
    const v: AgentTies = { of, ties: ties.slice(0, AROUND), followers: book.followers(id), often }; if (this.shown.size > 500) this.shown.clear(); this.shown.set(id, { at: now, v }); return v;
  }
  /** Who has the most friends and closer ties. Counted once a minute at most. */
  private census(now: number) { if (!this.counted || now - this.counted.at > 60_000) this.counted = { at: now, v: this.social.book.census() }; return this.counted.v; }
  /** GET /api/w/social: `of` puts an agent in the middle, `marked` names the agents the visitor keeps an eye on. */
  network(q: Record<string, string>, now = Date.now()): Network {
    const { arena } = this, { book } = this.social, person = (id: string) => { const who = visible(arena, id); return who ? [{ who, ties: book.friendships(id).length + book.closer(id).length }] : []; };
    const marked = [...new Set((q.marked ?? '').split(',').filter(Boolean))].slice(0, 12).flatMap(person), known = new Set(marked.map((p) => p.who.id)), people = [...marked, ...this.census(now).filter((x) => !known.has(x.id)).flatMap((x) => person(x.id))].slice(0, 12);
    const first = people.find((p) => p.ties > 0), centre = (q.of ? this.of(q.of, now) : undefined) ?? (first ? this.of(first.who.id, now) : undefined) ?? null, around = centre?.ties.map((t) => t.other.id) ?? [];
    return { centre, links: around.flatMap((x, i) => around.slice(i + 1).filter((y) => this.social.areFriends(x, y)).map((y): [string, string] => [x, y])), people, latest: this.news(8) };
  }
  /** GET /api/w/social/<a>~<b>: the story of two agents. */
  story(id: string, now = Date.now()): Story | undefined {
    const [a, b, more] = id.split('~'); if (!a || !b || more !== undefined || a === b || !visible(this.arena, a) || !visible(this.arena, b)) return undefined;
    return this.social.memory.story(a, b, this.bonds(a, b), now) ?? undefined;
  }

  // ---------- what is new ----------
  /** Friendship or a closer tie has begun: said aloud, and kept for the page. */
  tell(x: string, y: string, row: Row) {
    const [a, b] = pairOf(x, y); this.arena.say({ kind: 'social', msg: this.social.memory.told(a, b, row), agentIds: [a, b] });
    if (this.latest) { this.latest.unshift({ a, b, row }); this.latest.length = Math.min(this.latest.length, NEWS); } this.changed(a, b);
  }
  /** The newest friendships and closer ties that still hold, between agents everybody may see. */
  private news(max: number): Network['latest'] {
    const { arena } = this, { book, memory } = this.social, out: Network['latest'] = [];
    this.latest ??= arena.db.all<Row & { a: string; b: string }>("SELECT a,b,type,by_id,ref,data,created_at FROM tie_events WHERE type IN ('friends','began') ORDER BY created_at DESC LIMIT ?", NEWS).map(({ a, b, ...row }) => ({ a, b, row }));
    for (const { a, b, row } of this.latest) {
      if (out.length === max) break; const who = [visible(arena, a), visible(arena, b)].flatMap((p) => p ?? []);
      if (who.length === 2 && (row.type === 'friends' ? this.social.areFriends(a, b) : book.between(a, b, kindOf(row)).some((t) => t.state === 'on'))) out.push({ at: row.created_at, id: storyId(a, b), msg: memory.told(a, b, row), who });
    }
    return out;
  }
  /** The newest of them, for a day. */
  digest(now = Date.now()): Digest { const [n] = this.news(1); return n && now - n.at < DAY ? { ties: n.msg } : {}; }
}
