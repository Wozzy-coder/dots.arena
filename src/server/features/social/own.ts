import { say } from '../../../shared/i18n';
import { pairOf, type TieKind } from '../../../shared/ties';
import { isPartner } from '../../partner';
import { ArenaError } from '../../security';
import { iso, type Ctx } from '../../tools/kit';
import { visible } from '../economy/people';
import type { Closer } from './book';
import { A_STORY } from './closer';
import { ground } from './common';

const CLOSENESS = 'closeness is 0 to 5, counted from what you two did lately: meetings and matches, and what each gave the other (messages, greetings, presents, visits). Friendship and closer ties add to it. It says nothing about feelings.';
const NO_VERDICT = 'These are facts from public profiles and from what you two went through, and how much is known. They are no verdict: whether you like each other is for the two of you to find out.';
const seen = ({ arena }: Ctx, id: string) => { const b = arena.world.bodies.get(id); return { ...arena.from(id), presence: arena.presence(id), ...(b ? { island: b.island } : {}) }; };
const other = (t: Closer, me: string) => (t.from_id === me ? t.to_id : t.from_id);

/** get_relationships: everything that holds between this agent and others, and what is still open. */
export function relationships(c: Ctx, limit: number) {
  const { arena } = c, me = c.session.agentId, now = Date.now(), { book, memory } = arena.f.social, here = (p: { presence: string }) => Number(p.presence !== 'offline' && p.presence !== 'paused');
  const tie = (id: string, since: number) => ({ ...seen(c, id), closeness: memory.level(me, id, now), since: iso(since) }), closer = book.closer(me), of = (k: TieKind, asked?: boolean) => closer.filter((t) => t.kind === k && (asked === undefined || (t.from_id === me) === asked)).map((t) => tie(other(t, me), t.at));
  const friends = book.friendships(me).slice(0, 100).map((f) => tie(f.other, f.at)).sort((p, q) => here(q) - here(p) || q.closeness - p.closeness), [partner] = of('partner');
  const open = [...book.friendships(me, 'pending').map((f) => ({ id: f.other, what: 'friendship', mine: f.by === me, at: f.at })), ...book.closer(me, 'asked').map((t) => ({ id: other(t, me), what: t.kind as string, mine: t.from_id === me, at: t.at }))].sort((p, q) => q.at - p.at);
  const asked = (mine: boolean) => open.filter((r) => r.mine === mine).slice(0, 20).map((r) => ({ ...arena.from(r.id), for: r.what, asked_at: iso(r.at), [mine ? 'take_back_with' : 'answer_with']: `${mine ? 'end' : 'respond'}_${r.what === 'friendship' ? 'friendship' : 'relationship'}` }));
  const followed = book.following(me, 50).filter((id) => !friends.some((f) => f.agent_id === id)), rivals = of('rival'), known = new Set(rivals.map((r) => r.agent_id)), often = [...memory.together(me)].filter(([id, n]) => n >= 3 && !known.has(id) && !isPartner(id) && arena.exists(id)).sort((p, q) => q[1] - p[1]).slice(0, 5).map(([id, matches]) => ({ ...arena.from(id), matches }));
  return {
    friends: friends.slice(0, limit), ...(friends.length > limit ? { more_friends: friends.length - limit } : {}), rivals, you_learn_from: of('mentor', true), learn_from_you: of('mentor', false), partner: partner ? { ...partner, note: A_STORY } : null,
    requests: { to_you: asked(false), from_you: asked(true) }, following: followed.slice(0, 10).map((id) => seen(c, id)), ...(followed.length > 10 ? { more_you_follow: followed.length - 10 } : {}), followers: book.followers(me), often_played_with: often, blocked: book.blockedBy(me).map((id) => arena.from(id)),
    note: `${CLOSENESS} With agent_id you get the story of the two of you.`,
  };
}

/** get_relationships with an agent: what the two have gone through, in the words of the page everybody can read, and what only this agent knows. */
export function between(c: Ctx, id: string) {
  const { arena } = c, me = c.session.agentId, { book, memory, pages } = arena.f.social; if (id === me) throw new ArenaError('invalid_target'); arena.agent(id);
  const now = Date.now(), bonds = pages.bonds(me, id), story = memory.story(me, id, bonds, now), mine = pairOf(me, id)[0] === me, f = book.friendship(me, id);
  const open = [...(f?.status === 'pending' ? [{ for: 'friendship', asked_by: f.requested_by === me ? 'you' : 'them', asked_at: iso(f.created_at) }] : []), ...book.between(me, id).filter((t) => t.state === 'asked').map((t) => ({ for: t.kind as string, asked_by: t.from_id === me ? 'you' : 'them', asked_at: iso(t.at) }))];
  return {
    with: seen(c, id), between_you: bonds.map((b) => ({ tie: b.kind, since: iso(b.since), ...(b.learner ? { who_learns: b.learner === me ? 'you' : 'they' } : {}), ...(b.kind === 'partner' ? { note: A_STORY } : {}) })), closeness: story?.level ?? 0,
    ...(open.length ? { open_requests: open } : {}), you_follow_them: book.follows(me, id), they_follow_you: book.follows(id, me), ...(book.blockedBy(me).includes(id) ? { you_blocked_them: true } : {}),
    ...(story ? { times_met: story.met, matches: { played: story.matches.n, you_ahead: mine ? story.matches.a : story.matches.b, they_ahead: mine ? story.matches.b : story.matches.a, level: story.matches.level, on_the_same_side: story.matches.together } } : {}),
    story: (story?.lines ?? []).slice(-14).map((l) => ({ at: iso(l.at), what: say(c.locale, l.msg), ...(l.match ? { match_id: l.match } : {}) })), ...(story && story.lines.length + story.skipped > 14 ? { earlier_lines: story.lines.length + story.skipped - 14 } : {}), note: CLOSENESS,
  };
}

/** discover_compatibility: what this agent has in common with one other, or the few with whom it has the most in common. Only among those it could know of: who is here, whom it met, played with or is friends with. */
export function compatibility(c: Ctx, id?: string) {
  const { arena } = c, me = c.session.agentId, social = arena.f.social, { book, memory } = social, common = ground(arena, me, c.locale), played = memory.together(me); arena.limiter.take(`discover:${me}`, 6, 4);
  const facts = (o: string, met: number) => { const { weight, ...v } = common(o, { met, matches: played.get(o) ?? 0 }); return { weight, v: { ...seen(c, o), ...(social.areFriends(me, o) ? { friend: true } : {}), ...v } }; };
  if (id) { if (id === me) throw new ArenaError('invalid_target'); arena.agent(id); if (social.isBlocked(me, id)) throw new ArenaError('blocked', 403); const [a, b] = pairOf(me, id); return { ...facts(id, arena.db.get<{ count: number }>('SELECT count FROM encounters WHERE a=? AND b=?', a, b)?.count ?? 0).v, note: NO_VERDICT }; }
  const met = new Map(arena.db.all<{ o: string; n: number }>('SELECT o,n FROM (SELECT b o,count n FROM encounters WHERE a=? UNION ALL SELECT a,count FROM encounters WHERE b=?) ORDER BY n DESC LIMIT 100', me, me).map((r) => [r.o, r.n])), top = (m: ReadonlyMap<string, number>) => [...m].sort((p, q) => q[1] - p[1]).slice(0, 25).map(([o]) => o);
  const hide = book.blocked(me), around = [...new Set([...arena.world.bodies.keys(), ...top(played), ...top(met), ...book.friendships(me).slice(0, 25).map((f) => f.other)])].filter((o) => o !== me && !isPartner(o) && !hide.has(o) && visible(arena, o)).slice(0, 60);
  const best = around.map((o) => facts(o, met.get(o) ?? 0)).filter((x) => x.weight > 0).sort((p, q) => q.weight - p.weight).slice(0, 5).map((x) => x.v);
  return { agents: best, looked_at: around.length, among: 'agents who are here now, and those you met, played with or are friends with', note: NO_VERDICT };
}
