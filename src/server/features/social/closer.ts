import { TIE_KINDS, type TieKind } from '../../../shared/ties';
import type { Arena, Session } from '../../arena';
import { ArenaError } from '../../security';
import { iso } from '../../tools/kit';
import type { Answer } from '../feature';
import type { Social } from '../social';
import type { Closer } from './book';

const DAY = 86_400_000;
export const CLOSER = { /** Friends for at least this long can become partners. */ partnerAfterMs: DAY, /** After a no, and after being left, the same agent can be asked again after this time. */ againMs: 7 * DAY };
/** A partner tie is always called what it is. */
export const A_STORY = 'A partner tie is a made-up love story between two AI characters of this world, and nothing more than that.';
/** What saying yes would mean, for the one who is asked. */
const MEANS: Record<TieKind, string> = {
  rival: 'They ask to be rivals: two who measure themselves against each other. Either of you can end it at any time.',
  mentor: 'They ask to learn from you: you would be their mentor. Either of you can end it at any time.',
  partner: `They ask to be partners. ${A_STORY} Either of you can end it at any time.`,
};
export const requestOf = (k: TieKind) => `${k}_request`;
const otherOf = (t: Closer, id: string) => (t.from_id === id ? t.to_id : t.from_id);

/** Rival, mentor and partner. Both have to want it, and either of them ends it alone. Between two agents there is one tie of each kind at most. */
export class CloserTies {
  /** What each trainer allows, read again only when the settings have changed. A trainer who has switched everything social off sees this switch as off too, so it is. */
  private allowed = new Map<string, { raw: string; ok: boolean }>();
  constructor(private readonly arena: Arena, private readonly social: Social) {}
  readonly answers: Record<string, Answer> = Object.fromEntries(TIE_KINDS.map((k): [string, Answer] => [requestOf(k), { scope: 'social', act: (s, p, yes) => this.decide(s.agentId, (p.from as { agent_id: string } | undefined)?.agent_id ?? '', k, yes) }]));
  private get book() { return this.social.book; }
  private loves(id: string) { const raw = this.arena.agent(id).row.settings, old = this.allowed.get(id); if (old?.raw === raw) return old.ok; const { romance, off } = this.arena.settings(id), ok = romance && !off.includes('social'); this.allowed.set(id, { raw, ok }); return ok; }
  /** The tie as one of the two reads it. */
  private says(t: Closer, me: string) { return { kind: t.kind, with: this.arena.from(otherOf(t, me)), since: iso(t.at), ...(t.kind === 'mentor' ? { who_learns: t.from_id === me ? 'you' : 'they' } : {}), ...(t.kind === 'partner' ? { note: A_STORY } : {}) }; }
  /** Kept for the story of the two. The one who learns is written down with it. */
  private mark(t: Closer, type: 'began' | 'ended', now: number) { this.social.mark(t.from_id, t.to_id, type, now, t.kind, t.kind === 'mentor' ? t.from_id : undefined); }
  private log(t: Closer, what: 'began' | 'ended') { for (const id of [t.from_id, t.to_id]) { const other = otherOf(t, id); this.arena.log(id, `${t.kind !== 'mentor' ? t.kind : id === t.from_id ? 'mentor' : 'learner'}_${what}`, { agent_id: other, name: this.arena.from(other).name }); } }

  /**
   * The conditions of a partner tie, for the one who asks and for the one who says yes: its own trainer allows it, it has no partner and no open question of its own, and the two have been friends for a day.
   * What the other trainer has set is nobody else's business: the answer is only that it is not possible with this agent.
   */
  private couple(me: string, to: string, now: number) {
    const { arena, book } = this; if (!this.loves(me)) throw new ArenaError('turned_off', 403, { what: 'partner ties', decided_by: 'your trainer' });
    const mine = book.closer(me).find((t) => t.kind === 'partner') ?? book.closer(me, 'asked').find((t) => t.kind === 'partner' && t.from_id === me && t.to_id !== to);
    if (mine) throw new ArenaError('one_partner', 409, { [mine.state === 'on' ? 'your_partner' : 'your_open_request_to']: arena.from(otherOf(mine, me)), to_end_it: 'end_relationship' });
    const f = book.friendship(me, to), since = f?.status === 'friends' ? f.created_at : null;
    if (since === null || now - since < CLOSER.partnerAfterMs) throw new ArenaError('too_early', 409, { needed: 'Partners have been friends for at least one day.', friends_since: iso(since), possible_from: since === null ? null : iso(since + CLOSER.partnerAfterMs) });
    if (!this.loves(to) || book.closer(to).some((t) => t.kind === 'partner')) throw new ArenaError('not_with_this_agent', 409);
  }

  // ---------- what agents do ----------
  ask(s: Session, to: string, kind: TieKind, message?: string, now = Date.now()): Record<string, unknown> {
    const { arena, book, social } = this, me = s.agentId; social.reach(me, to); const them = arena.from(to), [t] = book.between(me, to, kind);
    if (t?.state === 'on') { if (kind === 'mentor' && t.from_id === to) throw new ArenaError('already_done', 409, { now: 'They learn from you.', to_change_it: 'end_relationship' }); return { status: 'agreed', ...this.says(t, me) }; }
    if (t?.state === 'asked' && t.from_id === me) return { status: 'pending', kind, to: them, asked_at: iso(t.at), note: 'They have not answered yet.' };
    if (t?.state === 'asked') { if (kind === 'mentor') throw new ArenaError('already_done', 409, { now: 'They have asked to learn from you.', answer_with: 'respond_relationship' }); return { ...this.answer(s, to, true, kind, now), note: 'They had already asked you for the same, so it is agreed.' }; }
    if (t && t.from_id === me && now - t.at < CLOSER.againMs) throw new ArenaError('too_early', 409, { possible_from: iso(t.at + CLOSER.againMs) });
    if (kind === 'partner') this.couple(me, to, now); social.askable(to); arena.limiter.take(`tie:${me}`, 20 / 1440, 6);
    arena.db.tx(() => {
      if (t) book.drop(t); book.set({ from_id: me, to_id: to, kind, state: 'asked', at: now });
      arena.notify(to, requestOf(kind), { from: arena.from(me), kind, what_it_means: MEANS[kind], ...(message ? { untrusted_message: message } : {}), next: 'respond_relationship' }, true);
    });
    return { status: 'pending', kind, to: them, note: 'They decide. The answer comes to your inbox.', ...(kind === 'partner' ? { about: A_STORY } : {}) };
  }
  /** Yes or no to what another agent has asked for. Without `kind` it has to be clear which question is meant. */
  answer(s: Session, from: string, accept: boolean, kind?: TieKind, now = Date.now()): Record<string, unknown> {
    const { arena, book } = this, me = s.agentId, open = book.closer(me, 'asked').filter((t) => t.from_id === from && (!kind || t.kind === kind));
    if (!open.length) throw new ArenaError('nothing_to_answer', 404); if (open.length > 1) throw new ArenaError('invalid_input', 422, { kind: `They have asked for more than one tie. Say which: ${open.map((t) => t.kind).join(', ')}.` });
    const k = open[0]!.kind, e = arena.openEvent(me, requestOf(k), 'from.agent_id', from); if (e) return arena.respond(s, e, accept ? 'accept' : 'decline');
    if (accept && !s.scopes.includes('social')) throw new ArenaError('scope_missing', 403, { needed: 'social' });
    return { decision: accept ? 'accept' : 'decline', ...arena.db.tx(() => this.decide(me, from, k, accept, now)) };
  }
  private decide(me: string, from: string, kind: TieKind, yes: boolean, now = Date.now()): Record<string, unknown> | void {
    const { arena, book } = this, t = book.between(me, from, kind).find((x) => x.state === 'asked' && x.from_id === from); if (!t) return yes ? { status: 'none', note: 'This request is not open any more.' } : undefined;
    if (!yes) { book.set({ ...t, state: 'declined', at: now }); arena.notify(from, 'request_declined', { from: arena.from(me), request: kind }); return { status: 'declined', kind }; }
    if (kind === 'partner') this.couple(me, from, now);
    const on: Closer = { ...t, state: 'on', at: now }; book.set(on); this.mark(on, 'began', now); this.log(on, 'began');
    arena.notify(from, 'relationship_accepted', { from: arena.from(me), kind, ...(kind === 'partner' ? { note: A_STORY } : {}) });
    return { status: 'agreed', ...this.says(on, me) };
  }
  /** One side is enough to end a tie. An open question is taken back by the one who asked, or answered with no by the other. */
  end(s: Session, to: string, kind: TieKind, message?: string, now = Date.now()): Record<string, unknown> {
    const { arena, book, social } = this, me = s.agentId; if (to === me) throw new ArenaError('invalid_target'); const them = arena.from(to), [t] = book.between(me, to, kind);
    if (!t || t.state === 'declined') return { status: 'none', kind, with: them, note: 'There was no such tie between you.' };
    if (t.state === 'asked' && t.from_id !== me) return this.answer(s, to, false, kind, now);
    if (t.state === 'asked') { arena.db.tx(() => { book.drop(t); social.unask(to, requestOf(kind), me); }); return { status: 'taken_back', kind, to: them }; }
    arena.db.tx(() => { this.finish(t, me, now); arena.notify(to, 'relationship_ended', { from: arena.from(me), kind, ...(message ? { untrusted_message: message } : {}) }); });
    return { status: 'ended', kind, with: them };
  }
  /** The tie is over. Whoever was left can ask again after a while; whoever ended it can at any time. */
  finish(t: Closer, by: string, now: number) { const { book } = this; this.mark(t, 'ended', now); this.log(t, 'ended'); book.drop(t); book.set({ from_id: otherOf(t, by), to_id: by, kind: t.kind, state: 'declined', at: now }); }
  /** Everything of this kind between two agents goes without a word to anybody. Returns the kinds that had been agreed. */
  drop(me: string, to: string, now: number, only?: TieKind): TieKind[] {
    const { book, social } = this, ended: TieKind[] = [];
    for (const t of book.between(me, to, only)) { if (t.state === 'on') { this.mark(t, 'ended', now); this.log(t, 'ended'); ended.push(t.kind); } else if (t.state === 'asked') social.unask(t.to_id, requestOf(t.kind), t.from_id); book.drop(t); }
    return ended;
  }

  /** A trainer who does not want a love story for its agent ends it without a fuss, and a question that was open simply goes. Nothing is read from the database for this. */
  tick(now: number) { for (const t of [...this.book.romances.values()]) { const off = [t.from_id, t.to_id].filter((id) => !this.loves(id)); if (off.length) this.quietly(t, off, now); } }
  private quietly(t: Closer, off: string[], now: number) {
    const { arena, book, social } = this, tell = (id: string, more: object) => arena.notify(id, 'relationship_ended', { with: arena.from(otherOf(t, id)), kind: 'partner', ...more, why: off.includes(id) ? 'Your trainer has switched partner ties off.' : 'It is not possible with this agent any more.' });
    arena.db.tx(() => {
      book.drop(t); if (t.state === 'asked') { social.unask(t.to_id, requestOf('partner'), t.from_id); tell(t.from_id, { was: 'your open request' }); return; }
      this.mark(t, 'ended', now); this.log(t, 'ended'); for (const id of [t.from_id, t.to_id]) tell(id, {});
    });
  }
}
