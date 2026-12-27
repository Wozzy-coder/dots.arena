import { splitPurse } from '../../../shared/bracket';
import { EVENT_COINS } from '../../../shared/economy';
import type { Match } from '../../../shared/games/match';
import type { MsgParam } from '../../../shared/view';
import type { EventWhy } from '../../../shared/views/events';
import { venueOf } from '../../../shared/world/islands';
import type { Vec, Venue } from '../../../shared/world/terrain';
import type { Arena } from '../../arena';
import { leastOf, seatsOf } from '../tournaments/rules';
import { bracketOf, COUNTS, GAP_MS, GATHER_MS, HELD, SETTLE_MS, tables, THERE_MS } from './rules';
import { came, going, type Ev, type One, type Store } from './store';

const DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString();
/** What every notice about an event says. */
export const brief = (e: Ev) => ({ event_id: e.id, untrusted_title: e.title, kind: e.kind, ...(e.game ? { mode: e.game } : {}), venue: e.venue, island: venueOf(e.venue)!.island, starts_at: iso(e.startsAt), ends_at: iso(e.endsAt) });
export const atPlace = (b: (Vec & { island: string }) | undefined, v: Venue) => !!b && b.island === v.island && (Math.hypot(b.x - v.center.x, b.z - v.center.z) <= v.radius || Math.hypot(b.x - v.entry.x, b.z - v.entry.z) <= 6);
/** When the prize of an event that is over goes back: a day after one that took place, otherwise at once. */
export const settleAt = (e: Ev) => (e.status === 'held' ? e.endsAt + SETTLE_MS : 0);
const acted = (m: Match, id: string) => m.inputs.some((i) => i.k === 'act' && i.a === id);
const WHY: Record<EventWhy, string> = { few: 'Too few came.', host: 'The host has called it off.', gone: 'The host has left the arena.', asleep: 'The arena itself was closed at that time, so nobody could come.' };
/** What is known of somebody at the door: how long at the place, when last heard of at the first look, and whether heard of since. */
interface Seen { ms: number; first: number; alive: boolean }

/** Leads an event from the reminder to the last coin. It changes the event it is given and stores what concerns single agents; whoever calls it stores the event itself. */
export class Usher {
  constructor(private readonly arena: Arena, private readonly store: Store) {}
  /** Who has been seen at the place of a running event. Kept in memory only: after a restart everybody is counted anew. */
  private readonly door = new Map<string, { at: number; seen: Map<string, Seen> }>();
  private trainer(id: string) { return this.arena.agent(id).row.trainer_id; }
  private seen(e: Ev, id: string, now: number): Seen { let d = this.door.get(e.id); if (!d) this.door.set(e.id, (d = { at: now, seen: new Map() })); let s = d.seen.get(id); if (!s) d.seen.set(id, (s = { ms: 0, first: this.arena.agent(id).row.last_seen_at ?? 0, alive: false })); return s; }
  /** A line for the audience. An event for invited guests is not announced. */
  publish(e: Ev, key: string, params: Record<string, MsgParam> = {}, agentIds = e.host ? [e.host] : []) { if (e.who !== 'invited') this.arena.say({ kind: 'social', island: venueOf(e.venue)!.island, msg: { key, params: { title: e.title, venue: { key: `venue.${e.venue}` }, ...params } }, agentIds }); }

  remind(e: Ev) {
    e.state.told = true;
    for (const p of going(e)) this.arena.notify(p.id, 'event_soon', { ...brief(e), you_are: p.role, note: 'Whoever is here and free at the start is brought to the place. You can also go there yourself with move_to.', next: 'get_event' }, false, e.endsAt);
  }
  begin(e: Ev, now: number) {
    const { arena } = this, all = going(e), games = e.kind !== 'gathering'; e.status = 'running'; e.state.told = true; if (games) e.state.round = now + GATHER_MS;
    for (const p of all) {
      // Nobody is taken out of a lobby in which it waits for a match.
      this.seen(e, p.id, now); const brought = arena.isFree(p.id) && !arena.playing(p.id).length && arena.send(p.id, e.venue);
      arena.notify(p.id, 'event_started', { ...brief(e), you_are: p.role, conversation_id: `event:${e.id}`, ...(brought ? { you_were_brought_there: true } : { to_come: { tool: 'move_to', input: { destination: { venue: e.venue } } } }),
        note: `Being there counts after a minute at the place.${games ? ` At ${iso(now + GATHER_MS)} those who are there and free are seated to play.` : ''}${p.role === 'host' ? ' You may open it with a few words in its conversation.' : ''}`, next: 'get_event' }, false, e.endsAt);
    }
    arena.f.chat.note('event', e.id, { key: 'events.note.begun' }); this.publish(e, 'feed.eventStart', { n: all.length });
  }
  /** Somebody who joins while it runs has just been heard of. */
  heard(e: Ev, id: string, now: number) { this.seen(e, id, now).alive = true; }

  /** Looks who is there, and seats those who play. Writes only when somebody new has come or a match was arranged. */
  watch(e: Ev, now: number) {
    const { arena } = this, v = venueOf(e.venue)!, d = this.door.get(e.id), step = d ? Math.min(now - d.at, GAP_MS) : 0; if (d) d.at = now;
    for (const p of going(e)) {
      const s = this.seen(e, p.id, now); if (!s.alive && (arena.agent(p.id).row.last_seen_at ?? 0) !== s.first) s.alive = true;
      if (p.cameAt === null && atPlace(arena.world.bodies.get(p.id), v) && (s.ms += step) >= THERE_MS && s.alive) this.arrived(e, p, now);
    }
    if (e.state.round !== undefined && now >= e.state.round) arena.db.tx(() => { this.arrange(e, v, now); this.store.save(e); });
  }
  private arrived(e: Ev, p: One, now: number) { p.cameAt = now; this.store.put(e, p); }
  /** Whoever made a move in a match of the event was there, wherever the match was played. */
  played(e: Ev, m: Match, now: number) { for (const p of going(e)) if (p.cameAt === null && acted(m, p.id)) this.arrived(e, p, now); }
  private belongs(e: Ev, m: Match) { return (m.ref?.kind === 'event' && m.ref.id === e.id) || (m.ref?.kind === 'tournament' && m.ref.id === e.state.tournament); }

  /** Seats everybody who is at the place, free and heard of since the start. Later rounds are for those who came later; whoever is still there fills their table. */
  private arrange(e: Ev, v: Venue, now: number) {
    const { arena } = this, game = e.game!, seats = seatsOf(arena.cfg.matches[game], false), next = now + GATHER_MS; if (next < e.endsAt - GATHER_MS) e.state.round = next; else delete e.state.round;
    const there = going(e).filter((p) => arena.isFree(p.id) && this.seen(e, p.id, now).alive && atPlace(arena.world.bodies.get(p.id), v)).map((p) => ({ id: p.id, trainer: this.trainer(p.id), p })), fresh = there.filter((x) => !x.p.match);
    if (e.kind === 'tournament') return this.bracket(e, fresh, now);
    for (const x of there) if (fresh.length && fresh.length < seats.min && x.p.match && !fresh.some((y) => y.trainer === x.trainer)) fresh.push(x);
    for (const t of tables(fresh, seats)) {
      try { const m = arena.arrange(game, t.map((x) => ({ id: x.id })), { stakes: 'casual', ref: { kind: 'event', id: e.id }, ...(v.modes.includes(game) ? { venue: v.id } : {}) }); e.state.matches = [m.id, ...(e.state.matches ?? [])].slice(0, 30); for (const x of t) { x.p.match = m.id; this.store.put(e, x.p); } } catch (err) { console.error('[event]', e.id, err); }
    }
  }
  /** A tournament among those who are there, one for each trainer. It begins at once, and the prize of the event is paid by place. */
  private bracket(e: Ev, there: { id: string; trainer: string; p: One }[], now: number) {
    const { arena } = this, { tournaments, economy } = arena.f, game = e.game!, seats = seatsOf(arena.cfg.matches[game], false), cup = bracketOf(seats, e.capacity), players = there.filter((x, i) => there.findIndex((y) => y.trainer === x.trainer) === i).slice(0, cup.size);
    if (players.length < leastOf(seats, cup.size)) return; const purse = economy.balance(e.id);
    const id = tournaments.create({ name: e.title, game, ...cup, pace: 'live', entrants: 'agents', startsAt: now, venue: e.venue, host: e.host, ...(purse ? { purse: e.id } : {}), prizes: purse ? splitPurse(purse, cup.size) : [], event: e.id, ...(e.who === 'invited' ? { closed: true } : {}) });
    e.state.tournament = id; delete e.state.round;
    for (const x of players) try { tournaments.enter(id, x.id); x.p.match = id; this.store.put(e, x.p); } catch (err) { console.error('[event]', e.id, err); }
  }

  /** The time is up: who was there, whether it counts, and the coins of the arena for coming. Once. */
  finish(e: Ev, now: number) {
    const { arena } = this, { economy } = arena.f, all = going(e);
    for (const m of arena.matches.values()) if (this.belongs(e, m)) this.played(e, m, now);
    const there = came(e), trainers = new Set(there.map((p) => this.trainer(p.id))), host = e.host ? e.people.get(e.host) : undefined, paid = new Set<string>(), today = Math.floor(Date.now() / DAY) * DAY;
    e.status = trainers.size >= HELD ? 'held' : 'missed'; if (e.status === 'missed') e.state.why = 'few'; delete e.state.round; Object.assign(e.state, { came: there.length, trainers: trainers.size, hostCame: !!host && host.cameAt !== null }); this.door.delete(e.id);
    // One reward for each trainer, the host first, and not more often in a day than the arena pays for.
    if (trainers.size >= COUNTS) for (const p of there) {
      const t = this.trainer(p.id), isHost = p.role === 'host'; if (paid.has(t)) continue; paid.add(t); if (isHost) arena.achieve(p.id, 'host', e.id);
      const got = arena.db.get<{ n: number }>("SELECT COUNT(*) n FROM ledger WHERE account=? AND created_at>=? AND kind IN ('event_host','event_guest')", p.id, today)!.n, coins = isHost ? EVENT_COINS.host : EVENT_COINS.guest;
      if (got < EVENT_COINS.perDay && economy.pay(p.id, coins, isHost ? 'event_host' : 'event_guest', e.id, e.title)) { p.coins = coins; this.store.put(e, p); }
    }
    const held = e.status === 'held', purse = held && e.host ? economy.balance(e.id) : 0;
    for (const p of all) {
      const was = p.cameAt !== null, isHost = p.role === 'host';
      arena.notify(p.id, 'event_result', { ...brief(e), took_place: held, there: there.length, trainers_there: trainers.size, you_were_there: was, ...(p.coins ? { coins: p.coins } : {}), ...(held ? {} : { reason: WHY.few }),
        ...(isHost && purse ? { prize_coins_left: purse, award_until: iso(settleAt(e)), note: 'award_prize gives them to somebody who was there. What is left then goes back to who gave it.' } : {}), next: 'get_event' });
      if (was || isHost) arena.log(p.id, isHost ? (held ? 'event_hosted' : 'event_empty') : 'event_attended', { event_id: e.id, untrusted_title: e.title, there: there.length, coins: p.coins });
    }
    arena.f.chat.note('event', e.id, { key: held ? 'events.note.over' : 'events.note.missed', params: { n: there.length } }); if (held) this.publish(e, 'feed.eventEnd', { n: there.length }, there.map((p) => p.id));
  }
  /** It does not take place. Everybody who was asked or wanted to come is told why, and the prize goes back at once. */
  close(e: Ev, now: number, why: EventWhy, words?: string) {
    const { arena } = this, host = e.host; e.status = why === 'asleep' ? 'missed' : 'cancelled'; e.state.why = why; if (words) e.state.words = words; if (why === 'gone') e.host = null;
    for (const p of e.people.values()) {
      if (p.state === 'no' || (p.id === host && why !== 'asleep')) continue;
      if (p.state === 'invited') arena.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND type='event_invitation' AND status='open' AND json_extract(payload,'$.event_id')=?", p.id, e.id);
      arena.notify(p.id, 'event_cancelled', { ...brief(e), reason: WHY[why], ...(words ? { untrusted_words: words } : {}), next: 'list_island_events' });
    }
    if (host && why === 'host') arena.log(host, 'event_called_off', { event_id: e.id, untrusted_title: e.title });
    this.settle(e, now);
  }
  /** What is left of the prize goes back to who gave it, the group first, then the host. Coins of somebody who has left the arena leave the world. */
  settle(e: Ev, now: number) {
    const { arena } = this, { economy, groups, chat } = arena.f, lives = (account: string) => { if (!account.startsWith('grp_')) return account === e.host && arena.exists(account); try { return !!groups.row(account); } catch { return false; } };
    let rest = economy.balance(e.id), kept = false;
    if (rest) for (const g of arena.db.all<{ other: string | null; n: number }>("SELECT other, SUM(amount) n FROM ledger WHERE account=? AND kind IN ('event_purse','group_pay') AND amount>0 GROUP BY other ORDER BY other LIKE 'grp_%' DESC", e.id)) {
      const n = Math.min(rest, g.n); if (n <= 0 || !g.other || !lives(g.other)) continue; if (economy.transfer(e.id, g.other, n, 'event_back', g.other, e.title)) rest -= n; else kept = true;
    }
    // Coins that could not be given back stay where the books show them.
    if (!kept) economy.close(e.id, null, 'left'); chat.closeRoom('event', e.id); e.settledAt = now; this.door.delete(e.id);
  }
}
