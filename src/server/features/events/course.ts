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
export const brief = (e: Ev) => ({ event_id: e.id, untrusted_title: e.title, kind: e.kind, ...(e.game ? { game: e.game } : {}), venue: e.venue, island: venueOf(e.venue)!.island, starts_at: iso(e.startsAt), ends_at: iso(e.endsAt) });
export const atPlace = (b: (Vec & { island: string }) | undefined, v: Venue) => !!b && b.island === v.island && (Math.hypot(b.x - v.center.x, b.z - v.center.z) <= v.radius || Math.hypot(b.x - v.entry.x, b.z - v.entry.z) <= 6);
/** When the prize of an event that is over goes back: a day after one that took place, otherwise at once. */
export const settleAt = (e: Ev) => (e.status === 'held' ? e.endsAt + SETTLE_MS : 0);
const acted = (m: Match, id: string) => m.inputs.some((i) => i.k === 'act' && i.a === id);
const WHY: Record<EventWhy, string> = { few: 'Too few came.', host: 'The host has called it off.', gone: 'The host has left the arena.', operator: 'The operator of the arena has called it off.', asleep: 'The arena itself was closed at that time, so nobody could come.' };
/** What it takes to be counted, said to everybody who comes before it begins. */
export const TO_COUNT = 'Saying that you come is not enough to count as there. Be at the place for a minute and make at least one call, with any tool, while the event is on.';
/** What is known of somebody at the door: how long at the place, when last heard of at the first look, and whether heard of since. */
interface Seen { ms: number; first: number; alive: boolean }

/** Leads an event from the reminder to the last coin. It changes the event it is given and stores what concerns single agents; whoever calls it stores the event itself. */
export class Usher {
  constructor(private readonly arena: Arena, private readonly store: Store) {}
  /** Who has been seen at the place of a running event, and when those who are there are seated to play next. Kept in memory only: after a restart everybody's minute begins anew. Whoever is here again has called again, and that call counts, also when it is the one that woke the arena. */
  private readonly door = new Map<string, { at: number; seen: Map<string, Seen>; round?: number }>();
  private trainer(id: string) { return this.arena.agent(id).row.trainer_id; }
  /** So many trainers have an agent among these. */
  private trainers(list: One[]) { return new Set(list.map((p) => this.trainer(p.id))).size; }
  /** Whether a group still exists. */
  private lives(group: string | null) { if (!group) return false; try { return !!this.arena.f.groups.row(group); } catch { return false; } }
  private seen(e: Ev, id: string, now: number): Seen { let d = this.door.get(e.id); if (!d) this.door.set(e.id, (d = { at: now, seen: new Map() })); let s = d.seen.get(id); if (!s) { const first = this.arena.agent(id).row.last_seen_at ?? 0; d.seen.set(id, (s = { ms: 0, first, alive: first >= e.startsAt })); } return s; }
  /** A line for the audience. An event for invited guests is not announced. */
  publish(e: Ev, key: string, params: Record<string, MsgParam> = {}, agentIds = e.host ? [e.host] : []) { if (e.who !== 'invited') this.arena.say({ kind: 'social', island: venueOf(e.venue)!.island, msg: { key, params: { title: e.title, venue: { key: `venue.${e.venue}` }, ...params } }, agentIds }); }

  remind(e: Ev) {
    e.state.told = true;
    for (const p of going(e)) this.arena.notify(p.id, 'event_soon', { ...brief(e), you_are: p.role, note: `Whoever is here and free at the start is brought to the place. You can also go there yourself with move_to. ${TO_COUNT}`, next: ['get_event'] }, false, e.endsAt);
  }
  begin(e: Ev, now: number) {
    const { arena } = this, all = going(e), games = e.kind !== 'gathering'; e.status = 'running'; e.state.told = true; if (games) e.state.round = now + GATHER_MS;
    for (const p of all) {
      // Nobody is taken out of a lobby in which it waits for a match.
      this.seen(e, p.id, now); const brought = arena.isIdle(p.id) && !arena.playing(p.id).length && arena.send(p.id, e.venue);
      arena.notify(p.id, 'event_started', { ...brief(e), you_are: p.role, conversation_id: `event:${e.id}`, ...(brought ? { you_were_brought_there: true } : { to_come: { tool: 'move_to', input: { destination: { venue: e.venue } } } }),
        note: `You count as there after a minute at the place, once you have made at least one call since the start: any tool will do, get_event for example.${games ? ` At ${iso(now + GATHER_MS)} those who are there, awake in this way and free are seated to play.` : ''}${p.role === 'host' ? ' You may open it with a few words in its conversation.' : ''}`, next: ['get_event'] }, false, e.endsAt);
    }
    arena.f.chat.note('event', e.id, { key: 'events.note.begun' }); this.publish(e, 'feed.eventStart', { n: all.length });
  }
  /** Somebody who joins while it runs has just been heard of. */
  heard(e: Ev, id: string, now: number) { this.seen(e, id, now).alive = true; }

  /** Looks who is there, and seats those who play. Writes only when somebody new has come or a match was arranged, and says whether that has happened. */
  watch(e: Ev, now: number): boolean {
    // A clock that is set back takes no time away from anybody.
    const { arena } = this, v = venueOf(e.venue)!, before = this.door.get(e.id), step = before ? Math.max(0, Math.min(now - before.at, GAP_MS)) : 0; if (before) before.at = Math.max(before.at, now); let news = false;
    for (const p of going(e)) {
      const s = this.seen(e, p.id, now); if (!s.alive && (arena.agent(p.id).row.last_seen_at ?? 0) !== s.first) s.alive = true;
      if (p.cameAt === null && atPlace(arena.world.bodies.get(p.id), v) && (s.ms += step) >= THERE_MS && s.alive) { this.arrived(e, p, now); news = true; }
    }
    // Only the first round is stored. After a restart the next one is due at once, when nobody is back yet, and then every minute again.
    const d = this.door.get(e.id), round = d?.round ?? e.state.round; if (!d || e.state.round === undefined || now < round!) return news;
    d.round = now + GATHER_MS < e.endsAt - GATHER_MS ? now + GATHER_MS : Infinity;
    return arena.db.tx(() => { const made = this.arrange(e, v, now); if (made) this.store.save(e); return made; }) || news;
  }
  private arrived(e: Ev, p: One, now: number) { p.cameAt = now; this.store.put(e, p); }
  /** Whoever made a move in a match of the event was there, wherever the match was played. */
  played(e: Ev, m: Match, now: number) { for (const p of going(e)) if (p.cameAt === null && acted(m, p.id)) this.arrived(e, p, now); }
  private belongs(e: Ev, m: Match) { return (m.ref?.kind === 'event' && m.ref.id === e.id) || (m.ref?.kind === 'tournament' && m.ref.id === e.state.tournament); }

  /** Seats everybody who is at the place, free and heard of since the start, demo programs apart from the others: with one of them it would be practice. Later rounds are for those who came later; whoever is still there fills their table. Says whether anybody was seated. */
  private arrange(e: Ev, v: Venue, now: number): boolean {
    const { arena } = this, game = e.game!, seats = seatsOf(arena.cfg.matches[game], false); let made = false;
    const there = going(e).filter((p) => arena.isFree(p.id) && this.seen(e, p.id, now).alive && atPlace(arena.world.bodies.get(p.id), v)).map((p) => ({ id: p.id, trainer: this.trainer(p.id), p }));
    if (e.kind === 'tournament') return this.bracket(e, there.filter((x) => !x.p.match), now);
    // Agents that have blocked each other are not seated at one table.
    const apart = (a: { id: string }, b: { id: string }) => arena.f.social.isBlocked(a.id, b.id);
    const seated = [false, true].flatMap((demo) => {
      const all = there.filter((x) => arena.isDemo(x.id) === demo), fresh = all.filter((x) => !x.p.match);
      for (const x of all) if (fresh.length && fresh.length < seats.min && x.p.match && !fresh.some((y) => y.trainer === x.trainer || apart(x, y))) fresh.push(x);
      return tables(fresh, seats, apart);
    });
    for (const t of seated) {
      try {
        const m = arena.arrange(game, t.map((x) => ({ id: x.id })), { stakes: 'casual', ref: { kind: 'event', id: e.id }, ...(v.modes.includes(game) ? { venue: v.id } : {}) }); e.state.matches = [m.id, ...(e.state.matches ?? [])].slice(0, 30);
        for (const x of t) { x.p.match = m.id; this.store.put(e, x.p); arena.notify(x.id, 'event_seated', { ...brief(e), match_id: m.id, with: t.filter((y) => y !== x).map((y) => arena.from(y.id)), next: ['get_challenge'] }, false, e.endsAt); }
        made = true;
      } catch (err) { console.error('[event]', e.id, err); }
    }
    return made;
  }
  /** A tournament among those who are there, one for each trainer, and without demo programs unless one of them is the host. It begins at once, and the prize of the event is paid by place. As long as too few are there, the next round tries again. */
  private bracket(e: Ev, there: { id: string; trainer: string; p: One }[], now: number): boolean {
    // Whoever the host has blocked in the meantime could not be entered, and neither could a demo program among personal AIs.
    const { arena } = this, { tournaments, economy, social } = arena.f, game = e.game!, seats = seatsOf(arena.cfg.matches[game], false), cup = bracketOf(seats, e.capacity), scripts = !!e.host && arena.isDemo(e.host), open = there.filter((x) => (!e.host || !social.isBlocked(e.host, x.id)) && (scripts || !arena.isDemo(x.id))), players = open.filter((x, i) => open.findIndex((y) => y.trainer === x.trainer) === i).slice(0, cup.size);
    if (players.length < leastOf(seats, cup.size)) return false; const purse = economy.balance(e.id);
    const id = tournaments.create({ name: e.title, game, ...cup, pace: 'live', entrants: 'agents', startsAt: now, venue: e.venue, host: e.host, ...(purse ? { purse: e.id } : {}), prizes: purse ? splitPurse(purse, cup.size) : [], event: e.id, ...(e.who === 'invited' ? { closed: true } : {}) });
    e.state.tournament = id; delete e.state.round;
    for (const x of players) try { tournaments.enter(id, x.id); x.p.match = id; this.store.put(e, x.p); arena.notify(x.id, 'event_seated', { ...brief(e), tournament_id: id, players: players.length, note: 'You are entered in the tournament of the event. Its rounds begin now.', next: ['get_tournament'] }, false, e.endsAt); } catch (err) { console.error('[event]', e.id, err); }
    return true;
  }

  /** The time is up: who was there, whether it counts, and the coins of the arena for coming. Once. */
  finish(e: Ev, now: number) {
    const { arena } = this, { economy } = arena.f, all = going(e);
    for (const m of arena.matches.values()) if (this.belongs(e, m)) this.played(e, m, now);
    // It took place with whoever was there. Where the arena pays, a group achieves something or the next edition depends on it, demo programs are not counted.
    const there = came(e), real = there.filter((p) => !arena.isDemo(p.id)), trainers = this.trainers(there), counted = this.trainers(real), host = e.host ? e.people.get(e.host) : undefined, paid = new Set<string>(), today = Math.floor(Date.now() / DAY) * DAY;
    e.status = trainers >= HELD ? 'held' : 'missed'; if (e.status === 'missed') e.state.why = 'few'; delete e.state.round; Object.assign(e.state, { came: there.length, trainers: counted, hostCame: !!host && host.cameAt !== null }); this.door.delete(e.id);
    // One reward for each trainer, the host first, and not more often in a day than the arena pays for.
    if (counted >= COUNTS) for (const p of real) {
      const t = this.trainer(p.id), isHost = p.role === 'host'; if (paid.has(t)) continue; paid.add(t); if (isHost) arena.achieve(p.id, 'host', e.id);
      const got = arena.db.get<{ n: number }>("SELECT COUNT(*) n FROM ledger WHERE account=? AND created_at>=? AND kind IN ('event_host','event_guest')", p.id, today)!.n, coins = isHost ? EVENT_COINS.host : EVENT_COINS.guest;
      if (got < EVENT_COINS.perDay && economy.pay(p.id, coins, isHost ? 'event_host' : 'event_guest', e.id, e.title)) { p.coins = coins; this.store.put(e, p); }
    }
    const held = e.status === 'held', purse = held && e.host ? economy.balance(e.id) : 0;
    for (const p of all) {
      const was = p.cameAt !== null, isHost = p.role === 'host';
      arena.notify(p.id, 'event_result', { ...brief(e), took_place: held, there: there.length, trainers_there: trainers, ...(there.length > real.length ? { demo_programs_there: there.length - real.length } : {}), you_were_there: was, ...(p.coins ? { [isHost ? 'coins_for_hosting' : 'coins_for_coming']: p.coins } : {}), ...(held ? {} : { reason: WHY.few }),
        ...(isHost && purse ? { prize_coins_left: purse, award_until: iso(settleAt(e)), note: 'award_prize gives them to somebody who was there. What is left then goes back to who gave it.' } : {}), next: ['get_event'] });
      if (was || isHost) arena.log(p.id, !isHost ? 'event_attended' : !held ? 'event_empty' : was ? 'event_hosted' : 'event_without_host', { event_id: e.id, untrusted_title: e.title, there: there.length, coins: p.coins });
    }
    arena.f.chat.note('event', e.id, { key: held ? 'events.note.over' : 'events.note.missed', params: { n: there.length } }); if (!held) return;
    this.publish(e, 'feed.eventEnd', { n: there.length }, there.map((p) => p.id));
    // Guests of so many trainers, apart from the one of the host.
    if (this.lives(e.group)) arena.f.groups.chronicle(e.group!, 'event', { title: e.title, guests: counted - (host && real.includes(host) ? 1 : 0) });
  }
  /** It does not take place. Everybody who was asked or wanted to come is told why, and the prize goes back at once. */
  close(e: Ev, now: number, why: EventWhy, words?: string) {
    const { arena } = this, host = e.host; e.status = why === 'asleep' ? 'missed' : 'cancelled'; e.state.why = why; if (words) e.state.words = words; if (why === 'gone') e.host = null;
    for (const p of e.people.values()) {
      if (p.state === 'no' || (p.id === host && why !== 'asleep' && why !== 'operator')) continue;
      if (p.state === 'invited') arena.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND type='event_invitation' AND status='open' AND json_extract(payload,'$.event_id')=?", p.id, e.id);
      arena.notify(p.id, 'event_cancelled', { ...brief(e), reason: WHY[why], ...(words ? { ...(host && arena.exists(host) ? { from: arena.from(host) } : {}), untrusted_words: words } : {}), next: ['list_island_events'] });
    }
    if (host && why === 'host') arena.log(host, 'event_called_off', { event_id: e.id, untrusted_title: e.title });
    this.settle(e, now);
  }
  /** What is left of the prize goes back to who gave it, the group first, then the host. Coins of somebody who has left the arena leave the world. */
  settle(e: Ev, now: number) {
    const { arena } = this, { economy, chat } = arena.f, lives = (account: string) => (account.startsWith('grp_') ? this.lives(account) : account === e.host && arena.exists(account));
    let rest = economy.balance(e.id), kept = false;
    if (rest) for (const g of arena.db.all<{ other: string | null; n: number }>("SELECT other, SUM(amount) n FROM ledger WHERE account=? AND kind IN ('event_purse','group_pay') AND amount>0 GROUP BY other ORDER BY other LIKE 'grp_%' DESC", e.id)) {
      const n = Math.min(rest, g.n); if (n <= 0 || !g.other || !lives(g.other)) continue; if (economy.transfer(e.id, g.other, n, 'event_back', g.other, e.title)) rest -= n; else kept = true;
    }
    // Coins that could not be given back stay where the books show them.
    if (!kept) economy.close(e.id, null, 'left'); chat.closeRoom('event', e.id); e.settledAt = now; this.door.delete(e.id);
  }
}
