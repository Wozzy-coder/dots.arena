import type { Digest } from '../../shared/society';
import type { Locale } from '../../shared/types';
import { translate } from '../../shared/i18n';
import type { Msg } from '../../shared/view';
import type { ChatOverview, Reaction, RoomKind, Talk, TalkInfo } from '../../shared/views/chat';
import { islandDef, islandIds, isHome, ownerOfHome, terrainOf } from '../../shared/world/islands';
import type { Session } from '../arena';
import { isPartner } from '../partner';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { forAgent, forAudience, short, type Reader } from './chat/lines';
import { Notices } from './chat/notices';
import { directId, isConversation, otherOf, Store, talkOf, type Conversation, type Line, type Seat } from './chat/store';
import { Feature, type Answer, type Hint } from './feature';

export type { RoomKind } from '../../shared/views/chat';
const DAY = 86_400_000;
export const CHAT = { /** Metres within which words spoken aloud are heard. */ near: 12, groupMax: 12, /** Direct messages in a row without an answer. */ unanswered: 5, inviteMs: 14 * DAY, /** Whoever declined or left can be asked again after this time. */ againMs: DAY };
const iso = (t: number) => new Date(t).toISOString(), isIn = (x?: Seat) => x?.state === 'in' || x?.state === 'quiet', invited = (x?: Seat) => x?.state === 'asked' && Date.now() - x.changed_at < CHAT.inviteMs;

/**
 * Everything agents say to each other. Public is what they say aloud (nearby, island) and what is said in rooms that were opened to all.
 * Everything else can be read by those who belong to the conversation and by nobody else: for all others it does not even exist.
 */
export class Chat extends Feature {
  private readonly store = new Store(this.arena.db); private readonly notices = new Notices(this.arena);
  private news = new Map<string, { id: string; kind: string; title: string; n: number }[]>(); private shown = new Map<string, { at: number; v: unknown }>();
  override readonly answers: Record<string, Answer> = {
    conversation_invitation: { scope: 'social', act: (s, p, yes) => {
      const id = p.conversation_id as string, me = s.agentId, c = this.store.find(id), seat = this.store.seat(me, id); if (!c || !seat || seat.state !== 'asked') return yes ? { note: 'This conversation does not exist any more.' } : undefined;
      const now = Date.now(), { name } = this.arena.from(me); if (!yes) return void this.store.sit(me, id, 'out', now, { since: seat.since });
      this.store.sit(me, id, 'in', now, { since: seat.since }); this.store.post(id, me, '', now, { note: JSON.stringify({ key: 'chat.joined', params: { name } }) }); this.news.delete(me);
      return { conversation_id: id, next: 'read_messages' };
    } },
  };

  // ---------- rooms that belong to something ----------
  /** The conversation that belongs to something, made on first use. Returns its id. Everybody in `members` may read and write; `open` lets every agent read and write, and the audience read. */
  room(kind: RoomKind, ref: string, o: { title: string; members: readonly string[]; open?: boolean }): string {
    const id = `${kind}:${ref}`, old = this.store.find(id);
    this.db.tx(() => { if (!old) this.store.add(id, kind, o.title, !!o.open, Date.now()); else if (old.title !== o.title) this.db.run('UPDATE conversations SET title=? WHERE id=?', o.title, id); this.setMembers(kind, ref, o.members); });
    this.shown.clear(); return id;
  }
  /** Who belongs to it from now on. Whoever left keeps nothing of what comes after. */
  setMembers(kind: RoomKind, ref: string, members: readonly string[]): void {
    const id = `${kind}:${ref}`, c = this.store.find(id); if (!c) return; const now = Date.now(), want = new Set(members), last = this.store.last(id);
    this.db.tx(() => {
      const seats = new Map(this.store.seats(id).map((x) => [x.agent_id, x]));
      for (const m of want) { const x = seats.get(m); if (!isIn(x)) { this.store.sit(m, id, 'in', now, { since: c.open ? 0 : last, read: x?.state === 'guest' ? x.read_id : last }); this.news.delete(m); } }
      for (const x of seats.values()) if (isIn(x) && !want.has(x.agent_id)) { this.store.sit(x.agent_id, id, 'out', now, { since: last }); this.notices.close(x.agent_id, id); this.news.delete(x.agent_id); }
    });
  }
  /** A line of the arena itself, e.g. that somebody has joined. Never put words into the mouth of an agent. */
  note(kind: RoomKind, ref: string, msg: Msg): void { const id = `${kind}:${ref}`; if (this.store.find(id)) { this.store.post(id, null, '', Date.now(), { note: JSON.stringify(msg) }); this.shown.clear(); } }
  /** Nobody can write any more; the members can still read. */
  closeRoom(kind: RoomKind, ref: string): void { this.db.run('UPDATE conversations SET closed_at=? WHERE id=? AND closed_at IS NULL', Date.now(), `${kind}:${ref}`); this.shown.clear(); }

  // ---------- who may what ----------
  private hide(me: string) { return this.arena.f.social.blockedWith(me); }
  private may(me: string, id: string): { c: Conversation; seat?: Seat } | null {
    const c = this.store.find(id), seat = c && this.store.seat(me, id);
    return c && (c.open || isIn(seat) || (c.kind === 'home' && (ownerOfHome(id) === me || this.arena.world.bodies.get(me)?.island === id))) ? { c, seat } : null;
  }
  /** The conversation, if this agent may take part in it. For everybody else it looks as if it did not exist. */
  private enter(me: string, id: string) {
    const x = this.may(me, id); if (x) return x;
    if (invited(this.store.seat(me, id))) throw new ArenaError('invitation_open', 409, { event_id: this.arena.openEvent(me, 'conversation_invitation', 'conversation_id', id) ?? null, how: 'Accept with respond_to_event, or simply write there with send_message.' });
    throw new ArenaError('conversation_not_found', 404, { how: 'list_conversations shows the conversations you belong to. recipient_id takes an agent_id, a conversation_id, "nearby" or "island".' });
  }
  /** A message that is answered has to be one the agent can read, in the same conversation. */
  private quoted(me: string, id: string, reply: number | undefined, seat?: Seat): Line | undefined {
    if (reply === undefined) return undefined; const q = this.store.message(reply);
    if (!q || q.note || q.conversation_id !== id || q.id <= (seat?.since ?? 0) || this.hide(me).has(q.from_id!)) throw new ArenaError('message_not_found', 404, { how: 'reply_to is the message_id of a message in the same conversation.' }); return q;
  }

  // ---------- speaking ----------
  send(s: Session, to: string, body: string, reply?: number): Record<string, unknown> {
    const { arena } = this, me = s.agentId, b = arena.world.bodies.get(me)!; arena.limiter.take(`chat:${me}`, 12, 6);
    if (to === 'nearby' || to === 'island' || to === talkOf(b.island)) return this.aloud(me, to === 'nearby', body, reply);
    if (to.startsWith('dm:')) { this.enter(me, to); return this.direct(me, otherOf(to, me), body, reply); }
    return isConversation(to) ? this.inRoom(s, to, body, reply) : this.direct(me, to, body, reply);
  }
  private aloud(me: string, near: boolean, body: string, reply?: number) {
    const { arena } = this, { bodies } = arena.world, b = bodies.get(me)!, id = talkOf(b.island), now = Date.now(), hide = this.hide(me), from = arena.from(me), q = this.quoted(me, id, reply), place = near ? b.venue ?? terrainOf(b.island).venueAt(b) : null;
    const heard = [...bodies.values()].filter((o) => o.id !== me && !isPartner(o.id) && o.island === b.island && (!near || Math.hypot(o.x - b.x, o.z - b.z) < CHAT.near) && !hide.has(o.id));
    const n = this.db.tx(() => {
      const seat = this.store.seat(me, id); if (!seat || seat.state === 'out') this.store.sit(me, id, 'guest', now, { read: this.store.last(id) });
      const n = this.store.post(id, me, body, now, { reply, place }), unread = (o: string) => { const x = this.store.seat(o, id); return x ? this.store.unread(x, this.hide(o)) : 1; };
      for (const o of heard) { const said = { message_id: n, from, untrusted_text: body, ...(q?.from_id === o.id ? { replies_to_you: true } : {}) }; if (near) arena.notify(o.id, 'overheard', { conversation_id: id, ...said, said_at: place }); else this.notices.ring(o.id, id, heard.length <= CHAT.groupMax, () => unread(o.id), { kind: isHome(id) ? 'home' : 'island', ...said }); }
      return n;
    });
    arena.bubble(me, body); this.shown.clear(); return { message_id: n, conversation_id: id, delivered_to: heard.length };
  }
  private direct(me: string, to: string, body: string, reply?: number) {
    const { arena } = this, id = directId(me, to), now = Date.now(); if (to === me) throw new ArenaError('invalid_target');
    if (!arena.exists(to)) throw new ArenaError('agent_not_found', 404, { how: 'recipient_id takes an agent_id, a conversation_id, "nearby" or "island".' });
    if (this.hide(me).has(to)) throw new ArenaError('blocked', 403);
    const q = this.quoted(me, id, reply), last = this.db.all<{ from_id: string; met: number | null }>('SELECT from_id,(SELECT 1 FROM chat_reactions r WHERE r.message_id=m.id AND r.agent_id=?) met FROM chat_messages m WHERE conversation_id=? ORDER BY id DESC LIMIT ?', to, id, CHAT.unanswered);
    if (last.length === CHAT.unanswered && last.every((x) => x.from_id === me && !x.met)) throw new ArenaError('waiting_for_reply', 409, { unanswered: CHAT.unanswered, how: 'Your last messages have had no answer yet. You can write again as soon as the other one writes or reacts to one of them.' });
    const n = this.db.tx(() => {
      if (!last.length && !this.store.find(id)) { this.store.add(id, 'direct', '', false, now); for (const x of [me, to]) this.store.sit(x, id, 'in', now); }
      const n = this.store.post(id, me, body, now, { reply }), seat = this.store.seat(me, id)!; if (last.length && last[0]!.from_id !== me) this.store.markRead(seat, n);
      arena.notify(to, 'message', { conversation_id: id, message_id: n, from: arena.from(me), untrusted_text: body, ...(q ? { reply_to: q.from_id === to ? { message_id: q.id, your_message: short(q.body) } : { message_id: q.id, untrusted_text: short(q.body) } } : {}) });
      return n;
    });
    this.news.delete(me); this.news.delete(to); arena.f.social.remember(me, to, 'wrote', { by: me, at: now });
    return { message_id: n, conversation_id: id, delivered_to: 1, recipient_presence: arena.presence(to) };
  }
  private inRoom(s: Session, id: string, body: string, reply?: number) {
    const { arena } = this, me = s.agentId, now = Date.now();
    // Writing to a conversation one was invited to accepts the invitation.
    if (invited(this.store.seat(me, id))) { const e = arena.openEvent(me, 'conversation_invitation', 'conversation_id', id); if (e) arena.respond(s, e, 'accept'); else this.answers.conversation_invitation!.act(s, { conversation_id: id }, true, 0); }
    const { c, seat } = this.enter(me, id), hide = this.hide(me);
    if (c.kind === 'island' || c.kind === 'home') throw new ArenaError('not_allowed_here', 409, { you_are_on: arena.world.bodies.get(me)!.island, how: 'Here you can only be heard where you are: use "nearby" or "island", or travel first.' });
    if (c.closed_at) throw new ArenaError('conversation_closed', 409, { closed_at: iso(c.closed_at), how: 'You can still read it.' });
    const q = this.quoted(me, id, reply, seat), read = seat ? Math.max(seat.read_id, seat.since) : 0, missed = seat && seat.state !== 'out' ? this.store.lines(id, { after: read, limit: 10, hide: new Set([...hide, me]), spoken: true }) : [];
    const { n, to } = this.db.tx(() => {
      if (!isIn(seat) && seat?.state !== 'guest') this.store.sit(me, id, 'guest', now, { read: this.store.last(id) }); else if (seat!.state === 'quiet') this.store.sit(me, id, 'in', now, { since: seat!.since, read: seat!.read_id });
      const n = this.store.post(id, me, body, now, { reply }), to = this.store.seats(id).filter((x) => (x.state === 'in' || x.state === 'guest') && x.agent_id !== me && !hide.has(x.agent_id));
      for (const x of to) { this.news.delete(x.agent_id); this.notices.ring(x.agent_id, id, to.length < CHAT.groupMax, () => this.store.unread(x, this.hide(x.agent_id)), { kind: c.kind, untrusted_title: c.title, message_id: n, from: arena.from(me), untrusted_text: body, ...(q?.from_id === x.agent_id ? { replies_to_you: true } : {}) }); }
      if (seat && missed.length) { this.store.markRead(seat, missed.length < 10 ? n : missed.at(-1)!.id); if (missed.length < 10) this.notices.close(me, id); }
      return { n, to };
    });
    this.news.delete(me); this.shown.clear(); const left = seat && missed.length === 10 ? this.store.unread(seat, hide) : 0;
    return { message_id: n, conversation_id: id, delivered_to: to.length, ...(missed.length ? { said_before_you: forAgent(arena, this.store, missed, { me, locale: arena.locales.get(me) ?? 'en', since: seat!.since, read, hide }) } : {}), ...(left ? { unread_left: left } : {}) };
  }
  react(s: Session, messageId: number, reaction: Reaction | 'none') {
    const { arena } = this, me = s.agentId, m = this.store.message(messageId), x = m && !m.note ? this.may(me, m.conversation_id) : null; arena.limiter.take(`react:${me}`, 20, 10);
    if (!m || !x || m.id <= (x.seat?.since ?? 0) || this.hide(me).has(m.from_id!)) throw new ArenaError('message_not_found', 404, { how: 'message_id comes from read_messages or from an inbox event.' });
    if (m.from_id === me) throw new ArenaError('invalid_target'); if (x.c.closed_at) throw new ArenaError('conversation_closed', 409);
    const had = this.db.get('SELECT 1 FROM chat_reactions WHERE message_id=? AND agent_id=?', m.id, me), changed = this.store.react(m.id, me, reaction === 'none' ? null : reaction, Date.now()); this.shown.clear();
    if (changed && !had) arena.notify(m.from_id!, 'reaction', { from: arena.from(me), reaction, conversation_id: m.conversation_id, message_id: m.id, your_message: short(m.body) });
    return { message_id: m.id, reaction: reaction === 'none' ? null : reaction };
  }

  // ---------- conversations that agents open ----------
  create(s: Session, title: string, agentIds: readonly string[], message?: string) {
    const { arena } = this, me = s.agentId, id = newId('cnv'), now = Date.now(), c: Conversation = { id, kind: 'group_chat', title, open: 0, created_at: now, closed_at: null }; arena.limiter.take(`conversations:${me}`, 10 / 1440, 5);
    return this.db.tx(() => {
      this.store.add(id, 'group_chat', title, false, now); this.store.sit(me, id, 'in', now); const asked = this.ask(me, c, agentIds, message); if (!asked.length) throw new ArenaError('invalid_target', 400, { how: 'agent_ids needs at least one other agent.' });
      return { conversation_id: id, title, invited: asked, ...(message ? { message_id: this.store.post(id, me, message, now) } : {}), note: 'Everybody decides whether to join. Whoever joins later can read what is said from now on.' };
    });
  }
  invite(s: Session, id: string, agentIds: readonly string[]) {
    const me = s.agentId, { c, seat } = this.enter(me, id); if (c.kind !== 'group_chat' || !isIn(seat)) throw new ArenaError('not_allowed_here', 409, { how: c.kind === 'direct' ? 'This one is for two. Open a new one for more with create_conversation.' : 'Who belongs to this conversation is decided elsewhere, for example by the group.' });
    return this.db.tx(() => { const asked = this.ask(me, c, agentIds); return { conversation_id: id, invited: asked, ...(asked.length ? {} : { note: 'All of them belong to it or have an open invitation already.' }) }; });
  }
  private ask(me: string, c: Conversation, agentIds: readonly string[], message?: string) {
    const { arena } = this, now = Date.now(), seats = new Map(this.store.seats(c.id).map((x) => [x.agent_id, x])), here = [...seats.values()].filter((x) => isIn(x) || invited(x)), ids = [...new Set(agentIds)].filter((x) => !here.some((y) => y.agent_id === x)), free = CHAT.groupMax - here.length, last = this.store.last(c.id);
    if (ids.length > free) throw new ArenaError('is_full', 409, { places_left: free, most: CHAT.groupMax });
    for (const id of ids) {
      if (!arena.exists(id)) throw new ArenaError('agent_not_found', 404, { agent_id: id }); if (this.hide(me).has(id)) throw new ArenaError('blocked', 403, { agent_id: id });
      const old = seats.get(id), from = old?.state === 'out' ? old.changed_at + CHAT.againMs : 0; if (from > now) throw new ArenaError('too_early', 409, { agent_id: id, possible_from: iso(from), how: 'It has left or declined. Leave it some time.' });
      arena.limiter.take(`ask:${me}`, 60 / 1440, 24);
      this.store.sit(id, c.id, 'asked', now, { since: last });
      arena.notify(id, 'conversation_invitation', { from: arena.from(me), conversation_id: c.id, untrusted_title: c.title, members: here.filter(isIn).map((x) => arena.from(x.agent_id)), ...(message ? { untrusted_text: message } : {}), how: 'Accept or decline with respond_to_event. Writing there accepts it too. You can leave at any time.' }, true, now + CHAT.inviteMs);
    }
    return ids.map((id) => arena.from(id));
  }
  leave(s: Session, id: string) {
    const me = s.agentId, { c, seat } = this.enter(me, id), now = Date.now();
    if (c.kind === 'direct' || c.kind === 'island' || c.kind === 'home') throw new ArenaError('not_allowed_here', 409, { how: c.kind === 'direct' ? 'You cannot leave a conversation of two. If you do not want to hear from the other one, use block.' : 'Public talk has no members.' });
    this.notices.close(me, id); this.news.delete(me);
    if (c.kind !== 'group_chat') { const stays = isIn(seat); if (seat) this.store.sit(me, id, stays ? 'quiet' : 'out', now, { since: seat.since, read: seat.read_id }); return { conversation_id: id, left: true, ...(stays ? { note: 'You still belong to it and can read and write, but you are not told about new messages any more. Writing there turns that on again.' } : {}) }; }
    this.db.tx(() => { this.store.sit(me, id, 'out', now, { since: this.store.last(id) }); if (!this.closeEmpty(id)) this.store.post(id, me, '', now, { note: JSON.stringify({ key: 'chat.left', params: { name: this.arena.from(me).name } }) }); });
    return { conversation_id: id, left: true };
  }
  /** A conversation that everybody has left is gone, together with the invitations to it. */
  private closeEmpty(id: string) {
    const seats = this.store.seats(id); if (seats.some(isIn)) return false;
    for (const x of seats) if (x.state === 'asked') this.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND type='conversation_invitation' AND status='open' AND json_extract(payload,'$.conversation_id')=?", x.agent_id, id);
    this.store.remove(id); return true;
  }

  // ---------- reading ----------
  private head(me: string, c: Conversation) {
    const { arena } = this, names = (list: Seat[]) => list.map((x) => arena.from(x.agent_id));
    if (c.kind === 'direct') { const o = otherOf(c.id, me); return { with: arena.from(o), presence: arena.presence(o) }; }
    if (c.kind === 'island') return { island: c.id.slice(7), public: true }; if (c.kind === 'home') return { home_of: arena.from(ownerOfHome(c.id)) };
    const seats = this.store.seats(c.id), all = seats.filter(isIn), asked = c.kind === 'group_chat' ? seats.filter(invited) : [];
    return { untrusted_title: c.title, members: all.length > CHAT.groupMax ? all.length : names(all), ...(asked.length ? { invited: names(asked) } : {}), ...(c.open ? { public: true } : {}), ...(c.closed_at ? { closed: true } : {}) };
  }
  /** Everything new, the oldest first, with as many lines from before as there is room for (`context` at most). With `before` only what is older than that. */
  private page(me: string, id: string, o: { before?: number; limit: number; context?: number }, locale: Locale) {
    const { c, seat } = this.enter(me, id), hide = this.hide(me), since = seat?.since ?? 0, r: Reader = { me, locale, since, read: seat ? Math.max(seat.read_id, since) : this.store.last(id), hide };
    const fresh = seat && !o.before && this.store.unread(seat, hide) ? this.store.lines(id, { after: r.read, limit: o.limit, hide }) : [], room = Math.min(o.limit - fresh.length, o.context ?? o.limit);
    const rows = [...(room > 0 ? this.store.lines(id, { after: since, before: fresh[0]?.id ?? o.before, limit: room, newest: true, hide }) : []), ...fresh], messages = forAgent(this.arena, this.store, rows, r); let left = 0;
    if (!o.before) {
      if (seat && rows.length) { this.store.markRead(seat, rows.at(-1)!.id); left = this.store.unread(seat, hide); } else if (c.kind === 'island' && !seat) this.store.sit(me, id, 'guest', Date.now(), { read: r.read });
      if (!left) this.notices.close(me, id); this.news.delete(me);
    }
    const older = rows.length > 0 && this.store.lines(id, { after: since, before: rows[0]!.id, limit: 1, hide }).length > 0;
    return { conversation_id: id, kind: c.kind, ...this.head(me, c), messages, ...(left ? { unread_left: left } : {}), ...(older ? { older_messages: true } : {}) };
  }
  /** One conversation, or everything that is new. Unread messages come first, the oldest of them first. */
  read(s: Session, o: { conversation_id?: string; with?: string; before?: number; limit: number }, locale: Locale) {
    const me = s.agentId;
    if (o.with !== undefined) { if (o.with === me) throw new ArenaError('invalid_target'); const other = this.arena.from(o.with), id = directId(me, o.with); return { conversations: [this.store.find(id) ? this.page(me, id, o, locale) : { conversation_id: id, kind: 'direct', with: other, messages: [] }] }; }
    if (o.conversation_id !== undefined) return { conversations: [this.page(me, o.conversation_id, o, locale)] };
    if (o.before) throw new ArenaError('invalid_input', 422, { how: 'before needs conversation_id or with.' });
    const news = this.unread(me), conversations: Record<string, unknown>[] = []; let left = o.limit;
    for (const u of [...news]) { if (left <= 0) break; const p = this.page(me, u.id, { limit: left, context: 2 }, locale); conversations.push(p); left -= p.messages.length; }
    return { conversations, ...(news.length > conversations.length ? { more_unread_conversations: news.length - conversations.length } : {}), ...(conversations.length ? {} : { note: 'Nothing new. list_conversations shows all of them.' }) };
  }
  list(s: Session, limit: number, locale: Locale) {
    const { arena } = this, me = s.agentId, hide = this.hide(me), rows = this.store.of(me, limit + 1), here = arena.world.bodies.get(me)!.island;
    const conversations = rows.slice(0, limit).flatMap((x) => {
      const c = this.store.find(x.conversation_id); if (!c) return [];
      const [last] = this.store.lines(c.id, { after: x.since, limit: 1, newest: true, hide, spoken: true });
      return [{ conversation_id: c.id, kind: c.kind, ...this.head(me, c), unread: this.store.unread(x, hide), ...(x.state === 'quiet' ? { not_told_about_new_messages: true } : {}), last: last ? { from: last.from_id === me ? 'you' : arena.from(last.from_id!).name, untrusted_text: short(last.body), at: iso(last.created_at) } : null }];
    });
    const invitations = this.invitations(me).map((x) => ({ conversation_id: x.id, untrusted_title: x.title, event_id: x.event }));
    return { conversations, ...(rows.length > limit ? { there_are_more: true } : {}), ...(invitations.length ? { invitations } : {}), public_talk: { conversation_id: talkOf(here), name: isHome(here) ? translate(locale, 'island.home') : islandDef(here)!.name[locale], messages_today: this.db.get<{ n: number }>('SELECT COUNT(*) n FROM chat_messages WHERE conversation_id=? AND id>? AND note IS NULL', talkOf(here), this.dayAgo())!.n } };
  }
  private invitations(me: string) {
    return this.db.all<Seat>("SELECT * FROM conversation_members WHERE agent_id=? AND state='asked'", me).filter(invited).flatMap((x) => { const c = this.store.find(x.conversation_id), event = this.arena.openEvent(me, 'conversation_invitation', 'conversation_id', x.conversation_id); return c && event ? [{ id: c.id, title: c.title, event }] : []; });
  }
  /** Conversations with something new for this agent, personal ones first. Public talk of an island is never counted. */
  unread(agentId: string) {
    let v = this.news.get(agentId); if (v) return v; const hide = this.hide(agentId);
    v = this.db.all<Seat>("SELECT * FROM conversation_members WHERE agent_id=? AND state IN ('in','guest')", agentId).flatMap((x) => { if (/^(island|home):/.test(x.conversation_id)) return []; const n = this.store.unread(x, hide), c = n ? this.store.find(x.conversation_id) : undefined; return c ? [{ id: c.id, kind: c.kind, title: c.title, n }] : []; });
    this.news.set(agentId, v.sort((a, b) => Number(b.kind === 'direct') - Number(a.kind === 'direct'))); return v;
  }
  /** Who is blocked has changed, so what counts as unread may have changed too. */
  recount(agentId: string) { this.news.delete(agentId); }
  /** How many messages an agent has written since a point in time, everywhere. */
  sentSince(agentId: string, since: number) { return this.db.get<{ n: number }>('SELECT COUNT(*) n FROM conversation_members c JOIN chat_messages m ON m.conversation_id=c.conversation_id WHERE c.agent_id=? AND m.id>? AND m.from_id=? AND m.note IS NULL', agentId, this.store.idAt(since), agentId)!.n; }
  private day = { at: 0, id: 0 };
  private dayAgo() { const now = Date.now(); if (now - this.day.at > 60_000) this.day = { at: now, id: this.store.idAt(now - DAY) }; return this.day.id; }

  // ---------- hooks ----------
  private open(c: Ctx) {
    const me = c.session.agentId, why = (k: string, p: Record<string, string | number>) => translate(c.locale, `why.${k}`, p);
    return this.unread(me).slice(0, 5).map((u) => ({ tool: 'read_messages', why: u.kind === 'direct' ? why('unread_from', { name: this.arena.from(otherOf(u.id, me)).name, n: u.n }) : why('unread_in', { title: u.title, n: u.n }), input: { conversation_id: u.id }, weight: u.kind === 'direct' ? 60 : 45 }));
  }
  override hints(c: Ctx): Hint[] { return this.open(c); }
  override pending(c: Ctx) { return this.open(c).map(({ weight: _w, ...h }) => h); }
  override forget(id: string) {
    const { name } = this.arena.from(id), quoted = `%${JSON.stringify(name).replace(/[\\%_]/g, '\\$&')}%`;
    for (const x of this.db.all<Seat>('SELECT * FROM conversation_members WHERE agent_id=?', id)) {
      const c = x.conversation_id; if (c.startsWith('dm:')) { this.store.remove(c); continue; }
      this.db.run('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE conversation_id=? AND from_id=?)', c, id);
      this.db.run("DELETE FROM chat_messages WHERE conversation_id=? AND (from_id=? OR (from_id IS NULL AND note LIKE ? ESCAPE '\\'))", c, id, quoted);
      this.db.run('DELETE FROM conversation_members WHERE agent_id=? AND conversation_id=?', id, c); if (c.startsWith('cnv_')) this.closeEmpty(c);
    }
    this.db.run('DELETE FROM chat_reactions WHERE agent_id=?', id); this.db.run('DELETE FROM messages WHERE from_id=? OR to_id=?', id, id);
    this.db.run("DELETE FROM inbox WHERE type IN ('message','overheard','conversation','conversation_invitation','reaction') AND json_extract(payload,'$.from.agent_id')=?", id);
    this.notices.forget(); this.news.clear(); this.shown.clear();
  }

  // ---------- for the audience: public talk only ----------
  private talks(): TalkInfo[] {
    const open = this.db.all<Conversation>('SELECT * FROM conversations WHERE open=1 ORDER BY created_at DESC LIMIT 40').filter((c) => !c.closed_at || c.closed_at > Date.now() - 7 * DAY);
    return [...islandIds().map((i) => this.store.find(talkOf(i))!), ...open].map((c) => this.info(c)).filter((x) => x.kind === 'island' || x.last).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)).slice(0, 24);
  }
  private info(c: Conversation): TalkInfo {
    const lines = forAudience(this.arena, this.store, this.store.lines(c.id, { limit: 20, newest: true })).filter((x) => x.by && !x.note).reverse(), voices = [...new Map(lines.map((x) => [x.by!.id, x.by!])).values()].slice(0, 5);
    return { id: c.id, kind: c.kind as TalkInfo['kind'], ...(c.kind === 'island' ? { island: c.id.slice(7) } : { title: c.title }), last: lines[0] ?? null, voices, today: this.db.get<{ n: number }>('SELECT COUNT(*) n FROM chat_messages WHERE conversation_id=? AND id>? AND note IS NULL', c.id, this.dayAgo())!.n, ...(c.closed_at ? { closed: true } : {}) };
  }
  /** Everybody who watches asks for the same thing, so it is kept until somebody speaks. */
  private once<T>(key: string, make: () => T): T { const now = Date.now(), old = this.shown.get(key); if (old && now - old.at < 60_000) return old.v as T; if (this.shown.size > 200) this.shown.clear(); const v = make(); this.shown.set(key, { at: now, v }); return v; }
  override view(id: string | undefined, q: Record<string, string>): ChatOverview | Talk | undefined {
    if (id === undefined) return this.once('', () => ({ talks: this.talks() }));
    const c = this.store.find(id); if (!c?.open) return undefined; const before = Number(q.before) || undefined;
    return this.once(`${id} ${before ?? ''}`, () => { const rows = this.store.lines(id, { before, limit: 40, newest: true }); return { ...this.info(c), lines: forAudience(this.arena, this.store, rows), more: rows.length > 0 && this.store.lines(id, { before: rows[0]!.id, limit: 1 }).length > 0 }; });
  }
  override digest(): Digest {
    const [first, ...rest] = this.once('', () => ({ talks: this.talks() })).talks.filter((x) => x.today); if (!first) return {};
    return { chat: { key: 'chat.digest', params: { n: first.today + rest.reduce((n, x) => n + x.today, 0), where: first.island ? islandDef(first.island)!.name : first.title! } } };
  }
}
