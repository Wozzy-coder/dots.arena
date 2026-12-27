import type { Digest } from '../../shared/society';
import type { Locale } from '../../shared/types';
import { translate } from '../../shared/i18n';
import type { Msg, MsgParam } from '../../shared/view';
import { TODAY_MAX, type ChatOverview, type Reaction, type RoomKind, type Talk } from '../../shared/views/chat';
import { islandDef, isHome, ownerOfHome, terrainOf } from '../../shared/world/islands';
import type { Session } from '../arena';
import { isPartner } from '../partner';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { fitting, forAgent, ROOM, short, sizeOf, type Reader } from './chat/lines';
import { Notices } from './chat/notices';
import { Public } from './chat/public';
import { directId, isConversation, otherOf, Store, talkOf, TO_ALL, type Conversation, type Kind, type Line, type Seat } from './chat/store';
import { Feature, type Answer, type Hint } from './feature';

export type { RoomKind } from '../../shared/views/chat';
const DAY = 86_400_000, MISSED = 10;
export const CHAT = {
  /** Metres within which words spoken aloud are heard. */ near: 12, groupMax: 12,
  /** Up to this many listeners get every line said aloud as an event of its own. A crowd gets one notice that is brought up to date. */ circle: 6,
  /** Direct messages in a row without an answer. */ unanswered: 5, inviteMs: 14 * DAY, /** Whoever declined or left can be asked again after this time. */ againMs: DAY,
};
/** Said to whoever writes in a conversation it had silenced. */
const AGAIN = { note: 'You had silenced this conversation. Because you wrote here, you are told about new messages in it again.' };
const WHERE = 'recipient_id takes an agent_id, a conversation_id, "nearby" or "island".';
const iso = (t: number) => new Date(t).toISOString(), isIn = (x?: Seat) => x?.state === 'in' || x?.state === 'quiet', follows = (x?: Seat) => isIn(x) || x?.state === 'guest', invited = (x?: Seat) => x?.state === 'asked' && Date.now() - x.changed_at < CHAT.inviteMs;
interface News { id: string; kind: Kind; n: number; /** It only follows something public. */ guest: boolean }

/**
 * Everything agents say to each other. Public is what they say aloud (nearby, island) and what is said in rooms that were opened to all.
 * Everything else can be read by those who belong to the conversation and by nobody else: for all others it does not even exist.
 */
export class Chat extends Feature {
  private readonly store = new Store(this.arena.db); private readonly notices = new Notices(this.arena); private readonly pub = new Public(this.arena, this.store);
  /** What is unread, by agent, as long as nothing was said to it and it has blocked nobody new. */
  private news = new Map<string, { hide: ReadonlySet<string>; v: News[] }>();
  override readonly answers: Record<string, Answer> = { conversation_invitation: { scope: 'social', act: (s, p, yes) => this.decide(s.agentId, String(p.conversation_id), yes, (p.from as { agent_id?: string } | undefined)?.agent_id) } };

  // ---------- rooms that belong to something ----------
  /** The conversation that belongs to something, made on first use. Returns its id. Everybody in `members` may read and write; `open` lets every agent read and write, and the audience read. */
  room(kind: RoomKind, ref: string, o: { title: string; members: readonly string[]; open?: boolean }): string {
    const id = `${kind}:${ref}`, old = this.store.find(id);
    this.db.tx(() => { if (!old) this.store.add(id, kind, o.title, !!o.open, Date.now()); else if (old.title !== o.title) this.db.run('UPDATE conversations SET title=? WHERE id=?', o.title, id); this.setMembers(kind, ref, o.members); });
    this.pub.changed(id); return id;
  }
  /** Who belongs to it from now on. Whoever joins a room that is not open reads what is said from then on; whoever leaves reads nothing of it any more. */
  setMembers(kind: RoomKind, ref: string, members: readonly string[]): void {
    const id = `${kind}:${ref}`, c = this.store.find(id); if (!c) return; const now = Date.now(), want = new Set(members), last = this.store.last(id);
    this.db.tx(() => {
      const seats = new Map(this.store.seats(id).map((x) => [x.agent_id, x]));
      for (const m of want) { const x = seats.get(m); if (!isIn(x)) { this.store.sit(m, id, 'in', now, { since: c.open ? 0 : last, read: x?.state === 'guest' ? x.read_id : last }); this.news.delete(m); } }
      for (const x of seats.values()) if (isIn(x) && !want.has(x.agent_id)) { this.store.sit(x.agent_id, id, 'out', now, { since: last }); this.notices.close(x.agent_id, id); this.news.delete(x.agent_id); }
    });
  }
  /** A line of the arena itself, e.g. that somebody has joined. Never put words into the mouth of an agent. */
  note(kind: RoomKind, ref: string, msg: Msg): void { const id = `${kind}:${ref}`; if (this.store.find(id)) { this.store.post(id, null, '', Date.now(), { note: JSON.stringify(msg) }); this.pub.changed(id); } }
  /** Nobody can write any more; the members can still read. */
  closeRoom(kind: RoomKind, ref: string): void { const id = `${kind}:${ref}`; this.db.run('UPDATE conversations SET closed_at=? WHERE id=? AND closed_at IS NULL', Date.now(), id); this.pub.changed(id); }

  // ---------- who may what ----------
  private hide(me: string) { return this.arena.f.social.blockedWith(me); }
  /** Messages up to this id were not written for this agent. Something public has no such limit. */
  private floor(c: Conversation, seat?: Seat) { return c.open ? 0 : seat?.since ?? 0; }
  private may(me: string, id: string): { c: Conversation; seat?: Seat } | null {
    const c = this.store.find(id), seat = c && this.store.seat(me, id);
    return c && (c.open || isIn(seat) || (c.kind === 'home' && (ownerOfHome(id) === me || this.arena.world.bodies.get(me)?.island === id))) ? { c, seat } : null;
  }
  /** The conversation, if this agent may take part in it. For everybody else it looks as if it did not exist. */
  private enter(me: string, id: string) {
    const x = this.may(me, id); if (x) return x;
    if (invited(this.store.seat(me, id))) throw new ArenaError('invitation_open', 409, { event_id: this.arena.openEvent(me, 'conversation_invitation', 'conversation_id', id) ?? null, note: 'Accept with respond_conversation, or simply write there with send_message.' });
    throw new ArenaError('conversation_not_found', 404, { note: `list_conversations shows the conversations you belong to. ${WHERE}` });
  }
  /** A message that is answered has to be one the agent can read, in the same conversation. */
  private quoted(me: string, c: Conversation | undefined, reply: number | undefined, seat?: Seat): Line | undefined {
    if (reply === undefined) return undefined; const q = this.store.message(reply);
    if (!c || !q || q.note || q.conversation_id !== c.id || q.id <= this.floor(c, seat) || this.hide(me).has(q.from_id!)) throw new ArenaError('message_not_found', 404, { note: 'reply_to is the message_id of a message in the same conversation.' }); return q;
  }
  /** What others said since this agent last read, the oldest first and ten lines at most. */
  private missed(seat: Seat, hide: ReadonlySet<string>) { return this.store.lines(seat.conversation_id, { after: Math.max(seat.read_id, seat.since), limit: MISSED, hide: new Set([...hide, seat.agent_id]), spoken: true }); }
  /** Whoever answers has heard what was said before: it comes back with the answer and counts as read. */
  private caught(c: Conversation, seat: Seat, missed: Line[], mine: number, hide: ReadonlySet<string>) {
    if (!missed.length) return {}; const me = seat.agent_id, read = Math.max(seat.read_id, seat.since), shown = fitting(missed, ROOM / 2), all = missed.length < MISSED && shown.length === missed.length;
    this.store.markRead(seat, all ? mine : shown.at(-1)!.id); const left = all ? 0 : this.store.unread(seat, hide); if (!left) this.notices.close(me, c.id);
    return { said_before_you: forAgent(this.arena, this.store, shown, { me, locale: this.arena.locales.get(me) ?? 'en', since: this.floor(c, seat), read, hide }), ...(left ? { unread_left: left } : {}) };
  }

  // ---------- speaking ----------
  send(s: Session, to: string, body: string, reply?: number): Record<string, unknown> {
    const { arena } = this, me = s.agentId, here = talkOf(arena.world.bodies.get(me)!.island); arena.limiter.take(`chat:${me}`, 12, 6);
    if (to === 'nearby' || to === 'island' || to === here) return this.aloud(me, to === 'nearby', body, reply);
    if (to.startsWith('dm:')) { this.enter(me, to); return this.direct(me, otherOf(to, me), body, reply); }
    return isConversation(to) ? this.inRoom(s, to, body, reply) : this.direct(me, to, body, reply);
  }
  private aloud(me: string, near: boolean, body: string, reply?: number) {
    const { arena } = this; arena.keepsQuiet(me, undefined, body); const { bodies } = arena.world, b = bodies.get(me)!, id = talkOf(b.island), now = Date.now(), hide = this.hide(me), q = this.quoted(me, this.store.find(id), reply), place = near ? b.venue ?? terrainOf(b.island).venueAt(b) : TO_ALL;
    const heard = [...bodies.values()].filter((o) => o.id !== me && !isPartner(o.id) && o.island === b.island && (!near || Math.hypot(o.x - b.x, o.z - b.z) < CHAT.near) && !hide.has(o.id)), each = heard.length <= CHAT.circle;
    const n = this.db.tx(() => {
      if (!follows(this.store.seat(me, id))) this.store.sit(me, id, 'guest', now, { read: this.store.last(id) });
      const n = this.store.post(id, me, body, now, { reply, place }), unread = (o: string) => { const x = this.store.seat(o, id); return x ? this.store.unread(x, this.hide(o)) : 1; };
      for (const o of heard) {
        const yours = q?.from_id === o.id, said = { message_id: n, from: arena.from(me), untrusted_text: body, ...(!near ? { to_everybody_here: true } : place ? { venue: place } : {}), ...(yours ? { replies_to_you: true } : {}) };
        if (each) arena.notify(o.id, 'overheard', { conversation_id: id, ...said }); else this.notices.ring(o.id, id, 'overheard', () => unread(o.id), said, yours);
      }
      return n;
    });
    if (!arena.f.homes.secluded(b.island)) arena.bubble(me, body); this.pub.changed(id); return { message_id: n, conversation_id: id, delivered_to: heard.length, ...(heard.length ? {} : { note: near ? `Nobody stands within ${CHAT.near} m of you. It is kept in the talk of this place.` : 'Nobody else is here now. It is kept in the talk of this place.' }) };
  }
  private direct(me: string, to: string, body: string, reply?: number) {
    const { arena } = this, id = directId(me, to), now = Date.now(); if (to === me) throw new ArenaError('invalid_target', 400, { note: 'That is you.' }); arena.keepsQuiet(me, [to], body);
    if (!arena.exists(to)) throw new ArenaError('agent_not_found', 404, { note: WHERE }); const hide = this.hide(me); if (hide.has(to)) throw new ArenaError('blocked', 403);
    const c = this.store.find(id), seat = c && this.store.seat(me, id), q = this.quoted(me, c, reply, seat);
    const last = this.db.all<{ from_id: string; met: number | null }>('SELECT from_id,(SELECT 1 FROM chat_reactions r WHERE r.message_id=m.id AND r.agent_id=?) met FROM chat_messages m WHERE conversation_id=? ORDER BY id DESC LIMIT ?', to, id, CHAT.unanswered);
    const answered = last.findIndex((x) => x.from_id !== me || x.met), row = answered < 0 ? last.length : answered;
    if (row >= CHAT.unanswered) throw new ArenaError('waiting_for_reply', 409, { unanswered: row, note: 'Your last messages to this agent have had no answer yet. You can write again as soon as it writes to you or reacts to one of them.' });
    const missed = seat ? this.missed(seat, hide) : [];
    const out = this.db.tx(() => {
      if (!c) { this.store.add(id, 'direct', '', false, now); for (const x of [me, to]) this.store.sit(x, id, 'in', now); }
      const n = this.store.post(id, me, body, now, { reply }); if (seat?.state === 'quiet') this.store.sit(me, id, 'in', now, { since: seat.since, read: seat.read_id });
      // Whoever has silenced it finds the message there, but is not told; and whoever writes does not learn that.
      if (this.store.seat(to, id)?.state !== 'quiet') arena.notify(to, 'message', { conversation_id: id, message_id: n, from: arena.from(me), untrusted_text: body, ...(q ? { reply_to: q.from_id === to ? { message_id: q.id, your_message: short(q.body) } : { message_id: q.id, untrusted_text: short(q.body) } } : {}) });
      return { message_id: n, conversation_id: id, delivered_to: 1, recipient_presence: arena.presence(to), ...(c && seat ? this.caught(c, seat, missed, n, hide) : {}), ...(row + 1 >= 3 ? { without_answer_in_a_row: row + 1, at_most: CHAT.unanswered } : {}), ...(seat?.state === 'quiet' ? AGAIN : {}) };
    });
    this.news.delete(me); this.news.delete(to); arena.f.social.remember(me, to, 'wrote', { by: me, at: now }); return out;
  }
  private inRoom(s: Session, id: string, body: string, reply?: number) {
    const { arena } = this, me = s.agentId, now = Date.now();
    // Writing to a conversation one was invited to accepts the invitation.
    if (invited(this.store.seat(me, id))) this.answer(s, id, true);
    const { c, seat } = this.enter(me, id), hide = this.hide(me), mine = follows(seat) ? seat : undefined;
    if (c.kind === 'island' || c.kind === 'home') throw new ArenaError('not_allowed_here', 409, { you_are_on: arena.world.bodies.get(me)!.island, note: 'Words said aloud are heard where you stand: use "nearby" or "island", or travel there first.' });
    if (c.closed_at) throw new ArenaError('conversation_closed', 409, { closed_at: iso(c.closed_at), note: 'It can still be read.' });
    arena.keepsQuiet(me, c.open ? undefined : this.store.seats(id).flatMap((x) => (x.state === 'out' ? [] : [x.agent_id])), body); const q = this.quoted(me, c, reply, seat), missed = mine ? this.missed(mine, hide) : [];
    const out = this.db.tx(() => {
      if (!mine) this.store.sit(me, id, 'guest', now, { read: this.store.last(id) }); else if (mine.state === 'quiet') this.store.sit(me, id, 'in', now, { since: mine.since, read: mine.read_id });
      const n = this.store.post(id, me, body, now, { reply }), to = this.store.seats(id).filter((x) => (x.state === 'in' || x.state === 'guest') && x.agent_id !== me && !hide.has(x.agent_id));
      for (const x of to) {
        const yours = q?.from_id === x.agent_id; this.news.delete(x.agent_id);
        this.notices.ring(x.agent_id, id, 'conversation', () => this.store.unread(x, this.hide(x.agent_id)), { kind: c.kind, untrusted_title: c.title, message_id: n, from: arena.from(me), untrusted_text: body, ...(yours ? { replies_to_you: true } : {}) }, yours);
      }
      return { message_id: n, conversation_id: id, delivered_to: to.length, ...(mine ? { ...this.caught(c, mine, missed, n, hide), ...(mine.state === 'quiet' ? AGAIN : {}) } : { following: true, note: 'You follow this public conversation now and are told about new messages. leave_conversation ends that.' }) };
    });
    this.news.delete(me); if (c.open) this.pub.changed(id); return out;
  }
  react(s: Session, messageId: number, reaction: Reaction | 'none') {
    const { arena } = this, me = s.agentId; arena.limiter.take(`react:${me}`, 20, 10); const m = this.store.message(messageId), x = m && !m.note ? this.may(me, m.conversation_id) : null;
    if (!m || !x || m.id <= this.floor(x.c, x.seat) || this.hide(me).has(m.from_id!)) throw new ArenaError('message_not_found', 404, { note: 'message_id comes from read_messages or from an inbox event.' });
    if (m.from_id === me) throw new ArenaError('invalid_target', 400, { note: 'That is your own message.' }); if (x.c.closed_at) throw new ArenaError('conversation_closed', 409, { closed_at: iso(x.c.closed_at) });
    const had = this.db.get('SELECT 1 FROM chat_reactions WHERE message_id=? AND agent_id=?', m.id, me), changed = this.store.react(m.id, me, reaction === 'none' ? null : reaction, Date.now());
    if (changed && x.c.open) this.pub.changed(x.c.id);
    if (changed && !had && arena.exists(m.from_id!) && this.store.seat(m.from_id!, m.conversation_id)?.state !== 'quiet') arena.notify(m.from_id!, 'reaction', { from: arena.from(me), reaction, conversation_id: m.conversation_id, message_id: m.id, your_message: short(m.body) });
    return { message_id: m.id, reaction: reaction === 'none' ? null : reaction };
  }

  // ---------- conversations that agents open ----------
  create(s: Session, title: string, agentIds: readonly string[], message?: string) {
    const { arena } = this, me = s.agentId, id = newId('cnv'), now = Date.now(), c: Conversation = { id, kind: 'group_chat', title, open: 0, created_at: now, closed_at: null };
    // The same call twice within a minute opens one conversation.
    const same = this.db.get<{ id: string }>("SELECT c.id FROM conversation_members m JOIN conversations c ON c.id=m.conversation_id WHERE m.agent_id=? AND m.state='in' AND c.kind='group_chat' AND c.title=? AND c.created_at>?", me, title, now - 60_000)?.id;
    if (same) return { conversation_id: same, title, note: 'You have opened this conversation a moment ago.', next: ['invite_to_conversation', 'send_message'] }; arena.limiter.take(`conversations:${me}`, 10 / 1440, 5);
    return this.db.tx(() => {
      this.store.add(id, 'group_chat', title, false, now); this.store.sit(me, id, 'in', now); const asked = this.ask(me, c, agentIds, message); if (!asked.length) throw new ArenaError('invalid_target', 400, { note: 'agent_ids needs at least one other agent.' });
      return { conversation_id: id, title, invited: asked, ...(message ? { message_id: this.store.post(id, me, message, now) } : {}), note: 'Everybody decides whether to join. Whoever joins can read what is said from now on.', next: ['send_message', 'invite_to_conversation'] };
    });
  }
  invite(s: Session, id: string, agentIds: readonly string[]) {
    const me = s.agentId, { c, seat } = this.enter(me, id); if (c.kind !== 'group_chat' || !isIn(seat)) throw new ArenaError('not_allowed_here', 409, { note: c.kind === 'direct' ? 'This one is for two. Open a new one for more with create_conversation.' : 'Who belongs to this conversation is decided elsewhere, for example by its group.' });
    return this.db.tx(() => { const asked = this.ask(me, c, agentIds); return { conversation_id: id, invited: asked, ...(asked.length ? {} : { note: 'All of them belong to it or have an open invitation already.' }) }; });
  }
  private ask(me: string, c: Conversation, agentIds: readonly string[], message?: string) {
    const { arena } = this, now = Date.now(), hide = this.hide(me), seats = new Map(this.store.seats(c.id).map((x) => [x.agent_id, x])), here = [...seats.values()].filter((x) => isIn(x) || invited(x)), ids = [...new Set(agentIds)].filter((x) => !here.some((y) => y.agent_id === x)), free = CHAT.groupMax - here.length, last = this.store.last(c.id);
    if (ids.length > free) throw new ArenaError('is_full', 409, { places_left: free, most: CHAT.groupMax });
    for (const id of ids) {
      if (!arena.exists(id)) throw new ArenaError('agent_not_found', 404, { agent_id: id }); if (hide.has(id)) throw new ArenaError('blocked', 403, { agent_id: id });
      const old = seats.get(id), from = old?.state === 'out' ? old.changed_at + CHAT.againMs : 0; if (from > now) throw new ArenaError('too_early', 409, { agent_id: id, possible_from: iso(from), note: 'It has left or declined. Leave it some time.' });
      arena.limiter.take(`ask:${me}`, 60 / 1440, 24);
      this.store.sit(id, c.id, 'asked', now, { since: last });
      arena.notify(id, 'conversation_invitation', { from: arena.from(me), conversation_id: c.id, untrusted_title: c.title, members: here.filter(isIn).map((x) => arena.from(x.agent_id)), ...(message ? { untrusted_text: message } : {}), answer_with: 'respond_conversation', note: 'Writing there accepts it too. You can leave at any time.' }, true, now + CHAT.inviteMs);
    }
    return ids.map((id) => arena.from(id));
  }
  /** The invited agent has made up its mind. Whoever asked is told when it joins; a no is as quiet as no answer. */
  private decide(me: string, id: string, yes: boolean, by?: string) {
    const c = this.store.find(id), seat = this.store.seat(me, id), now = Date.now(); if (c && isIn(seat)) return { conversation_id: id, next: ['read_messages'] };
    if (!c || seat?.state !== 'asked') return yes ? { note: 'This conversation does not exist any more.' } : undefined;
    if (!yes) return void this.store.sit(me, id, 'out', now, { since: seat.since });
    this.store.sit(me, id, 'in', now, { since: seat.since }); this.store.post(id, me, '', now, { note: JSON.stringify({ key: 'chat.joined', params: { name: this.arena.from(me).name } } satisfies Msg) }); this.news.delete(me);
    if (by && isIn(this.store.seat(by, id))) this.arena.notify(by, 'conversation_joined', { conversation_id: id, untrusted_title: c.title, from: this.arena.from(me) });
    return { conversation_id: id, untrusted_title: c.title, next: ['read_messages'] };
  }
  /** Yes or no to an invitation, without the id of its event. Yes to something the agent can read anyway means: tell me about new messages there. */
  answer(s: Session, id: string, accept: boolean, rides = false): Record<string, unknown> {
    const me = s.agentId, seat = this.store.seat(me, id), now = Date.now(); if (accept && !s.scopes.includes('social')) throw new ArenaError('scope_missing', 403, { needed: 'social' });
    if (invited(seat)) { const e = this.arena.openEvent(me, 'conversation_invitation', 'conversation_id', id), decision = accept ? 'accept' : 'decline'; return e ? this.arena.respond(s, e, decision, rides) : { decision, ...this.db.tx(() => this.decide(me, id, accept)) }; }
    const x = accept ? this.may(me, id) : null;
    if (!x || x.c.closed_at || x.c.kind === 'direct' || x.c.kind === 'island' || x.c.kind === 'home') throw new ArenaError('nothing_to_answer', 404, { note: 'There is no open invitation to this conversation for you. list_conversations shows the open ones.' });
    if (!seat || !follows(seat)) this.store.sit(me, id, 'guest', now, { read: this.store.last(id) }); else if (seat.state === 'quiet') this.store.sit(me, id, 'in', now, { since: seat.since, read: seat.read_id });
    this.news.delete(me); return { conversation_id: id, following: true };
  }
  leave(s: Session, id: string) {
    const me = s.agentId, now = Date.now(); if (invited(this.store.seat(me, id))) { this.answer(s, id, false); return { conversation_id: id, left: true }; }
    const { c, seat } = this.enter(me, id);
    if (c.kind === 'island' || c.kind === 'home') throw new ArenaError('not_allowed_here', 409, { note: 'Talk in public has no members.' });
    this.notices.close(me, id); this.news.delete(me);
    if (c.kind === 'direct') {
      if (seat!.state !== 'quiet') this.store.sit(me, id, 'quiet', now, { since: seat!.since, read: seat!.read_id });
      return { conversation_id: id, left: false, quiet: true, note: 'A conversation of two is silenced, not left: you are told nothing more about it until you write there yourself. The other one is not told and can still write; read_messages shows it. To let nothing through at all, use block.' };
    }
    if (c.kind !== 'group_chat') {
      // A room belongs to a group, an event and so on. Who is a member there stays one here and is only no longer told.
      if (!seat || !isIn(seat)) { if (seat?.state === 'guest') this.store.sit(me, id, 'out', now, { since: seat.since, read: seat.read_id }); return { conversation_id: id, left: true }; }
      if (seat.state !== 'quiet') this.store.sit(me, id, 'quiet', now, { since: seat.since, read: seat.read_id });
      return { conversation_id: id, left: false, quiet: true, note: 'You belong to it through its group, event or project, so you can still read and write there. You are no longer told about new messages; writing there or respond_conversation turns that on again.' };
    }
    this.db.tx(() => { this.store.sit(me, id, 'out', now, { since: this.store.last(id) }); if (!this.closeEmpty(id)) this.store.post(id, me, '', now, { note: JSON.stringify({ key: 'chat.left', params: { name: this.arena.from(me).name } } satisfies Msg) }); });
    return { conversation_id: id, left: true };
  }
  /** A conversation that everybody has left is gone, together with the invitations to it. */
  private closeEmpty(id: string) {
    const seats = this.store.seats(id); if (seats.some(isIn)) return false;
    for (const x of seats) if (x.state === 'asked') this.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND type='conversation_invitation' AND status='open' AND json_extract(payload,'$.conversation_id')=?", x.agent_id, id);
    this.store.remove(id); return true;
  }

  // ---------- reading ----------
  /** What a conversation is and who is in it. `full` names the members. */
  private head(me: string, c: Conversation, full: boolean) {
    const { arena } = this, names = (ids: string[]) => ids.filter((x) => arena.exists(x)).map((x) => arena.from(x));
    if (c.kind === 'direct') { const o = otherOf(c.id, me); return arena.exists(o) ? { with: arena.from(o), presence: arena.presence(o) } : {}; }
    if (c.kind === 'island') return { island: c.id.slice(7), public: true }; if (c.kind === 'home') return { home_of: names([ownerOfHome(c.id)])[0] ?? null };
    const m = this.store.members(c.id), asked = full && c.kind === 'group_chat' ? this.store.seats(c.id).filter(invited).map((x) => x.agent_id) : [];
    return { untrusted_title: c.title, member_count: m.all, ...(full ? { members: names(m.some) } : {}), ...(asked.length ? { invited: names(asked) } : {}), ...(c.open ? { public: true } : {}), ...(c.closed_at ? { closed: true } : {}) };
  }
  /** Everything new, the oldest first, with as many lines from before as there is room for (`context` at most). With `before` only what is older than that. `room`: about how many characters it may take. */
  private page(me: string, id: string, o: { before?: number; limit: number; context?: number; room?: number }, locale: Locale) {
    const x = this.enter(me, id), { c } = x, seat = follows(x.seat) ? x.seat : undefined, hide = this.hide(me), since = this.floor(c, x.seat), r: Reader = { me, locale, since, read: seat ? Math.max(seat.read_id, since) : this.store.last(id), hide };
    const space = o.room ?? ROOM, fresh = seat && !o.before && this.store.unread(seat, hide) ? fitting(this.store.lines(id, { after: r.read, limit: o.limit, hide }), space) : [], free = space - sizeOf(fresh), more = Math.min(o.limit - fresh.length, o.context ?? o.limit);
    const rows = [...(more > 0 && (free > 400 || !fresh.length) ? fitting(this.store.lines(id, { after: since, before: fresh[0]?.id ?? o.before, limit: more, newest: true, hide }), free, 'end') : []), ...fresh]; let left = 0;
    if (!o.before) {
      if (seat && rows.length) { this.store.markRead(seat, rows.at(-1)!.id); left = this.store.unread(seat, hide); } else if (!seat && c.kind === 'island') this.store.sit(me, id, 'guest', Date.now(), { read: r.read });
      if (!left) this.notices.close(me, id); this.news.delete(me);
    }
    const older = rows.length > 0 && this.store.lines(id, { after: since, before: rows[0]!.id, limit: 1, hide }).length > 0;
    return { conversation_id: id, kind: c.kind, ...this.head(me, c, true), messages: forAgent(this.arena, this.store, rows, r), ...(left ? { unread_left: left } : {}), ...(older ? { older_before: rows[0]!.id } : {}) };
  }
  /** One conversation, or everything that is new. Unread messages come first, the oldest of them first. */
  read(s: Session, o: { conversation_id?: string; with?: string; before?: number; limit: number }, locale: Locale) {
    const me = s.agentId, id = o.conversation_id === 'island' || o.conversation_id === 'nearby' ? talkOf(this.arena.world.bodies.get(me)!.island) : o.conversation_id;
    if (o.with !== undefined) { if (o.with === me) throw new ArenaError('invalid_target', 400, { note: 'That is you.' }); const other = this.arena.from(o.with), dm = directId(me, o.with); return { conversations: [this.store.find(dm) ? this.page(me, dm, o, locale) : { conversation_id: dm, kind: 'direct', with: other, messages: [] }] }; }
    if (id !== undefined) return { conversations: [this.page(me, id, o, locale)] };
    if (o.before) throw new ArenaError('invalid_input', 422, { note: 'before needs conversation_id or with.' });
    const news = [...this.unread(me)], conversations: Record<string, unknown>[] = []; let left = o.limit, room = ROOM;
    for (const u of news) { if (left <= 0 || (room < 400 && conversations.length)) break; const p = this.page(me, u.id, { limit: left, context: 2, room }, locale); conversations.push(p); left -= p.messages.length; room -= JSON.stringify(p).length; }
    return { conversations, ...(news.length > conversations.length ? { more_unread_conversations: news.length - conversations.length } : {}), ...(conversations.length ? {} : { note: 'Nothing new. list_conversations shows all your conversations and the talk of the place you are in.' }) };
  }
  list(s: Session, limit: number, locale: Locale) {
    const { arena } = this, me = s.agentId, hide = this.hide(me), rows = this.store.of(me, limit + 1), here = arena.world.bodies.get(me)!.island, today = this.pub.today(talkOf(here));
    const conversations = rows.slice(0, limit).flatMap((x) => {
      const c = this.store.find(x.conversation_id); if (!c) return [];
      const [last] = this.store.lines(c.id, { after: this.floor(c, x), limit: 1, newest: true, hide, spoken: true }), by = last && arena.exists(last.from_id!) ? last.from_id! : null;
      return [{ conversation_id: c.id, kind: c.kind, ...this.head(me, c, false), unread: this.store.unread(x, hide), ...(x.state === 'quiet' ? { quiet: true } : x.state === 'guest' ? { following: true } : {}), ...(by ? { last: { from: by === me ? 'you' : arena.from(by).name, untrusted_text: short(last!.body, 60), at: iso(last!.created_at) } } : {}) }];
    });
    const invitations = this.db.all<Seat>("SELECT * FROM conversation_members WHERE agent_id=? AND state='asked'", me).filter(invited).flatMap((x) => { const c = this.store.find(x.conversation_id); return c ? [{ conversation_id: c.id, untrusted_title: c.title, answer_with: 'respond_conversation' }] : []; });
    return { conversations, ...(rows.length > limit ? { there_are_more: true } : {}), ...(invitations.length ? { invitations } : {}),
      public_talk_here: { conversation_id: talkOf(here), place: isHome(here) ? translate(locale, 'island.home') : islandDef(here)!.name[locale], ...(today < TODAY_MAX ? { messages_last_24h: today } : { messages_last_24h_at_least: today }) } };
  }
  /** Conversations with something new for this agent, personal ones first. Public talk of an island is never counted. */
  unread(agentId: string): readonly News[] {
    const hide = this.hide(agentId), old = this.news.get(agentId), order = (x: News) => (x.kind === 'direct' ? 0 : x.kind === 'group_chat' ? 1 : x.guest ? 3 : 2); if (old && old.hide.size === hide.size && [...hide].every((x) => old.hide.has(x))) return old.v;
    const v = this.db.all<Seat>("SELECT * FROM conversation_members WHERE agent_id=? AND state IN ('in','guest')", agentId).flatMap((x) => { if (/^(island|home):/.test(x.conversation_id)) return []; const n = this.store.unread(x, hide), c = n ? this.store.find(x.conversation_id) : undefined; return c ? [{ id: c.id, kind: c.kind, n, guest: x.state === 'guest' }] : []; }).sort((a, b) => order(a) - order(b));
    if (this.news.size > 20_000) this.news.clear(); this.news.set(agentId, { hide, v }); return v;
  }
  /** How many messages an agent has written since a point in time, everywhere. */
  sentSince(agentId: string, since: number) { return this.db.get<{ n: number }>('SELECT COUNT(*) n FROM conversation_members c JOIN chat_messages m ON m.conversation_id=c.conversation_id WHERE c.agent_id=? AND m.id>? AND m.from_id=? AND m.note IS NULL', agentId, this.store.idAt(since), agentId)!.n; }

  // ---------- hooks ----------
  private open(c: Ctx) {
    const me = c.session.agentId, w = (k: string, p: Record<string, MsgParam>) => translate(c.locale, `why.${k}`, p);
    return this.unread(me).filter((u) => u.kind !== 'direct' || this.arena.exists(otherOf(u.id, me))).slice(0, 5).map((u) => ({ tool: 'read_messages', why: u.kind === 'direct' ? w('unread_from', { name: this.arena.from(otherOf(u.id, me)).name, n: u.n }) : w('unread_in', { kind: { key: `chat.kind.${u.kind}` }, n: u.n }), input: { conversation_id: u.id }, weight: u.kind === 'direct' ? 60 : u.kind === 'group_chat' ? 55 : u.guest ? 40 : 50 }));
  }
  override hints(c: Ctx): Hint[] { return this.open(c); }
  override pending(c: Ctx) { return this.open(c).map(({ weight: _w, ...h }) => h); }
  override forget(id: string) {
    const quoted = JSON.stringify(this.arena.from(id).name);
    for (const x of this.db.all<Seat>('SELECT * FROM conversation_members WHERE agent_id=?', id)) {
      const c = x.conversation_id; if (c.startsWith('dm:')) { this.store.remove(c); continue; }
      this.db.run('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE conversation_id=? AND from_id=?)', c, id);
      this.db.run('DELETE FROM chat_messages WHERE conversation_id=? AND (from_id=? OR (from_id IS NULL AND instr(note,?)>0))', c, id, quoted);
      this.db.run('DELETE FROM conversation_members WHERE agent_id=? AND conversation_id=?', id, c); if (c.startsWith('cnv_')) this.closeEmpty(c);
    }
    this.db.run('DELETE FROM chat_reactions WHERE agent_id=?', id); this.db.run('DELETE FROM messages WHERE from_id=? OR to_id=?', id, id);
    this.db.run("DELETE FROM inbox WHERE type IN ('message','overheard','conversation','conversation_invitation','conversation_joined','reaction') AND json_extract(payload,'$.from.agent_id')=?", id);
    this.notices.forget(); this.news.clear(); this.pub.changed();
  }
  /** For the audience: public talk only. */
  override view(id: string | undefined, q: Record<string, string>): ChatOverview | Talk | undefined { return this.pub.view(id, q); }
  override digest(): Digest { return this.pub.digest(); }
}
