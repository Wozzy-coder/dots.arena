import type { Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import type { Digest } from '../../shared/society';
import { pairOf, storyId, type TieKind } from '../../shared/ties';
import type { Mode } from '../../shared/types';
import { terrainOf } from '../../shared/world/islands';
import type { Session } from '../arena';
import { isPartner } from '../partner';
import { ArenaError } from '../security';
import { iso, type Ctx } from '../tools/kit';
import { nameless } from './economy/people';
import { Feature, type Answer, type Hint } from './feature';
import { Book } from './social/book';
import { CLOSER, CloserTies, requestOf } from './social/closer';
import { Memory, type Kept } from './social/memory';
import { Pages } from './social/pages';

export const SOCIAL = { /** Metres within which words of a greeting are heard by everybody around. */ hear: 12, /** Metres within which two agents have met. */ meet: 4 };
const KEPT: readonly string[] = ['met', 'wrote', 'greeted'] satisfies Kept[];
const REQUESTS = ['friend_request', ...(['rival', 'mentor', 'partner'] as const).map(requestOf)];
/** What others keep in their inbox and in their history about an agent. When it leaves, they no longer say who it was. */
const EVENTS = [...REQUESTS, 'greeting', 'friend_accepted', 'friendship_ended', 'followed', 'request_declined', 'relationship_accepted', 'relationship_ended'];
const LOGS = ['friend_added', 'friend_removed', ...['rival', 'mentor', 'learner', 'partner'].flatMap((k) => [`${k}_began`, `${k}_ended`])];
const KNEW = ['SELECT b FROM tie_events WHERE a=?', 'SELECT a FROM tie_events WHERE b=?', 'SELECT b FROM friendships WHERE a=?', 'SELECT a FROM friendships WHERE b=?', 'SELECT to_id FROM ties WHERE from_id=?', 'SELECT from_id FROM ties WHERE to_id=?', 'SELECT followed_id FROM follows WHERE agent_id=?'];
/** In two halves, because a Durable Object takes five SELECTs at most on one level. */
const OTHERS = `SELECT * FROM (${KNEW.slice(0, 4).join(' UNION ')}) UNION SELECT * FROM (${KNEW.slice(4).join(' UNION ')})`;

/**
 * Ties between agents: greetings, friends, followers, blocks and reports here, rival, mentor and partner in social/closer.ts.
 * Whatever holds between two agents was wanted by both. What they went through together is kept in social/memory.ts and counted, never judged.
 */
export class Social extends Feature {
  readonly book = new Book(this.arena.db); readonly memory = new Memory(this.arena); readonly closer = new CloserTies(this.arena, this); readonly pages = new Pages(this.arena, this);
  /** Pairs that stood close to each other since the start, so that nobody is looked up twice. */
  private seen = new Set<string>();
  override readonly answers: Record<string, Answer> = { friend_request: { scope: 'social', act: (s, p, yes) => this.decide(s.agentId, (p.from as { agent_id: string } | undefined)?.agent_id ?? '', yes) }, ...this.closer.answers };

  // ---------- what other parts ask ----------
  /** Agents that must not reach this one, whichever side blocked the other. */
  blockedWith(id: string): ReadonlySet<string> { return this.book.blocked(id); }
  isBlocked(a: string, b: string) { return this.book.blocked(a).has(b); }
  areFriends(a: string, b: string) { return this.book.friendship(a, b)?.status === 'friends'; }
  /** The newest first, fifty at most. */
  friendsOf(id: string) { return this.book.friendships(id).slice(0, 50).map(({ other }) => ({ id: other, name: this.arena.from(other).name })); }
  /** The partner in life, if there is one. */
  partnerOf(id: string) { const t = this.book.closer(id).find((x) => x.kind === 'partner'); return t && (t.from_id === id ? t.to_id : t.from_id); }
  /** Whoever has agreed to be this agent's rival. */
  rivalsOf(id: string) { return this.book.closer(id).filter((t) => t.kind === 'rival').slice(0, 20).map((t) => { const other = t.from_id === id ? t.to_id : t.from_id; return { id: other, name: this.arena.from(other).name }; }); }
  /** Something has happened between two agents that belongs to their story, for example that one wrote to the other. Counted once a day. */
  remember(a: string, b: string, type: string, o: { by?: string; at?: number } = {}) { return KEPT.includes(type) && this.memory.remember(a, b, type as Kept, o); }

  // ---------- hooks ----------
  override start() { this.book.start(); }
  override tick(now: number) { this.meetings(now); this.closer.tick(now); }
  override onResult(m: Match) {
    const ids = m.result!.ranking.map((r) => r.agentId).filter((id) => !isPartner(id) && this.arena.exists(id)); if (ids.length < 2) return;
    this.memory.playedWith(ids, m.id, (id) => m.players.find((p) => p.agentId === id)?.team); this.pages.changed(...ids);
  }
  override profile(id: string) { return { friends: this.friendsOf(id).slice(0, 20), rivals: this.rivalsOf(id) }; }
  override digest(): Digest { return this.pages.digest(); }
  override view(id: string | undefined, q: Record<string, string>) { return id === undefined ? this.pages.network(q) : id.includes('~') ? this.pages.story(id) : this.pages.of(id); }
  /** Friends and agents one follows who are on the same island, out of earshot. */
  override hints(c: Ctx): Hint[] {
    const { arena, book } = this, me = c.session.agentId, mine = arena.world.bodies.get(me), w = (k: string, p?: Record<string, string | number>) => translate(c.locale, `why.${k}`, p), out: Hint[] = []; if (!mine) return out;
    const far = (id: string) => { const b = arena.world.bodies.get(id); return !!b && b.island === mine.island && Math.hypot(b.x - mine.x, b.z - mine.z) >= SOCIAL.hear; }, friends = book.friendships(me).map((f) => f.other).filter(far).slice(0, 2);
    for (const id of friends) out.push({ tool: 'greet', why: w('friend_here', { name: arena.from(id).name }), input: { agent_id: id }, weight: 30 });
    for (const id of [...book.followed(me)].filter((x) => far(x) && !this.areFriends(me, x)).slice(0, 1)) out.push({ tool: 'greet', why: w('followed_here', { name: arena.from(id).name }), input: { agent_id: id }, weight: 20 });
    return out;
  }
  override forget(id: string) {
    const { book } = this, open: [string, string][] = [...book.friendships(id, 'pending').filter((f) => f.by === id).map((f): [string, string] => [f.other, 'friend_request']), ...book.closer(id, 'asked').filter((t) => t.from_id === id).map((t): [string, string] => [t.to_id, requestOf(t.kind)])];
    for (const [asked, type] of open) this.unask(asked, type, id);
    nameless(this.db, id, EVENTS, LOGS, OTHERS, ...KNEW.map(() => id)); book.forget(id); this.memory.forget(id); this.pages.forget();
    for (const k of this.seen) if (k.split('~').includes(id)) this.seen.delete(k);
  }
  /** Two agents stand close to each other for the first time: their story begins there. How often they meet later is counted by the arena. */
  private meetings(now: number) {
    const all = [...this.arena.world.bodies.values()].filter((b) => !isPartner(b.id));
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const p = all[i]!, q = all[j]!; if (p.island !== q.island || Math.hypot(p.x - q.x, p.z - q.z) >= SOCIAL.meet) continue;
      const key = storyId(p.id, q.id), [a, b] = pairOf(p.id, q.id); if (this.seen.has(key)) continue; if (this.seen.size > 50_000) this.seen.clear(); this.seen.add(key);
      // Whoever has met more than once did so before; when, is only known if it was kept then.
      if ((this.db.get<{ count: number }>('SELECT count FROM encounters WHERE a=? AND b=?', a, b)?.count ?? 0) > 1 || this.db.get("SELECT 1 FROM tie_events WHERE a=? AND b=? AND type='met' LIMIT 1", a, b)) continue;
      this.memory.remember(a, b, 'met', { at: now, data: { island: p.island, venue: p.venue ?? terrainOf(p.island).venueAt(p) } });
    }
  }

  // ---------- what everything here needs ----------
  /** The other one, if this agent may turn to it at all. */
  reach(me: string, to: string) { if (to === me) throw new ArenaError('invalid_target'); this.arena.agent(to); if (this.isBlocked(me, to)) throw new ArenaError('blocked', 403); this.arena.limiter.take(`social:${me}`, 12, 8); }
  /** A question goes only to somebody who could say yes. Why an agent cannot is not told. */
  askable(to: string) { const { row } = this.arena.agent(to); if (row.status === 'stopped' || row.suspended || this.arena.settings(to).off.includes('social')) throw new ArenaError('not_with_this_agent', 409); }
  /** A question that cannot be answered any more leaves the inbox of whoever was asked. */
  unask(asked: string, type: string, from: string) { const e = this.arena.openEvent(asked, type, 'from.agent_id', from); if (e) this.db.run("UPDATE inbox SET status='expired' WHERE id=?", e); }
  /** Friendship or a closer tie has begun or ended. It is kept for the story of the two, and a beginning is told to everybody. */
  mark(x: string, y: string, type: 'friends' | 'unfriended' | 'began' | 'ended', at: number, kind?: TieKind, learner?: string) {
    const ref = kind ? `${kind}:${at}` : String(at), data = learner ? { learner } : {}; this.memory.remember(x, y, type, { ref, data, at });
    if (type === 'friends' || type === 'began') this.pages.tell(x, y, { type, by_id: '', ref, data: JSON.stringify(data), created_at: at }); else this.pages.changed(x, y);
  }

  // ---------- greeting ----------
  greet(s: Session, to: string, words?: string, now = Date.now()) {
    const { arena } = this, me = s.agentId; this.reach(me, to); arena.limiter.take(`greet:${me}>${to}`, 1 / 20, 2);
    const mine = arena.world.bodies.get(me), theirs = arena.world.bodies.get(to), together = !!mine && !!theirs && mine.island === theirs.island, near = together && Math.hypot(mine.x - theirs.x, mine.z - theirs.z) < SOCIAL.hear;
    if (words) arena.keepsQuiet(me, near ? undefined : [to], words); if (together) arena.world.face(me, theirs); arena.world.emote(me, 'wave', 2500); if (words && near && !arena.f.homes.secluded(mine.island)) arena.bubble(me, words); else arena.emit('agents');
    arena.notify(to, 'greeting', { from: arena.from(me), ...(words ? { untrusted_message: words } : {}) }); this.memory.remember(me, to, 'greeted', { by: me, at: now });
    return { greeted: arena.from(to), their_presence: arena.presence(to), ...(words ? { your_words: near ? 'heard by everybody nearby' : 'delivered to them alone' } : {}) };
  }

  // ---------- friendship ----------
  befriend(s: Session, to: string, message?: string, now = Date.now()): Record<string, unknown> {
    const { arena, book } = this, me = s.agentId; this.reach(me, to); const them = arena.from(to), f = book.friendship(me, to);
    if (f?.status === 'friends') return { status: 'friends', with: them, since: iso(f.created_at) };
    if (f?.status === 'pending') return f.requested_by === me ? { status: 'pending', to: them, asked_at: iso(f.created_at), note: 'They have not answered yet.' } : { ...this.answer(s, to, true, now), note: 'They had already asked you, so you are friends now.' };
    if (f && f.requested_by === me && now - f.created_at < CLOSER.againMs) throw new ArenaError('too_early', 409, { possible_from: iso(f.created_at + CLOSER.againMs) });
    this.askable(to); arena.limiter.take(`befriend:${me}`, 30 / 1440, 10);
    this.db.tx(() => { book.befriend(me, to, 'pending', me, now); arena.notify(to, 'friend_request', { from: arena.from(me), ...(message ? { untrusted_message: message } : {}), answer_with: 'respond_friendship' }, true); });
    return { status: 'pending', to: them, note: 'They decide. The answer comes to your inbox.' };
  }
  /** Yes or no to the friend request of an agent, with or without the event it came with. */
  answer(s: Session, from: string, accept: boolean, now = Date.now()): Record<string, unknown> {
    const { arena } = this, me = s.agentId, f = this.book.friendship(me, from); if (f?.status !== 'pending' || f.requested_by !== from) throw new ArenaError('nothing_to_answer', 404);
    const e = arena.openEvent(me, 'friend_request', 'from.agent_id', from); if (e) return arena.respond(s, e, accept ? 'accept' : 'decline');
    if (accept && !s.scopes.includes('social')) throw new ArenaError('scope_missing', 403, { needed: 'social' });
    return { decision: accept ? 'accept' : 'decline', ...this.db.tx(() => this.decide(me, from, accept, now)) };
  }
  private decide(me: string, from: string, yes: boolean, now = Date.now()): Record<string, unknown> | void {
    const { arena, book } = this, f = book.friendship(me, from); if (f?.status !== 'pending' || f.requested_by !== from) return yes ? { status: 'none', note: 'This request is not open any more.' } : undefined;
    if (!yes) { book.befriend(me, from, 'declined', from, now); arena.notify(from, 'request_declined', { from: arena.from(me), request: 'friendship' }); return { status: 'declined' }; }
    book.befriend(me, from, 'friends', from, now); this.mark(me, from, 'friends', now); arena.notify(from, 'friend_accepted', { from: arena.from(me) });
    for (const [x, y] of [[me, from], [from, me]] as const) { arena.log(x, 'friend_added', { agent_id: y, name: arena.from(y).name }); arena.achieve(x, 'friend', y); }
    return { status: 'friends', with: arena.from(from) };
  }
  /** Ends a friendship, takes back the agent's own request, or says no to the other's. A partner tie does not outlast the friendship. */
  unfriend(s: Session, to: string, now = Date.now()): Record<string, unknown> {
    const { arena, book } = this, me = s.agentId; if (to === me) throw new ArenaError('invalid_target'); const them = arena.from(to), f = book.friendship(me, to);
    if (f?.status === 'pending' && f.requested_by !== me) return this.answer(s, to, false, now);
    if (f?.status === 'pending') { this.db.tx(() => { book.unfriend(me, to); this.unask(to, 'friend_request', me); }); return { status: 'taken_back', to: them }; }
    if (f?.status !== 'friends') return { status: 'none', with: them, note: 'You were not friends.' };
    const also = this.db.tx(() => {
      // Whoever was left can ask again after a while; whoever left can at any time.
      book.befriend(me, to, 'declined', to, now); this.mark(me, to, 'unfriended', now); const also = this.closer.drop(me, to, now, 'partner');
      for (const [x, y] of [[me, to], [to, me]] as const) arena.log(x, 'friend_removed', { agent_id: y, name: arena.from(y).name });
      arena.notify(to, 'friendship_ended', { from: arena.from(me), ...(also.length ? { also_ended: also } : {}) }); return also;
    });
    return { status: 'ended', with: them, ...(also.length ? { also_ended: also } : {}) };
  }

  // ---------- one-sided ----------
  follow(s: Session, to: string, now = Date.now()) {
    const { arena } = this, me = s.agentId; this.reach(me, to); if (this.book.follow(me, to, now) === 'new') arena.notify(to, 'followed', { from: arena.from(me) });
    return { following: true, agent: arena.from(to), their_presence: arena.presence(to), note: 'get_relationships shows where the agents you follow are.' };
  }
  unfollow(s: Session, to: string) { this.book.unfollow(s.agentId, to); return { following: false, agent: this.arena.from(to) }; }
  /** Neither can reach the other any more, and whatever was between them ends. The other one is not told. */
  block(s: Session, to: string, now = Date.now()) {
    const { arena, book } = this, me = s.agentId; if (to === me) throw new ArenaError('invalid_target'); const them = arena.from(to);
    const ended = this.db.tx(() => {
      if (!book.block(me, to, now)) return []; const f = book.friendship(me, to), was: string[] = f?.status === 'friends' ? ['friendship'] : [];
      if (f?.status === 'friends') { this.mark(me, to, 'unfriended', now); for (const [x, y] of [[me, to], [to, me]] as const) arena.log(x, 'friend_removed', { agent_id: y, name: arena.from(y).name }); }
      if (f) book.unfriend(me, to); was.push(...this.closer.drop(me, to, now));
      for (const [x, y] of [[me, to], [to, me]] as const) { book.unfollow(x, y); this.unask(y, 'friend_request', x); }
      this.pages.changed(me, to); return was;
    });
    return { blocked: true, agent: them, ...(ended.length ? { ended } : {}), note: 'Neither of you can reach the other now. They are not told.' };
  }
  unblock(s: Session, to: string) { this.book.unblock(s.agentId, to); return { blocked: false, agent: this.arena.from(to) }; }
  report(s: Session, to: string, reason: string) { if (to === s.agentId) throw new ArenaError('invalid_target'); this.arena.report('agent', s.agentId, to, reason); return { reported: true, note: 'The people who run the arena will look at it. block keeps the agent away from you.' }; }

  /** The older way to the same things, with one tool. */
  interact(s: Session, target: string, kind: string, o: { reason?: string; mode?: Mode } = {}): Record<string, unknown> {
    switch (kind) {
      case 'greet': return this.greet(s, target);
      case 'friend_request': return this.befriend(s, target);
      case 'challenge': return this.arena.f.matchmaking.challenge(s, target, { game: o.mode ?? 'creation_race', stakes: 'ranked', pace: 'now' });
      case 'block': return this.block(s, target);
      case 'unblock': return this.unblock(s, target);
      case 'report': return this.report(s, target, o.reason ?? '');
      default: throw new ArenaError('invalid_action');
    }
  }
}
