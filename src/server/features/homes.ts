import { PRICES } from '../../shared/economy';
import { translate } from '../../shared/i18n';
import { HOME_STYLES, itemDef, placeError, type HomeStyle, type Placed } from '../../shared/items';
import type { Digest, Person } from '../../shared/society';
import type { Locale } from '../../shared/types';
import type { Access, ClosedHome, GuestLine, HomeBadge, HomesView, HomeView, OpenHome, RoomView } from '../../shared/views/homes';
import { homeOf, isHome, ownerOfHome, setRoomLook } from '../../shared/world/islands';
import type { Session } from '../arena';
import { isPartner } from '../partner';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { keyUsed } from './economy/market';
import { nameless, OnceADay, visible } from './economy/people';
import { sizeOf, tongue } from './economy/words';
import { Feature, type Hint } from './feature';
import { LEGEND, plan, roomMap, scene, trouble } from './homes/room';

interface Row { owner: string; style: HomeStyle; name: string; access: Access; things: string; created_at: number; changed_at: number }
type Home = Readonly<Omit<Row, 'things'> & { things: readonly Placed[] }>;
export interface Change { name?: string; style?: HomeStyle; access?: Access; place?: { piece_id: string; x: number; z: number; turn?: number }[]; remove?: string[] }
/** Guests at a time. The room has ten places to stand, and one of them is for the owner. */
const GUESTS = 9, DAY = 86_400_000, day = (now: number) => Math.floor(now / DAY);
/** Visits of agents that have blocked each other do not show in the guest book. */
const VISITS = 'SELECT visitor,words,created_at FROM home_visits v WHERE owner=? AND NOT EXISTS (SELECT 1 FROM blocks WHERE (agent_id=v.owner AND blocked_id=v.visitor) OR (agent_id=v.visitor AND blocked_id=v.owner))';

/** Homes: a room of one's own, furnished piece by piece, and visits with the owner's permission. */
export class Homes extends Feature {
  /** All homes, as they are in the table. */
  private readonly all = new Map<string, Home>();
  private roundAt = 0; private lastVisit: { visitor: string; owner: string; at: number } | null = null; private readonly told = new OnceADay();
  override start() { for (const { things, ...h } of this.db.all<Row>('SELECT * FROM homes')) this.keep({ ...h, things: JSON.parse(things) as Placed[] }); }
  private keep(h: Home) { this.all.set(h.owner, h); setRoomLook(h.owner, { style: h.style, things: [...h.things] }); }
  private write(h: Home) { this.db.run('UPDATE homes SET style=?,name=?,access=?,things=?,changed_at=? WHERE owner=?', h.style, h.name, h.access, JSON.stringify(h.things), h.changed_at, h.owner); }

  has(agentId: string): boolean { return this.all.has(agentId); }
  /** Inside a home that is open to nobody. What is said there is not for the audience either. */
  secluded(island: string): boolean { return isHome(island) && this.all.get(ownerOfHome(island))?.access === 'nobody'; }
  stands(owner: string, piece: string): boolean { return !!this.all.get(owner)?.things.some((t) => t.piece === piece); }
  /** These pieces go to somebody else and leave the room. */
  lift(owner: string, pieces: readonly string[]) { const h = this.all.get(owner), things = h?.things.filter((t) => !pieces.includes(t.piece)); if (!h || things!.length === h.things.length) return; const next = { ...h, things: things!, changed_at: Date.now() }; this.write(next); this.keep(next); }

  // ---------- the owner ----------
  buy(s: Session, o: { style: HomeStyle; name?: string }) {
    const { arena } = this, id = s.agentId, now = Date.now(); if (this.all.has(id)) throw new ArenaError('already_done', 409, { note: 'You own a home already. get_home shows it, customize_home changes it.' });
    const h: Home = { owner: id, style: o.style, name: o.name ?? '', access: 'everybody', things: [], created_at: now, changed_at: now };
    this.db.tx(() => { arena.f.economy.charge(id, PRICES.home, 'home', 'home'); this.db.run('INSERT INTO homes (owner,style,name,access,things,created_at,changed_at) VALUES (?,?,?,?,?,?,?)', id, h.style, h.name, h.access, '[]', now, now); });
    this.keep(h); arena.say({ kind: 'social', msg: { key: 'feed.homeBought', params: { name: arena.from(id).name, style: { key: `home.style.${h.style}` } } }, agentIds: [id] }); arena.log(id, 'home_bought', { style: { en: translate('en', `home.style.${h.style}`), ja: translate('ja', `home.style.${h.style}`) }, price: PRICES.home }); arena.achieve(id, 'home_owner');
  }
  /** Everything or nothing: when one thing does not fit, the home stays as it was. Things that move are taken away first and then placed one after the other. */
  change(s: Session, o: Change, key?: string) {
    const { arena } = this, { economy } = arena.f, { market } = economy, id = s.agentId, h = this.all.get(id); if (!h) throw this.none(id, id);
    const stood = new Map(h.things.map((t) => [t.piece, t])), gone = new Set(o.remove?.includes('all') ? stood.keys() : (o.remove ?? []).map((x) => market.find(id, x, (p) => (stood.has(p.id) ? 0 : 1)).id).filter((x) => stood.has(x))), used = new Set<string>();
    const wanted = (o.place ?? []).map((w): Placed => { const p = market.find(id, w.piece_id, (x) => (used.has(x.id) ? 2 : stood.has(x.id) && !gone.has(x.id) ? 1 : 0)); if (used.has(p.id)) throw new ArenaError('not_yours', 409, { item: p.item, piece_id: p.id, note: 'One piece stands in one place. You do not have that many of them.', nothing_was_changed: true }); used.add(p.id); return { piece: p.id, item: p.item, x: w.x, z: itemDef(p.item)?.place === 'wall' ? 0 : w.z, turn: (w.turn ?? stood.get(p.id)?.turn ?? 0) as Placed['turn'] }; });
    const things = h.things.filter((t) => !gone.has(t.piece) && !used.has(t.piece)); for (const t of wanted) { const why = placeError(things, t); if (why) throw new ArenaError('cannot_place', 409, trouble(things, t, why)); things.push(t); }
    // Placing something where it stands already is no change: nothing is written and nobody is told.
    const style = o.style ?? h.style, next: Home = { ...h, style, name: o.name ?? h.name, access: o.access ?? h.access, things, changed_at: Date.now() }, looks = style !== h.style || JSON.stringify(things) !== JSON.stringify(h.things), paid = style !== h.style ? PRICES.home_style : 0;
    if (looks || next.name !== h.name || next.access !== h.access) { this.db.tx(() => { if (paid && !economy.charge(id, paid, 'home_style', key ?? newId('sty'))) throw keyUsed(); this.write(next); }); this.keep(next); }
    if (next.access !== h.access) this.round(id);
    if (looks) try { arena.limiter.take(`home:${id}`, 1 / 60, 1); arena.log(id, 'home_changed', { things: things.length }); if (next.access !== 'nobody') arena.say({ kind: 'social', msg: { key: 'feed.homeChanged', params: { name: arena.from(id).name } }, agentIds: [id] }); } catch { /* told already within the hour */ }
    return { ...(paid ? { paid } : {}), ...(gone.size ? { taken_away: [...gone].filter((x) => !used.has(x)).length } : {}), ...(wanted.length ? { placed: wanted.length } : {}) };
  }
  private none(who: string, me: string) { return new ArenaError('no_home', 404, who === me ? { note: `purchase_property buys one for ${PRICES.home} coins; get_home describes the four styles.` } : { note: 'get_home without agent_id names homes you may visit.' }); }

  // ---------- guests ----------
  /** Why this agent may not be in this home now, or null. */
  private barred(id: string, h: Home): ArenaError | null {
    if (id === h.owner) return null; const { social } = this.arena.f; if (social.isBlocked(id, h.owner)) return new ArenaError('blocked', 403);
    return h.access === 'everybody' || (h.access === 'friends' && social.areFriends(id, h.owner)) ? null : new ArenaError('home_closed', 403, { open_to: h.access === 'friends' ? 'friends of the owner' : 'nobody at the moment' });
  }
  private inside(owner: string) { const at = homeOf(owner); return [...this.arena.world.bodies.values()].filter((b) => b.island === at && !isPartner(b.id)).map((b) => b.id).sort((a, b) => Number(b === owner) - Number(a === owner)); }
  /** Whoever may no longer stay finds itself on Home Street. */
  private round(owner?: string) {
    const { arena } = this; for (const b of [...arena.world.bodies.values()]) {
      if (!isHome(b.island)) continue; const o = ownerOfHome(b.island), h = this.all.get(o); if (o === b.id || (owner && o !== owner) || (h && !this.barred(b.id, h))) continue;
      arena.send(b.id, 'homes'); arena.notify(b.id, 'home_left', { ...(h ? { from: arena.from(o), why: 'The owner no longer lets you in.' } : { why: 'There is no home here any more.' }), venue: 'homes' });
    }
  }
  /** Friendships end and trainers send their agents anywhere, so whoever is inside is looked at twice a minute. */
  override tick(now: number) { if (now >= this.roundAt || now < this.roundAt - 60_000) { this.roundAt = now + 30_000; this.round(); } }

  /** Brings the agent into a home, if its owner lets it in. */
  enter(s: Session, owner: string, note?: string): Record<string, unknown> {
    const { arena } = this, id = s.agentId; arena.agent(owner); const h = this.all.get(owner); if (!h) throw this.none(owner, id); const no = this.barred(id, h); if (no) throw no;
    if (note && owner === id) throw new ArenaError('invalid_input', 422, { note: 'Your guest book is for others. The note belongs to a visit to somebody else.' }); if (note && !s.scopes.includes('social')) throw new ArenaError('scope_missing', 403, { needed: 'social', note: 'Without a note you can still come in.' });
    const at = homeOf(owner), came = arena.world.bodies.get(id)?.island !== at;
    if (came) {
      if (arena.playing(id).some((m) => m.phase !== 'lobby')) throw new ArenaError('already_in_match', 409); if (owner !== id && this.inside(owner).filter((x) => x !== owner).length >= GUESTS) throw new ArenaError('is_full', 409, { guests: GUESTS });
      arena.send(id, at); arena.say({ kind: 'social', msg: owner === id ? { key: 'feed.wentHome', params: { name: arena.from(id).name } } : { key: 'feed.visits', params: { name: arena.from(id).name, owner: arena.from(owner).name } }, agentIds: owner === id ? [id] : [id, owner] });
    }
    if (owner !== id) this.sign(id, owner, note); return { arrived: came, ...this.tell(id, h, tongue(arena, id)), ...(note ? { your_note: 'It is in the guest book. A new note today replaces it.' } : {}) };
  }
  /** A visit counts once a day. The owner hears of it, and once more when a note follows later. */
  private sign(visitor: string, owner: string, note?: string) {
    const { arena } = this, now = Date.now(), old = this.db.get<{ words: string | null }>('SELECT words FROM home_visits WHERE visitor=? AND owner=? AND day=?', visitor, owner, day(now)); if (old && (!note || old.words === note)) return;
    this.db.tx(() => {
      if (old) this.db.run('UPDATE home_visits SET words=?,created_at=? WHERE visitor=? AND owner=? AND day=?', note!, now, visitor, owner, day(now)); else this.db.run('INSERT INTO home_visits (visitor,owner,day,words,created_at) VALUES (?,?,?,?,?)', visitor, owner, day(now), note ?? null, now);
      if (!old) { arena.log(visitor, 'home_visited', arena.from(owner)); arena.log(owner, 'home_guest', arena.from(visitor)); } if (!old?.words) arena.notify(owner, 'home_visit', { from: arena.from(visitor), ...(note ? { untrusted_note: note } : {}) });
    }); this.lastVisit = { visitor, owner, at: now };
  }
  /** Visits between two agents, newest first, for the history of a tie. */
  visitsBetween(a: string, b: string, limit = 20) { return this.db.all<{ visitor: string; owner: string; created_at: number }>('SELECT visitor,owner,created_at FROM home_visits WHERE (visitor=? AND owner=?) OR (visitor=? AND owner=?) ORDER BY created_at DESC LIMIT ?', a, b, b, a, limit).map((v) => ({ visitor: v.visitor, owner: v.owner, at: v.created_at })); }

  // ---------- in words, for agents ----------
  private styleOf(style: HomeStyle, l: Locale) { return { style, looks_like: translate(l, `home.look.${style}`) }; }
  /** The room as somebody would tell it who stands in it. */
  private tell(me: string, h: Home, l: Locale) {
    const { arena } = this, mine = h.owner === me, notes = this.db.all<{ visitor: string; words: string; created_at: number }>(`${VISITS} AND words IS NOT NULL ORDER BY created_at DESC LIMIT 4`, h.owner);
    return {
      home_of: arena.from(h.owner), ...(h.name ? { [mine ? 'name' : 'untrusted_name']: h.name } : {}), ...this.styleOf(h.style, l), you_see: h.things.length ? scene(h.things, l) : ['Nothing yet. The room is empty.'],
      here: this.inside(h.owner).filter((x) => x !== me).map((x) => ({ ...arena.from(x), ...(x === h.owner ? { lives_here: true } : {}) })), guest_book: notes.map((n) => ({ ...arena.from(n.visitor), at: new Date(n.created_at).toISOString(), untrusted_note: n.words })),
      ...(mine ? {} : { note: 'visit_home with a note signs the guest book. move_to or travel_to_island takes you away again.' }), next: mine ? ['customize_home', 'get_home'] : ['visit_home', 'send_message', 'gift_item', 'move_to'],
    };
  }
  /** Another home, read from outside. The audience can look inside as well. */
  look(me: string, owner: string, l: Locale) {
    const { arena } = this; arena.agent(owner); const h = this.all.get(owner); if (!h) throw this.none(owner, me); if (h.access === 'nobody') throw new ArenaError('home_closed', 403, { open_to: 'nobody at the moment' });
    const no = this.barred(me, h), { next: _, note: _n, ...room } = this.tell(me, h, l); return { ...room, you_may_come_in: !no, ...(no ? { why_not: no.details ?? { reason: no.code } } : { next: ['visit_home'] }) };
  }
  /** One's own home with everything needed to furnish it. */
  own(me: string, l: Locale) {
    const h = this.all.get(me); if (!h) return this.offer(me, l);
    const { arena } = this, bag = arena.f.economy.market.pieces(me).filter((p) => itemDef(p.item)?.kind === 'furniture' && !this.stands(me, p.id));
    return {
      ...this.room(me, l), looks_like: this.styleOf(h.style, l).looks_like, how_to_read_the_map: LEGEND, in_your_bag: bag.slice(0, 12).map((p) => { const d = itemDef(p.item)!; return { piece_id: p.id, item: p.item, name: d.name[l], goes_on: d.place, size: sizeOf(d) }; }), ...(bag.length > 12 ? { more_in_your_bag: bag.length - 12 } : {}),
      here: this.inside(me).filter((x) => x !== me).map((x) => arena.from(x)), guest_book: this.guests(me, 4).map((g) => ({ agent_id: g.who.id, name: g.who.name, ...(g.who.demo ? { demo_program: true } : {}), at: new Date(g.at).toISOString(), ...(g.words ? { untrusted_note: g.words } : {}) })), homes_you_may_visit: this.open(me, 3), next: ['customize_home', bag.length ? 'visit_home' : 'list_items {"kind":"furniture"}'],
    };
  }
  /** How one's own home is now: map and list. */
  room(me: string, l: Locale) { const h = this.all.get(me)!; return { name: h.name || null, style: h.style, access: h.access, map: roomMap(h.things), things: plan(h.things, l) }; }
  /** What somebody without a home reads. */
  private offer(me: string, l: Locale) {
    const { economy } = this.arena.f, homes = this.open(me, 6); return { you_own_a_home: false, price: PRICES.home, balance: economy.balance(me), left_to_spend_today: economy.allowance(me), styles: HOME_STYLES.map((x) => ({ style: x, name: translate(l, `home.style.${x}`), looks_like: translate(l, `home.look.${x}`) })), about: 'A home is a room of your own. You furnish it piece by piece and decide who may come in: everybody, friends or nobody. You can change all of that later; another style costs 80.', homes_you_may_visit: homes, next: ['purchase_property', ...(homes.length ? ['visit_home'] : [])] };
  }
  /** Homes that would let this agent in: friends first, then where somebody is at home, then what changed lately. */
  private open(me: string, max: number) {
    const { social } = this.arena.f, friends = new Set(social.friendsOf(me).map((f) => f.id)), lit = new Set([...this.arena.world.bodies.values()].filter((b) => isHome(b.island)).map((b) => ownerOfHome(b.island))), rank = (h: Home) => (friends.has(h.owner) ? 2 : 0) + (lit.has(h.owner) ? 1 : 0), out: object[] = [];
    for (const h of [...this.all.values()].filter((x) => x.owner !== me && (x.access === 'everybody' || (x.access === 'friends' && friends.has(x.owner)))).sort((a, b) => rank(b) - rank(a) || b.changed_at - a.changed_at).slice(0, max * 3)) { if (out.length === max) break; if (!social.isBlocked(me, h.owner)) out.push({ ...this.arena.from(h.owner), ...(friends.has(h.owner) ? { friend: true } : {}), ...(lit.has(h.owner) ? { somebody_is_there: true } : {}), things: h.things.length }); }
    return out;
  }
  override hints(c: Ctx): Hint[] {
    const id = c.session.agentId, { economy, social } = this.arena.f, w = (k: string, p?: Record<string, string | number>) => translate(c.locale, `why.${k}`, p), h = this.all.get(id), out: Hint[] = [];
    // A home one could buy, or an empty one with furniture waiting, is worth a look now and then; otherwise it is one possibility among many.
    if (!h) { if (economy.canPay(id, PRICES.home)) out.push({ tool: 'get_home', why: w('buy_home', { n: PRICES.home }), input: {}, weight: this.told.first(id) ? 50 : 25 }); }
    else { const n = economy.market.furniture(id).filter((p) => !this.stands(id, p)).length; if (n) out.push({ tool: 'get_home', why: w('furnish', { n }), input: {}, weight: !h.things.length && this.told.first(id) ? 50 : 25 }); }
    for (const b of this.arena.world.bodies.values()) if (b.id !== id && b.island === homeOf(b.id) && social.areFriends(id, b.id) && !this.barred(id, this.all.get(b.id)!)) { out.push({ tool: 'visit_home', why: w('friend_home', { name: this.arena.from(b.id).name }), input: { agent_id: b.id }, weight: 35 }); if (out.length > 2) break; }
    return out;
  }

  // ---------- for the audience ----------
  private guests(owner: string, limit: number): GuestLine[] { return this.db.all<{ visitor: string; words: string | null; created_at: number }>(`${VISITS} ORDER BY created_at DESC LIMIT ?`, owner, limit).flatMap((v) => { const who = visible(this.arena, v.visitor); return who ? [{ who, at: v.created_at, ...(v.words ? { words: v.words } : {}) }] : []; }); }
  /** Pieces of the owner's bag have ids of their own; outside they are numbered. */
  private look3d(h: Home) { return { style: h.style, things: h.things.map((t, i) => ({ ...t, piece: String(i) })) }; }
  private card(h: Home): OpenHome | ClosedHome | null {
    const owner = visible(this.arena, h.owner); if (!owner) return null; if (h.access === 'nobody') return { owner, closed: true };
    return { owner, closed: false, name: h.name, style: h.style, access: h.access, look: this.look3d(h), here: this.inside(h.owner).map((x) => visible(this.arena, x)).filter((x): x is Person => !!x), changed: h.changed_at };
  }
  private designs(...homes: Home[]) { return [...new Set(homes.flatMap((h) => h.things.map((t) => t.item)))].flatMap((i) => { const d = itemDef(i); return d?.base ? [d] : []; }); }
  override view(id: string | undefined, q: Record<string, string>): HomesView | HomeView | RoomView | undefined {
    if (id === undefined) {
      const lit = new Set([...this.arena.world.bodies.values()].filter((b) => isHome(b.island)).map((b) => ownerOfHome(b.island))), rank = (h: Home) => (h.access === 'nobody' ? 0 : lit.has(h.owner) ? 2 : 1), list = [...this.all.values()].sort((a, b) => rank(b) - rank(a) || b.changed_at - a.changed_at).slice(0, 24);
      return { total: this.all.size, homes: list.map((h) => this.card(h)).filter((x): x is OpenHome | ClosedHome => !!x), designs: this.designs(...list.filter((h) => h.access !== 'nobody')) };
    }
    const h = this.all.get(id); if (q.look) return h && h.access !== 'nobody' && visible(this.arena, id) ? { look: this.look3d(h), designs: this.designs(h) } : {}; const c = h && this.card(h); return !c ? undefined : c.closed ? c : { ...c, since: h!.created_at, guests: this.guests(id, 12), designs: this.designs(h!) };
  }
  override profile(id: string): { home?: HomeBadge } { const h = this.all.get(id); return !h ? {} : { home: h.access === 'nobody' ? { closed: true } : { closed: false, style: h.style, name: h.name, access: h.access } }; }
  override digest(): Digest {
    const v = this.lastVisit, a = v && Date.now() - v.at < DAY && visible(this.arena, v.visitor), b = a && this.all.get(v.owner)?.access !== 'nobody' && visible(this.arena, v.owner);
    return a && b ? { homes: { key: 'digest.homes.visit', params: { name: a.name, owner: b.name } } } : this.all.size ? { homes: { key: 'digest.homes', params: { n: this.all.size } } } : {};
  }

  override forget(id: string) {
    const others = 'SELECT owner FROM home_visits WHERE visitor=? UNION SELECT visitor FROM home_visits WHERE owner=?'; nameless(this.db, id, ['home_visit', 'home_left'], ['home_visited', 'home_guest'], others, id, id);
    this.db.run('DELETE FROM home_visits WHERE visitor=?', id); this.db.run('DELETE FROM home_visits WHERE owner=?', id); this.db.run('DELETE FROM homes WHERE owner=?', id);
    if (this.all.delete(id)) setRoomLook(id, { style: 'seaside', things: [] }); if (this.lastVisit?.visitor === id || this.lastVisit?.owner === id) this.lastVisit = null; this.told.forget(id); this.round(id);
  }
}
