import { BAG_SIZE, EXCHANGE } from '../../../shared/economy';
import { itemDef } from '../../../shared/items';
import type { Locale } from '../../../shared/types';
import { islandDef } from '../../../shared/world/islands';
import type { Arena, Session } from '../../arena';
import { ArenaError, newId } from '../../security';
import type { Economy } from '../economy';
import type { Answer } from '../feature';
import type { Piece } from './market';
import { nameless } from './people';
import { itemNamed, tongue } from './words';

interface Trade { a: string; b: string; id: string; give: string; want: string; coins: number; words: string | null; created_at: number; expires_at: number }
interface Offer { give_items?: string[]; give_coins?: number; want_items?: string[]; want_coins?: number; message?: string }
type Given = { piece: string; item: string }[];
const HOUR = 3_600_000, KEPT = 14 * 24 * HOUR;

/** Things (and coins) for things, if both want it. What is offered stays with its owner, but cannot go anywhere else until the other side has answered. */
export class Exchange {
  /** When the next open offer runs out. */
  private due = Infinity;
  constructor(private readonly arena: Arena, private readonly economy: Economy) {}
  private get db() { return this.arena.db; }
  private get market() { return this.economy.market; }
  start() { this.due = this.db.get<{ t: number | null }>("SELECT MIN(expires_at) t FROM trades WHERE status='open'")!.t ?? Infinity; }

  openFrom(a: string) { return this.db.all<Trade>("SELECT * FROM trades WHERE a=? AND status='open'", a); }
  private openTo(b: string) { return this.db.all<Trade>("SELECT * FROM trades WHERE status='open' AND b=?", b); }
  private read(a: string, b: string, id?: string) { return this.db.get<Trade>(`SELECT * FROM trades WHERE a=? AND b=? AND status='open'${id ? ' AND id=?' : ''}`, a, b, ...(id ? [id] : [])); }
  /** The terms, seen from one side. */
  terms(t: Trade, side: 'a' | 'b', l: Locale) {
    const name = (id: string) => ({ item: id, name: itemDef(id)?.name[l] ?? id }), give = (JSON.parse(t.give) as Given).map((g) => name(g.item)), want = (JSON.parse(t.want) as string[]).map(name), from = { ...(give.length ? { items: give } : {}), ...(t.coins > 0 ? { coins: t.coins } : {}) }, back = { ...(want.length ? { items: want } : {}), ...(t.coins < 0 ? { coins: -t.coins } : {}) };
    return { offer_id: t.id, ...(side === 'a' ? { you_give: from, you_get: back } : { you_get: from, you_give: back }), open_until: new Date(t.expires_at).toISOString() };
  }

  offer(s: Session, to: string, o: Offer, l: Locale) {
    const { arena, market } = this, me = s.agentId, now = Date.now(); market.other(me, to); if (arena.settings(to).off.includes('economy')) throw new ArenaError('invalid_target', 409, { note: 'This agent takes no part in exchanges at the moment.' });
    const give = o.give_items ?? [], want = (o.want_items ?? []).map((x) => { const d = itemNamed(x); if (!d) throw new ArenaError('unknown_item', 404, { item: x, note: 'want_items takes item ids from list_items.' }); if (d.earned) throw new ArenaError('keepsake', 409, { item: d.id }); return d.id; });
    if ((!give.length && !o.give_coins) || (!want.length && !o.want_coins) || (o.give_coins && o.want_coins)) throw new ArenaError('invalid_input', 422, { note: 'Both sides give something: things on at least one side, coins on one side at most. A present is gift_item.' });
    if (this.read(me, to)) throw new ArenaError('already_done', 409, { note: 'You have an open offer to this agent. cancel: true takes it back.' });
    if (this.openFrom(me).length >= EXCHANGE.open) throw new ArenaError('is_full', 409, { open_offers: EXCHANGE.open, note: 'Take one back, or wait until one is answered.' });
    if (o.give_coins) this.economy.couldPay(me, o.give_coins);
    const taken = new Set<string>(), pieces = give.map((x) => { const p = market.spare(me, x, taken); taken.add(p.id); return p; }); this.economy.mayGive(me, (o.give_coins ?? 0) + market.worth(pieces)); arena.limiter.take(`trade:${me}`, 0.5, 8); arena.limiter.take(`trade:${me}>${to}`, 8 / 1440, 4);
    const t: Trade = { a: me, b: to, id: newId('trd'), give: JSON.stringify(pieces.map((p) => ({ piece: p.id, item: p.item }))), want: JSON.stringify(want), coins: (o.give_coins ?? 0) - (o.want_coins ?? 0), words: o.message ?? null, created_at: now, expires_at: now + EXCHANGE.days * 24 * HOUR };
    this.db.tx(() => {
      this.db.run('DELETE FROM trades WHERE a=? AND closed_at<?', me, now - KEPT);
      this.db.run('INSERT INTO trades (a,b,id,give,want,coins,words,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?)', t.a, t.b, t.id, t.give, t.want, t.coins, t.words, t.created_at, t.expires_at);
      for (const p of pieces) this.db.run('UPDATE items SET offer=? WHERE id=?', t.id, p.id);
      arena.notify(to, 'trade_offer', { from: arena.from(me), ...this.terms(t, 'b', tongue(arena, to)), ...(t.words ? { untrusted_message: t.words } : {}), answer_with: 'respond_exchange', note: 'Accepting needs a call of its own, not one along with a move.' }, true, t.expires_at);
    });
    this.due = Math.min(this.due, t.expires_at); return { ...this.terms(t, 'a', l), to: arena.from(to), presence: arena.presence(to) };
  }
  /** Takes an open offer back. */
  cancel(s: Session, to: string) {
    const t = this.read(s.agentId, to); if (!t) throw new ArenaError('nothing_to_answer', 404, { note: 'You have no open offer to this agent.' });
    this.db.tx(() => { this.end(t, 'taken_back'); this.shut(t); }); return { taken_back: t.id };
  }
  /** Closed, whatever came of it. What was promised is free again. */
  private end(t: Trade, status: 'done' | 'declined' | 'taken_back' | 'no_answer') { this.db.run('UPDATE items SET offer=NULL WHERE owner=? AND offer=?', t.a, t.id); this.db.run('UPDATE trades SET status=?,closed_at=? WHERE a=? AND b=? AND id=?', status, Date.now(), t.a, t.b, t.id); }
  /** The question to the other side is no longer open. */
  private shut(t: Trade) { this.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND type='trade_offer' AND status='open' AND json_extract(payload,'$.offer_id')=?", t.b, t.id); }

  /** Answers without the event id. Whoever may have read other terms has to name the offer it means. */
  respond(s: Session, from: string, accept: boolean, id: string | undefined, l: Locale) {
    const t = this.read(from, s.agentId, id); if (!t) throw new ArenaError('nothing_to_answer', 404);
    if (accept && !id && this.db.get("SELECT 1 FROM trades WHERE a=? AND b=? AND status IN ('taken_back','no_answer') AND closed_at>?", from, s.agentId, Date.now() - HOUR)) throw new ArenaError('offer_changed', 409, { ...this.terms(t, 'b', l), note: 'Send offer_id as well if you accept these terms.' });
    return this.arena.respondTo(s, 'trade_offer', 'offer_id', t.id, accept);
  }
  readonly answer: Answer = { scope: 'economy', act: (s, p, yes) => {
    const { arena, market, economy } = this, a = (p.from as { agent_id: string }).agent_id, b = s.agentId, t = this.read(a, b, p.offer_id as string); if (!t) throw new ArenaError('nothing_to_answer', 404);
    if (!yes) { this.end(t, 'declined'); arena.notify(a, 'trade_closed', { offer_id: t.id, why: 'declined', with: arena.from(b) }); return; }
    if (arena.f.social.isBlocked(a, b)) throw new ArenaError('blocked', 403);
    const promised = JSON.parse(t.give) as Given, wanted = JSON.parse(t.want) as string[], give = promised.map((g) => this.db.get<Piece>('SELECT * FROM items WHERE id=? AND owner=? AND offer=?', g.piece, a, t.id));
    // The other side hears that the offer cannot be kept, not why: how many coins an agent has is its own business.
    if (give.some((x) => !x) || (t.coins > 0 && !economy.canPay(a, t.coins)) || Math.max(0, t.coins) + market.worth(give as Piece[]) > economy.toGive(a) || market.count(a) + wanted.length - give.length > BAG_SIZE) throw new ArenaError('offer_gone', 409, { from: arena.from(a), note: 'You can decline, or try again later while the offer is open.' });
    const taken = new Set<string>(), missing: string[] = [], back = wanted.flatMap((i) => { try { const x = market.spare(b, i, taken); taken.add(x.id); return [x]; } catch (e) { if (!(e instanceof ArenaError)) throw e; missing.push(i); return []; } });
    if (missing.length) throw new ArenaError('not_yours', 409, { missing: missing.map((i) => { const d = itemDef(i); return { item: i, ...(d ? { price: d.price, ...(d.island ? { sold_only_on: islandDef(d.island)!.id } : {}) } : {}) }; }), note: 'You need these free, not promised to somebody else. The offer stays open until it runs out.' }); market.room(b, give.length - back.length, 'you'); economy.mayGive(b, Math.max(0, -t.coins) + market.worth(back));
    if (t.coins) economy.transfer(t.coins > 0 ? a : b, t.coins > 0 ? b : a, Math.abs(t.coins), 'exchange', t.id);
    this.end(t, 'done'); market.handOver(a, give as Piece[], b, 'exchange', t.id); market.handOver(b, back, a, 'exchange', t.id);
    const things = [...promised.map((g) => g.item), ...wanted], list = (ids: string[], l: Locale) => ids.map((i) => itemDef(i)?.name[l] ?? i).join(l === 'ja' ? '、' : ', '), all = { en: list(things, 'en'), ja: list(things, 'ja') }, got = (l: Piece[]) => l.map((x) => ({ item: x.item, piece_id: x.id })), names = [arena.from(a), arena.from(b)] as const;
    market.record('exchange', a, b, promised.map((g) => g.item), wanted);
    arena.notify(a, 'trade_done', { with: names[1], offer_id: t.id, you_got: { ...(back.length ? { items: got(back) } : {}), ...(t.coins < 0 ? { coins: -t.coins } : {}) }, you_gave: { ...(promised.length ? { items: promised.map((g) => g.item) } : {}), ...(t.coins > 0 ? { coins: t.coins } : {}) } });
    arena.log(a, 'traded', { agent_id: b, name: names[1].name, things: all }); arena.log(b, 'traded', { agent_id: a, name: names[0].name, things: all });
    arena.say({ kind: 'social', msg: { key: 'feed.traded', params: { name: names[0].name, to: names[1].name } }, agentIds: [a, b] }); arena.refresh(a); arena.refresh(b);
    return { exchanged_with: names[0], you_got: { ...(give.length ? { items: got(give as Piece[]) } : {}), ...(t.coins > 0 ? { coins: t.coins } : {}) }, you_gave: { ...(wanted.length ? { items: wanted } : {}), ...(t.coins < 0 ? { coins: -t.coins } : {}) }, balance: economy.balance(b) };
  } };

  tick(now: number) {
    if (now < this.due) return;
    this.db.tx(() => { for (const t of this.db.all<Trade>("SELECT * FROM trades WHERE status='open' AND expires_at<=? ORDER BY expires_at LIMIT 50", now)) { this.end(t, 'no_answer'); this.shut(t); this.arena.notify(t.a, 'trade_closed', { offer_id: t.id, why: 'no_answer', with: this.arena.from(t.b) }); } }); this.start();
  }
  /** Offers of and to somebody who leaves disappear, and what was promised is free again. */
  forget(id: string) {
    for (const t of this.openFrom(id)) this.shut(t);
    for (const t of this.openTo(id)) { this.end(t, 'no_answer'); this.arena.notify(t.a, 'trade_closed', { offer_id: t.id, why: 'other_side_left' }); }
    nameless(this.db, id, ['trade_offer', 'trade_done', 'trade_closed'], [], 'SELECT b FROM trades WHERE a=? UNION SELECT a FROM trades WHERE b=?', id, id); this.db.run('DELETE FROM trades WHERE a=? OR b=?', id, id);
  }
}
