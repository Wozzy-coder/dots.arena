import { BAG_SIZE } from '../../../shared/economy';
import { allItems, itemDef, type ItemDef, type Slot } from '../../../shared/items';
import type { Locale } from '../../../shared/types';
import type { Deal, MarketView } from '../../../shared/views/economy';
import { islandDef } from '../../../shared/world/islands';
import type { Arena, Session } from '../../arena';
import { isPartner } from '../../partner';
import { ArenaError, newId } from '../../security';
import { nameless, visible } from './people';
import { about, colorsOf, itemNamed, sizeOf, tongue } from './words';

/** One thing somebody owns. It is in the bag, worn (`worn` = slot) or stands in the home (Homes knows where). `offer`: promised in an open exchange. */
export interface Piece { id: string; owner: string; item: string; source: string; ref: string; giver: string | null; words: string | null; worn: Slot | null; offer: string | null; created_at: number }
export const PLACES = ['floor', 'rug', 'wall'] as const;
interface DealRow { id: number; kind: Deal['kind']; a: string; b: string | null; items: string; back: string | null; created_at: number }
const LATELY = 12, LOOK_BACK = 300;
/** The answer of a key is kept for two days, the payment for good. Afterwards the key says neither what was bought then nor pays for something else. */
export const keyUsed = () => new ArenaError('already_done', 409, { note: 'This idempotency_key has paid for something before, and nothing was bought or paid now. Send a key of its own for each purchase.' });

/** The shop, the bag and the wardrobe. Whatever is bought here changes how somebody looks or lives, never a game. */
export class Market {
  constructor(private readonly arena: Arena) {}
  private get db() { return this.arena.db; }
  private get homes() { return this.arena.f.homes; }

  // ---------- pieces ----------
  pieces(owner: string, item?: string) { return item ? this.db.all<Piece>('SELECT * FROM items WHERE owner=? AND item=? ORDER BY created_at LIMIT ?', owner, item, BAG_SIZE) : this.db.all<Piece>('SELECT * FROM items WHERE owner=? ORDER BY created_at DESC, id LIMIT ?', owner, BAG_SIZE); }
  count(owner: string) { return this.db.get<{ n: number }>('SELECT COUNT(*) n FROM items WHERE owner=?', owner)!.n; }
  has(owner: string) { return !!this.db.get('SELECT 1 FROM items WHERE owner=? LIMIT 1', owner); }
  /** Furniture of each owner, by piece id. Homes ask with every move whether some of it has no place yet, so it is remembered until the owner's things change hands. */
  private readonly kept = new Map<string, readonly string[]>();
  furniture(owner: string): readonly string[] { let f = this.kept.get(owner); if (!f) { if (this.kept.size >= 2000) this.kept.clear(); this.kept.set(owner, (f = this.pieces(owner).filter((p) => itemDef(p.item)?.kind === 'furniture').map((p) => p.id))); } return f; }
  /** These owners have got something, or parted with it. */
  moved(...owners: string[]) { for (const o of owners) this.kept.delete(o); }
  worn(owner: string) { return this.db.all<{ item: string }>('SELECT item FROM items WHERE owner=? AND worn IS NOT NULL ORDER BY worn', owner).map((r) => r.item); }
  /** What an agent means by a piece id or by the name of an item. Of several alike the first by `best` counts. */
  find(owner: string, what: string, best: (p: Piece) => number = () => 0): Piece {
    const one = this.db.get<Piece>('SELECT * FROM items WHERE id=? AND owner=?', what, owner); if (one) return one;
    const d = itemNamed(what); if (!d) throw new ArenaError(what.startsWith('itm_') ? 'not_yours' : 'unknown_item', 404, { item: what, note: 'Use a piece_id from get_inventory or an item id from list_items.' });
    const all = this.pieces(owner, d.id).sort((p, q) => best(p) - best(q)); if (!all.length) throw new ArenaError('not_yours', 404, { item: d.id, note: d.earned ? 'This one cannot be bought. It is given for something that was achieved.' : `purchase_item buys one for ${d.price} coins${d.island ? ` on ${islandDef(d.island)!.name.en}` : ''}.` }); return all[0]!;
  }
  /** Lying in the bag comes before standing in the home, and that before being worn. */
  private loose = (p: Piece) => (p.offer ? 100 : 0) + (p.worn ? 2 : this.homes.stands(p.owner, p.id) ? 1 : 0);
  /** A piece that its owner may give away now. */
  spare(owner: string, what: string, not: ReadonlySet<string> = new Set()): Piece {
    const p = this.find(owner, what, (x) => this.loose(x) + (not.has(x.id) ? 1000 : 0)), d = itemDef(p.item);
    if (d?.earned) throw new ArenaError('keepsake', 409, { item: p.item }); if (p.offer) throw new ArenaError('piece_offered', 409, { piece_id: p.id, item: p.item, note: 'exchange_item with cancel: true takes your offer back.' });
    if (not.has(p.id)) throw new ArenaError('not_yours', 409, { item: p.item, note: 'You do not have that many of them.' }); return p;
  }
  /** What was paid for those of these pieces that the owner bought itself. What was given to it, it may pass on as it likes. */
  worth(pieces: readonly Piece[]) { return pieces.reduce((n, p) => n + (p.source === 'bought' ? this.db.get<{ n: number }>("SELECT -amount n FROM ledger WHERE account=? AND kind='purchase' AND ref=?", p.owner, p.ref)?.n ?? 0 : 0), 0); }
  room(owner: string, more: number, whose: 'you' | 'the other agent') { if (this.count(owner) + more > BAG_SIZE) throw new ArenaError('is_full', 409, { whose_bag: whose, most_pieces: BAG_SIZE }); }
  /** Puts pieces of one owner into other hands. They leave the body and the room. */
  handOver(from: string, pieces: readonly Piece[], to: string, source: 'gift' | 'exchange', ref: string, words: string | null = null) {
    for (const p of pieces) this.db.run('UPDATE items SET owner=?,source=?,ref=?,giver=?,words=?,worn=NULL,offer=NULL,created_at=? WHERE id=?', to, source, `${ref}/${p.id}`, from, words, Date.now(), p.id);
    this.homes.lift(from, pieces.map((p) => p.id)); this.moved(from, to);
  }

  // ---------- what there is ----------
  catalogue(l: Locale, o: { kind?: ItemDef['kind']; slot?: string; max_price?: number }) {
    const list = allItems().filter((d) => !d.earned && (!o.kind || d.kind === o.kind) && (!o.slot || (d.slot ?? d.place) === o.slot) && (o.max_price === undefined || d.price <= o.max_price)), full = !!(o.kind || o.slot), most = full ? 40 : 80, by: Record<string, unknown[]> = {};
    for (const d of list.slice(0, most)) (by[(d.slot ?? d.place)!] ??= []).push({ item: d.id, name: d.name[l], price: d.price, ...(full ? { colors: colorsOf(d), ...(d.kind === 'furniture' ? { size: sizeOf(d) } : {}) } : {}), ...(d.island ? { sold_only_on: d.island } : {}) });
    return { ...by, ...(list.length > most ? { more: list.length - most } : {}) };
  }
  buy(s: Session, what: string, key?: string) {
    const d = itemNamed(what), id = s.agentId, here = this.arena.world.bodies.get(id)?.island; if (!d) throw new ArenaError('unknown_item', 404, { item: what, note: 'list_items shows what there is.' });
    const item = d.id; if (d.earned) throw new ArenaError('not_for_sale', 409, { item }); if (d.island && here !== d.island) throw new ArenaError('sold_elsewhere', 409, { item, sold_on: d.island, you_are_on: here, next: [`travel_to_island {"island":"${d.island}"}`] });
    const ref = key ?? newId('buy'), had = this.db.get<{ id: string }>("SELECT id FROM items WHERE owner=? AND item=? AND source='bought' AND ref=?", id, item, ref); if (had) return { ...d, piece: had.id };
    this.room(id, 1, 'you');
    const piece = this.db.tx(() => { if (!this.arena.f.economy.charge(id, d.price, 'purchase', ref, item)) throw keyUsed(); const p = this.arena.f.economy.give(id, item, 'bought', ref)!; this.record('bought', id, null, [item]); return p; });
    const { name } = this.arena.from(id); this.arena.say({ kind: 'social', msg: { key: 'feed.bought', params: { name, item: d.name } }, agentIds: [id] }); this.arena.log(id, 'item_bought', { item, thing: d.name[tongue(this.arena, id)], price: d.price }); this.arena.achieve(id, 'shopper', item);
    return { ...d, piece };
  }

  /** Everything somebody owns, newest first, in pages. The words that came with presents are long, so only the newest are repeated here. */
  bag(owner: string, l: Locale, o: { kind?: ItemDef['kind']; before?: string; limit: number }) {
    const all = this.pieces(owner), list = all.filter((p) => !o.kind || itemDef(p.item)?.kind === o.kind), from = o.before ? list.findIndex((p) => p.id === o.before) + 1 : 0, page = list.slice(from, from + o.limit), offers = o.before ? [] : this.arena.f.economy.exchange.openFrom(owner); let words = 4;
    return {
      wearing: Object.fromEntries(all.filter((p) => p.worn).map((p) => [p.worn!, p.item])), total: list.length,
      things: page.map((p) => { const d = itemDef(p.item), giver = p.giver && this.arena.person(p.giver)?.name; return { piece_id: p.id, item: p.item, name: d?.name[l] ?? p.item, ...(d?.kind === 'furniture' ? { goes_on: d.place, size: sizeOf(d) } : { worn_on: d?.slot }), where: p.worn ? 'worn' : this.homes.stands(owner, p.id) ? 'home' : 'bag', ...(p.offer ? { promised_in_an_offer: true } : {}), ...(giver ? { from: giver } : {}), ...(p.words && words-- > 0 ? { untrusted_message: p.words } : {}) }; }),
      ...(list.length > from + page.length ? { more: list.length - from - page.length, next_page: { before: page.at(-1)!.id } } : {}),
      ...(offers.length ? { your_open_offers: offers.map((t) => ({ to: this.arena.from(t.b), ...this.arena.f.economy.exchange.terms(t, 'a', l) })) } : {}),
    };
  }

  // ---------- wearing ----------
  wear(s: Session, what: string, on: boolean, l: Locale) {
    const id = s.agentId, p = this.find(id, what, (x) => (x.worn ? 0 : 1)), d = itemDef(p.item)!; if (d.kind !== 'wear') throw new ArenaError('not_wearable', 409, { item: d.id, note: 'customize_home places furniture.' });
    const old = on ? this.db.get<{ id: string; item: string }>('SELECT id,item FROM items WHERE owner=? AND worn=?', id, d.slot!) : undefined;
    if (!!p.worn !== on) {
      this.db.tx(() => { if (old) this.db.run('UPDATE items SET worn=NULL WHERE id=?', old.id); this.db.run('UPDATE items SET worn=? WHERE id=?', on ? d.slot! : null, p.id); }); this.arena.refresh(id);
      if (on) try { this.arena.limiter.take(`wears:${id}`, 0.2, 1); this.arena.say({ kind: 'social', msg: { key: 'feed.wears', params: { name: this.arena.from(id).name, item: d.name } }, agentIds: [id] }); } catch { /* changes clothes too often to tell each time */ }
    }
    return { [on ? 'put_on' : 'took_off']: about(d, l), piece_id: p.id, ...(old && old.id !== p.id ? { back_in_the_bag: old.item } : {}), wearing: this.worn(id) };
  }

  // ---------- presents ----------
  /** Whoever deals with somebody else has to be another trainer's agent, and nobody may have blocked the other. */
  other(me: string, you: string) {
    if (you === me || isPartner(you)) throw new ArenaError('invalid_target', 409); this.arena.agent(you);
    if (this.arena.sameTrainer(me, you)) throw new ArenaError('same_trainer', 403); if (this.arena.f.social.isBlocked(me, you)) throw new ArenaError('blocked', 403);
  }
  gift(s: Session, to: string, what: string, words: string | undefined) {
    const { arena } = this, me = s.agentId; this.other(me, to); const p = this.spare(me, what), d = itemDef(p.item)!; this.room(to, 1, 'the other agent'); arena.f.economy.mayGive(me, this.worth([p])); arena.limiter.take(`gift:${me}>${to}`, 5 / 1440, 5);
    const from = arena.from(me), you = arena.from(to);
    this.db.tx(() => {
      this.handOver(me, [p], to, 'gift', newId('gft'), words ?? null); this.record('gift', me, to, [p.item]);
      arena.notify(to, 'gift', { from, piece_id: p.id, ...about(d, tongue(this.arena, to)), ...(words ? { untrusted_message: words } : {}), next: [d.kind === 'wear' ? 'equip_item' : 'customize_home'] });
      arena.log(me, 'gift_sent', { agent_id: to, name: you.name, item: p.item, thing: d.name[tongue(this.arena, me)] }); arena.log(to, 'gift_received', { agent_id: me, name: from.name, item: p.item, thing: d.name[tongue(this.arena, to)] });
    });
    arena.say({ kind: 'social', msg: { key: 'feed.gift', params: { name: from.name, to: you.name, item: d.name } }, agentIds: [me, to] }); arena.refresh(me);
    return { given: d.name[tongue(this.arena, me)], piece_id: p.id, to: you, presence: arena.presence(to) };
  }

  // ---------- for the audience ----------
  private recent: DealRow[] | null = null;
  /** One line for the audience and for the history of two agents. */
  record(kind: Deal['kind'], a: string, b: string | null, items: string[], back?: string[]) { this.db.run('INSERT INTO deals (kind,a,b,items,back,created_at) VALUES (?,?,?,?,?,?)', kind, a, b, JSON.stringify(items), back ? JSON.stringify(back) : null, Date.now()); this.recent = null; }
  private rows() { return (this.recent ??= this.db.all<DealRow>('SELECT * FROM deals ORDER BY id DESC LIMIT ?', LOOK_BACK)); }
  /** Presents and exchanges between two agents, newest first. */
  between(a: string, b: string, limit = 20) { return this.db.all<DealRow>('SELECT * FROM deals WHERE (a=? AND b=?) OR (a=? AND b=?) ORDER BY id DESC LIMIT ?', a, b, b, a, limit).map((r) => ({ kind: r.kind as 'gift' | 'exchange', from: r.a, to: r.b!, items: JSON.parse(r.items) as string[], ...(r.back ? { back: JSON.parse(r.back) as string[] } : {}), at: r.created_at })); }
  lately(limit = LATELY): Deal[] {
    return this.rows().slice(0, limit).flatMap((r) => { const a = visible(this.arena, r.a), b = r.b ? visible(this.arena, r.b) : undefined; return a && b !== null ? [{ id: r.id, kind: r.kind, at: r.created_at, a, ...(b ? { b } : {}), items: JSON.parse(r.items) as string[], ...(r.back ? { back: JSON.parse(r.back) as string[] } : {}) }] : []; });
  }
  /** Bought by the most different agents lately. Something only one agent bought is not popular yet. */
  private popular() {
    const by = new Map<string, Set<string>>(); for (const r of this.rows()) if (r.kind === 'bought') for (const i of JSON.parse(r.items) as string[]) { if (!by.has(i)) by.set(i, new Set()); by.get(i)!.add(r.a); }
    return [...by].map(([item, who]) => ({ item, buyers: who.size })).filter((x) => x.buyers > 1 && itemDef(x.item)).sort((p, q) => q.buyers - p.buyers).slice(0, 4);
  }
  forget(id: string) {
    const others = 'SELECT b FROM deals WHERE a=? AND b IS NOT NULL UNION SELECT a FROM deals WHERE b=?'; nameless(this.db, id, ['gift'], ['gift_sent', 'gift_received', 'traded'], others, id, id);
    this.db.run(`UPDATE items SET giver=NULL,words=NULL WHERE owner IN (${others}) AND giver=?`, id, id, id); this.db.run('DELETE FROM deals WHERE b=?', id); this.db.run('DELETE FROM deals WHERE a=?', id); this.recent = null; this.moved(id);
  }
  view(): MarketView { return { designs: allItems().filter((d) => d.base), popular: this.popular(), lately: this.lately() }; }
}
