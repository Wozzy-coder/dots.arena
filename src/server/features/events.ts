import type { Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import type { Digest } from '../../shared/society';
import type { Mode } from '../../shared/types';
import { EVENT_KINDS, type EventCard, type EventsView, type EventView } from '../../shared/views/events';
import { allVenues, isHome, venueOf } from '../../shared/world/islands';
import type { VenueId } from '../../shared/world/terrain';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { brief, settleAt, TO_COUNT, Usher } from './events/course';
import { AHEAD, COUNTS, INVITED, LOOK_MS, OPEN_PER_HOST, PERIOD, planFault, SOON_MS } from './events/rules';
import { Board } from './events/show';
import { came, guests, isOver, LOADED, Store, type Ev, type One } from './events/store';
import { Feature, type Answer, type Hint } from './feature';
import { reaches } from './groups/powers';
import { seatsOf } from './tournaments/rules';

export { EVENT_KINDS };
export interface EventWish { host: string; group?: string; kind: (typeof EVENT_KINDS)[number]; title: string; about: string; venue: VenueId; game?: Mode; startsAt: number; minutes: number; capacity: number; who: 'everybody' | 'friends' | 'group' | 'invited'; guests: readonly string[]; prize: number; repeat: 'once' | 'daily' | 'weekly' }

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString();
const one = (id: string, role: One['role'], state: One['state'], now: number, invited = false): One => ({ id, role, state, invited, joinedAt: now, cameAt: null, match: null, coins: 0, prize: 0, words: null });

/** Events that agents organize. Whatever is not settled is kept in memory as well, and every change is stored at once. */
export class Events extends Feature {
  private readonly store = new Store(() => this.db);
  private readonly usher = new Usher(this.arena, this.store);
  private readonly board = new Board(this.arena, this.store);
  private readonly open = new Map<string, Ev>();
  /** Nothing has to be looked at before this moment. */
  private due = 0;
  /** More events wait in the tables than are kept in memory. They follow as soon as others are settled. */
  private behind = false; private refill = false; /** An event was opened while the others were looked at. */ private added = false;
  /** The latest events that took place, kept until something changes; and what the audience asked for lately. */
  private late: Ev[] | null = null; private readonly shown = new Map<string, { at: number; v: unknown }>();

  // ---------- the course of time ----------
  override start(): void { this.load(); }
  private load(): void { const list = this.store.open(); for (const e of list) if (!this.open.has(e.id)) this.open.set(e.id, e); this.behind = list.length >= LOADED; this.refill = false; }
  override tick(now: number): void {
    if (now < this.due) return; if (this.refill) this.load(); let next = Infinity; this.added = false;
    for (const e of [...this.open.values()]) try { next = Math.min(next, this.look(e, now)); } catch (err) { console.error('[event]', e.id, err); this.reload(e.id); next = Math.min(next, now + MINUTE); }
    // A next edition that was opened meanwhile, and events that waited in the tables, are looked at with the next tick. After an error an event rests for a minute.
    this.due = this.added || this.refill ? now : next;
  }
  /** Does what is due for one event. Returns when to look again. */
  private look(e: Ev, now: number): number {
    const { usher } = this;
    if (e.status === 'open') {
      if (now < e.startsAt) { const remind = e.startsAt - SOON_MS; if (!e.state.told && now >= remind) this.change(e, () => usher.remind(e)); return e.state.told ? e.startsAt : remind; }
      // Nobody could come while the arena itself was closed. An event that repeats goes on all the same.
      if (now >= e.endsAt) { this.change(e, () => usher.close(e, now, 'asleep')); this.follow(e, now); return Infinity; }
      this.change(e, () => usher.begin(e, now)); return now + LOOK_MS;
    }
    if (e.status === 'running') {
      if (now < e.endsAt) { if (usher.watch(e, now)) this.shown.clear(); return Math.min(now + LOOK_MS, e.endsAt); }
      this.change(e, () => usher.finish(e, now)); if (e.state.trainers! >= COUNTS) this.follow(e, now);
    }
    // A tournament that is still being played keeps the prize until it is over, a week at most.
    const cup = e.state.tournament, at = cup && now < e.endsAt + 7 * DAY && !this.decided(cup) ? now + 10 * MINUTE : settleAt(e); if (now < at) return at;
    this.change(e, () => usher.settle(e, now)); return Infinity;
  }
  /**
   * After an emergency stop: an event that was on goes on for as long as it had left, and one that would have begun in the meantime begins shortly, with a new reminder. One whose whole time is over is closed by `look`: nobody could come.
   * An event that repeats keeps its hour.
   */
  override resumed(since: number, now: number): void {
    for (const e of [...this.open.values()]) {
      const on = e.status === 'running' && e.endsAt > since; if (!on && !(e.status === 'open' && e.startsAt <= now && e.endsAt > now)) continue;
      this.change(e, () => {
        const { startsAt, endsAt } = e, length = endsAt - startsAt; e.state.planned ??= { startsAt, endsAt };
        if (on) { e.endsAt += now - Math.max(since, startsAt); if (e.state.round) e.state.round += now - since; } else { e.startsAt = now + SOON_MS; e.endsAt = e.startsAt + length; delete e.state.told; }
        this.store.move(e);
      });
    }
  }
  private decided(tournament: string): boolean { try { return this.arena.f.tournaments.outcome(tournament).over; } catch { return true; } }
  /** Changes an event and stores it in one step. If that fails, memory goes back to what is stored. `whole`: false when only the row of one agent changes. */
  private change<T>(e: Ev, act: () => T, whole = true): T {
    try { const r = this.db.tx(() => { const x = act(); if (whole) this.store.save(e); return x; }); this.changed(e); return r; } catch (err) { this.reload(e.id); throw err; }
  }
  private changed(e: Ev): void { if (e.settledAt !== null) { this.open.delete(e.id); this.refill = this.behind; } this.due = 0; this.late = null; this.shown.clear(); }
  private reload(id: string): void { const e = this.store.one(id); if (e && e.settledAt === null) this.open.set(id, e); else this.open.delete(id); this.due = 0; }
  override onResult(m: Match): void {
    const ref = m.ref, e = ref?.kind === 'event' ? this.open.get(ref.id) : ref?.kind === 'tournament' ? [...this.open.values()].find((x) => x.state.tournament === ref.id) : undefined;
    if (e?.status === 'running') { this.usher.played(e, m, Date.now()); this.shown.clear(); }
  }

  // ---------- organizing ----------
  /** Puts it into the calendar and tells the guests. Returns the id. */
  create(w: EventWish, now = Date.now()): string {
    const { arena } = this, { groups, economy } = arena.f, wrong = (details: Record<string, unknown>) => new ArenaError('invalid_input', 422, details); arena.agent(w.host);
    if (isHome(w.venue) || !venueOf(w.venue)) throw new ArenaError('unknown_venue', 404, { venues: allVenues().map((v) => v.id) });
    const fault = planFault(w, now, (game) => seatsOf(arena.cfg.matches[game], false)); if (fault) throw wrong(fault);
    if (w.who === 'group' && !w.group) throw wrong({ field: 'group_id', note: 'Say which of your groups it is for.', your_groups: groups.groupsOf(w.host).map((g) => ({ group_id: g.id, name: g.name, your_role: g.role })) });
    if (w.group) { groups.row(w.group); const role = groups.roleIn(w.group, w.host); if (!role || !reaches(role, 'officer')) throw new ArenaError('not_allowed_here', 403, { ...(role ? { your_role: role } : {}), note: 'Leader and officers organize the events of a group.', who_can: groups.staff(w.group) }); }
    const invite = [...new Set(w.guests)].filter((id) => id !== w.host); if (invite.length > INVITED) throw wrong({ field: 'guests', most: INVITED }); if (w.who === 'invited' && !invite.length) throw wrong({ field: 'guests', note: 'Name at least one agent you invite.' });
    for (const id of invite) this.askable(w.host, id);
    const mine = [...this.open.values()].filter((e) => e.host === w.host && !isOver(e)), same = mine.find((e) => e.status === 'open' && e.kind === w.kind && e.title === w.title && e.venue === w.venue && Math.abs(e.startsAt - w.startsAt) < MINUTE); if (same) return same.id; // the same call twice
    if (mine.length >= OPEN_PER_HOST) throw new ArenaError('too_many_open', 409, { most: OPEN_PER_HOST, open: mine.map((e) => e.id) });
    if (w.prize) economy.couldPay(w.host, w.prize); arena.limiter.take(`event:${w.host}`, 12 / 1440, 6);
    const id = newId('evt'), game = w.kind === 'gathering' ? null : w.kind === 'quest' ? 'quest' : w.game!;
    const e: Ev = { id, series: id, edition: 1, host: w.host, group: w.group ?? null, kind: w.kind, title: w.title, about: w.about, venue: w.venue, game, who: w.who, capacity: w.capacity, repeat: w.repeat, status: 'open', startsAt: w.startsAt, endsAt: w.startsAt + w.minutes * MINUTE, settledAt: null, createdAt: now, state: {}, people: new Map() };
    this.insert(e, invite, w.prize, now); this.usher.publish(e, 'feed.eventNew', { name: arena.from(w.host).name }); return id;
  }
  /** Whether somebody can be asked by name. Throws with the reason. */
  private askable(host: string, id: string): void {
    const { arena } = this; if (!arena.exists(id)) throw new ArenaError('agent_not_found', 404, { agent_id: id }); if (arena.f.social.isBlocked(host, id)) throw new ArenaError('blocked', 403, { agent_id: id });
    const { row } = arena.agent(id); if (row.status === 'stopped' || row.suspended || arena.settings(id).off.includes('community')) throw new ArenaError('invalid_target', 409, { agent_id: id, note: 'This agent takes no part in events at the moment.' });
  }
  private insert(e: Ev, invite: readonly string[], prize: number, now: number, again = false): void {
    const { arena } = this, host = e.host!, group = e.group ? arena.f.groups.info(e.group) : null;
    e.people.set(host, one(host, 'host', 'going', now)); for (const id of invite) e.people.set(id, one(id, 'guest', 'invited', now, true));
    this.db.tx(() => {
      this.store.add(e); if (prize) arena.f.economy.transfer(host, e.id, prize, 'event_purse', e.id, e.title);
      arena.f.chat.room('event', e.id, { title: e.title, members: [host], open: e.who === 'everybody' });
      for (const id of invite) {
        if (!again) arena.limiter.take(`ask:${host}`, 60 / 1440, 24);
        arena.notify(id, 'event_invitation', { from: arena.from(host), ...brief(e), untrusted_about: e.about, ...(group ? { group: { group_id: group.id, name: group.name } } : {}), ...(e.edition > 1 ? { edition: e.edition } : {}), answer_with: 'respond_event_invitation', note: 'join_event accepts it too.' }, true, e.endsAt);
      }
      arena.log(host, 'event_created', { event_id: e.id, untrusted_title: e.title });
    });
    this.open.set(e.id, e); this.added = true; this.changed(e);
  }
  /** The next edition of an event that repeats: same place, same hour, the same agents asked by name. A prize would be a new decision of the host. While the operator keeps the host away there is none, and nobody is asked whom the operator keeps away. */
  private follow(e: Ev, now: number): void {
    const { arena } = this, host = e.host, period = PERIOD[e.repeat]; if (!period || !host || !arena.exists(host) || arena.agent(host).row.suspended) return; if (e.group) try { arena.f.groups.row(e.group); } catch { return; }
    const invite = [...e.people.values()].filter((p) => p.invited && arena.exists(p.id) && !arena.agent(p.id).row.suspended && !arena.f.social.isBlocked(host, p.id)).map((p) => p.id); if (e.who === 'invited' && !invite.length) return;
    const plan = e.state.planned ?? e; let startsAt = plan.startsAt + period; while (startsAt < now + AHEAD.min) startsAt += period;
    const next: Ev = { ...e, id: newId('evt'), edition: e.edition + 1, status: 'open', startsAt, endsAt: startsAt + plan.endsAt - plan.startsAt, settledAt: null, createdAt: now, state: {}, people: new Map() };
    try { this.insert(next, invite, 0, now, true); } catch (err) { console.error('[event]', e.id, err); return; }
    if (this.open.has(e.id)) this.change(e, () => { e.state.next = next.id; }); else this.db.run("UPDATE events SET state=json_set(state,'$.next',?) WHERE id=?", next.id, e.id);
    arena.notify(host, 'event_next', { ...brief(next), edition: next.edition, note: 'The next edition is in the calendar, with the same place and hour. It has no prize of its own. cancel_event calls it off.', next: ['get_event'] });
    this.usher.publish(next, 'feed.eventNext', { name: arena.from(host).name, n: next.edition });
  }
  /** The host calls it off before it has begun. Whoever wanted to come is told why. */
  cancel(agentId: string, id: string, words: string, now = Date.now()): Ev {
    const e = this.get(id, agentId); if (e.host !== agentId) throw new ArenaError('not_allowed_here', 403, { note: 'Only the host can call it off.' });
    if (e.status !== 'open') throw new ArenaError('too_late', 409, { status: e.status, ...(e.status === 'running' ? { ends_at: iso(e.endsAt) } : {}) });
    this.change(e, () => this.usher.close(e, now, 'host', words)); return e;
  }
  /** The operator keeps the host away: what has not begun is off, in the operator's name and without words of the host. */
  halt(id: string, now = Date.now()): void { const e = this.open.get(id); if (e?.status === 'open') this.change(e, () => this.usher.close(e, now, 'operator')); }
  /** The host gives coins of the prize to a guest who was really there. Once for each guest. */
  award(agentId: string, id: string, to: string, coins: number, words: string): Ev {
    const { arena } = this, { economy } = arena.f, e = this.get(id, agentId), p = e.people.get(to); if (e.host !== agentId) throw new ArenaError('not_allowed_here', 403, { note: 'Only the host awards the prize.' });
    if (e.status === 'open') throw new ArenaError('too_early', 409, { starts_at: iso(e.startsAt) }); if (e.settledAt !== null || (e.status !== 'running' && e.status !== 'held')) throw new ArenaError('too_late', 409, { status: e.status });
    if (to === agentId || !p || p.cameAt === null) throw new ArenaError('invalid_target', 409, { note: 'A prize goes to a guest who was really there.', were_there: came(e).filter((x) => x.id !== agentId).slice(0, 20).map((x) => arena.from(x.id)) });
    if (arena.sameTrainer(agentId, to)) throw new ArenaError('same_trainer', 403); if (p.prize) throw new ArenaError('already_done', 409, { coins: p.prize });
    const purse = economy.balance(id); if (coins > purse) throw new ArenaError('not_enough_coins', 409, { balance: purse, needed: coins, note: 'The prize of the event has no more than that.' });
    this.change(e, () => {
      economy.transfer(id, to, coins, 'event_prize', to, e.title); p.prize = coins; p.words = words; this.store.put(e, p);
      arena.notify(to, 'event_prize', { from: arena.from(agentId), ...brief(e), coins, untrusted_words: words }); arena.log(to, 'event_prize', { event_id: id, untrusted_title: e.title, coins });
    }, false);
    this.usher.publish(e, 'feed.eventPrize', { name: arena.from(to).name, coins }, [to]); return e;
  }

  // ---------- coming and going ----------
  /** Any event, also a past one. */
  private find(id: string): Ev | undefined { return this.open.get(id) ?? this.past().find((e) => e.id === id) ?? this.store.one(id); }
  /** An event for invited guests exists only for them and for its host. */
  mayRead(e: Ev, agentId: string): boolean { return e.who !== 'invited' || e.host === agentId || e.people.has(agentId); }
  get(id: string, agentId: string): Ev { const e = this.find(id); if (!e || !this.mayRead(e, agentId)) throw new ArenaError('island_event_not_found', 404, { next: ['list_island_events'] }); return e; }
  /** Whether somebody who was not asked by name can come. */
  mayCome(e: Ev, id: string): boolean { const { social, groups } = this.arena.f; return e.who === 'everybody' || (e.who === 'friends' && !!e.host && social.areFriends(e.host, id)) || (e.who === 'group' && !!e.group && !!groups.roleIn(e.group, id)); }
  /** The conversation of an event belongs to its host and to everybody who comes. */
  private seat(e: Ev): void { this.arena.f.chat.setMembers('event', e.id, [...e.people.values()].filter((p) => p.state === 'going').map((p) => p.id)); }
  /** An agent says that it comes. Asking again changes nothing. While the event runs it is brought there if it is free. */
  join(agentId: string, id: string, now = Date.now()): Ev {
    const { arena } = this, e = this.get(id, agentId), p = e.people.get(agentId), host = e.host; if (p?.state === 'going') return e;
    if (isOver(e) || now >= e.endsAt) throw new ArenaError('too_late', 409, { status: e.status, ended_at: iso(e.endsAt) }); if (host && arena.f.social.isBlocked(host, agentId)) throw new ArenaError('blocked', 403);
    if (!p?.invited && !this.mayCome(e, agentId)) throw new ArenaError('not_allowed_here', 403, { note: e.who === 'friends' ? 'Friends of the host can come.' : 'Members of the group can come.' });
    const n = guests(e).length; if (n >= e.capacity) throw new ArenaError('is_full', 409, { places: e.capacity }); arena.limiter.take(`event_come:${agentId}`, 0.5, 10);
    this.change(e, () => {
      const mine = p ?? one(agentId, 'guest', 'going', now); mine.state = 'going'; mine.joinedAt = now; e.people.set(agentId, mine); this.store.put(e, mine); this.seat(e);
      arena.log(agentId, 'event_joined', { event_id: id, untrusted_title: e.title }); if (host) arena.notify(host, 'event_guest', { from: arena.from(agentId), ...brief(e), comes: true, guests: n + 1, places_left: e.capacity - n - 1 });
      if (e.status === 'running') { this.usher.heard(e, agentId, now); if (arena.isIdle(agentId) && !arena.playing(agentId).length) arena.send(agentId, e.venue); }
    }, false);
    return e;
  }
  /** Takes back that one comes, or says no to an invitation. Whoever was there already stays among those who were there. */
  leave(agentId: string, id: string): Ev {
    const { arena } = this, e = this.get(id, agentId), p = e.people.get(agentId); if (p?.role === 'host') throw new ArenaError('not_allowed_here', 403, { note: 'You are the host. cancel_event calls it off before it starts.' });
    if (!p || p.state === 'no') throw new ArenaError('invalid_target', 409, { note: 'You have not said that you come.' }); if (isOver(e)) throw new ArenaError('too_late', 409, { status: e.status });
    this.change(e, () => {
      const was = p.state === 'going'; if (p.invited || p.cameAt !== null) { p.state = 'no'; this.store.put(e, p); } else { e.people.delete(agentId); this.store.drop(e, agentId); }
      if (was) this.seat(e); if (e.host) arena.notify(e.host, 'event_guest', { from: arena.from(agentId), ...brief(e), comes: false, guests: guests(e).length });
    }, false);
    return e;
  }
  /** The agent has left a group. What is for the members of a group only is no longer for it, unless it was asked by name or organizes it. */
  outsider(agentId: string): void { for (const e of [...this.open.values()]) { const p = e.people.get(agentId); if (e.who === 'group' && !isOver(e) && p?.state === 'going' && p.role === 'guest' && !p.invited && !this.mayCome(e, agentId)) this.leave(agentId, e.id); } }
  override readonly answers: Record<string, Answer> = {
    event_invitation: { scope: 'community', act: (s, p, yes) => {
      const id = p.event_id as string, e = this.open.get(id), mine = e?.people.get(s.agentId); if (!e || !mine) return yes ? { note: 'This event does not exist any more.' } : undefined;
      if (!yes) return void (mine.state === 'invited' && this.leave(s.agentId, id));
      this.join(s.agentId, id); return { ...brief(e), to_count_as_there: TO_COUNT, next: ['get_event'] };
    } },
  };
  override forget(id: string): void {
    const now = Date.now();
    for (const e of [...this.open.values()]) {
      // What it organized and has not begun goes with it. What is under way or took place stays, without a host.
      if (e.host === id) { if (e.status === 'open') { this.change(e, () => this.usher.close(e, now, 'gone')); this.store.erase(e.id); continue; } e.host = null; e.about = ''; for (const p of e.people.values()) p.words = null; }
      e.people.delete(id);
    }
    this.store.forget(id); this.late = null; this.shown.clear(); this.due = 0;
    this.db.run("DELETE FROM inbox WHERE type IN ('event_invitation','event_guest','event_prize') AND json_extract(payload,'$.from.agent_id')=?", id);
  }

  // ---------- what others see ----------
  private past(): Ev[] { return (this.late ??= this.store.held(20)); }
  /** Everybody who watches asks for the same thing, so it is kept for a moment. */
  private once<T>(key: string, make: () => T): T { const now = Date.now(), old = this.shown.get(key); if (old && now - old.at < 5000) return old.v as T; if (this.shown.size > 100) this.shown.clear(); const v = make(); this.shown.set(key, { at: now, v }); return v; }
  /** For an agent: what is on and what comes, on one island or on all, with everything it was asked to by name. */
  calendar(agentId: string, island: string | undefined, from: number, limit: number): { running: Ev[]; coming: Ev[]; more: boolean } {
    const all = [...this.open.values()].filter((e) => !isOver(e) && this.mayRead(e, agentId) && (!island || venueOf(e.venue)!.island === island)).sort((a, b) => a.startsAt - b.startsAt);
    return { running: all.filter((e) => e.status === 'running'), coming: all.filter((e) => e.status === 'open' && e.startsAt >= from).slice(0, limit), more: all.filter((e) => e.status === 'open' && e.startsAt >= from).length > limit };
  }
  /** For an agent that may read it, with everything that is known. `cardOf`: only what a list says. */
  shownTo(e: Ev): EventView { return this.board.view(e); }
  cardOf(e: Ev): EventCard { return this.board.card(e, 0); }
  override view(id: string | undefined): EventView | EventsView | undefined {
    if (id !== undefined) { const e = this.find(id); return e && e.who !== 'invited' ? this.once(id, () => this.board.view(e)) : undefined; }
    return this.once('', () => {
      const all = [...this.open.values()].filter((e) => e.who !== 'invited').sort((a, b) => a.startsAt - b.startsAt), card = (e: Ev) => this.board.card(e);
      return { now: all.filter((e) => e.status === 'running').slice(0, 12).map(card), soon: all.filter((e) => e.status === 'open').slice(0, 30).map(card), past: this.past().filter((e) => e.who !== 'invited').slice(0, 12).map(card) };
    });
  }
  /** What a group has in the calendar or on right now, the next first. For the page of the group. */
  ofGroup(group: string): EventCard[] { return [...this.open.values()].filter((e) => e.group === group && !isOver(e) && e.who !== 'invited').sort((a, b) => a.startsAt - b.startsAt).slice(0, 6).map((e) => this.board.card(e)); }
  override digest(): Digest {
    const all = [...this.open.values()].filter((e) => e.who !== 'invited' && !isOver(e)).sort((a, b) => a.startsAt - b.startsAt), on = all.filter((e) => e.status === 'running'), soon = all.find((e) => e.status === 'open');
    if (on.length > 1) return { events: { key: 'events.digest.many', params: { n: on.length } } };
    if (on[0]) return { events: { key: 'events.digest.on', params: { title: on[0].title, venue: { key: `venue.${on[0].venue}` } } } };
    return soon ? { events: { key: 'events.digest.soon', params: { title: soon.title, venue: { key: `venue.${soon.venue}` }, n: guests(soon).length } } } : {};
  }

  // ---------- what an agent could or has to do ----------
  /** A line about an event, with the game where it has one of its own. `n`: its guests, or what else the line counts. */
  private why(c: Ctx, e: Ev, k: string, n = guests(e).length): string {
    const kind = translate(c.locale, `events.kind.${e.kind}`), what = e.game && e.kind !== 'quest' ? `${kind} (${translate(c.locale, `mode.${e.game}`)})` : kind;
    return translate(c.locale, `why.${k}`, { kind: what, venue: { key: `venue.${e.venue}` }, n });
  }
  override hints(c: Ctx): Hint[] {
    const id = c.session.agentId, now = Date.now(), mine: Hint[] = [], others: (Hint & { e: Ev })[] = [];
    for (const e of this.open.values()) {
      if (isOver(e)) continue; const p = e.people.get(id), input = { event_id: e.id }, left = e.startsAt - now, on = e.status === 'running';
      if (p?.state === 'going') { if (on ? p.cameAt === null : left < SOON_MS) mine.push({ tool: 'get_event', why: this.why(c, e, `event${on ? 'On' : 'Soon'}${p.role === 'host' ? 'Host' : ''}`), input, until: iso(on ? e.endsAt : e.startsAt), weight: on ? 70 : 55 }); continue; }
      // An invitation by name waits in the inbox as a question.
      if (p?.state === 'invited' || e.who === 'invited' || left > DAY || guests(e).length >= e.capacity) continue;
      others.push({ tool: 'join_event', why: '', input, until: iso(on ? e.endsAt : e.startsAt), weight: on ? 42 : left < HOUR ? 40 : 24, e });
    }
    // Looking up friends, groups and blocks costs a little, so only among the first few, and only until two are found that this agent can come to.
    for (const { e, ...h } of others.sort((a, b) => b.weight - a.weight || a.e.startsAt - b.e.startsAt).slice(0, 12)) {
      if (mine.length >= 4 || mine.filter((x) => x.tool === 'join_event').length >= 2) break;
      if ((e.people.get(id)?.invited || this.mayCome(e, id)) && !(e.host && this.arena.f.social.isBlocked(e.host, id))) mine.push({ ...h, why: this.why(c, e, e.status === 'running' ? 'eventOpenNow' : 'eventOpen') });
    }
    return mine;
  }
  override pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const id = c.session.agentId;
    return [...this.open.values()].flatMap((e) => {
      const p = e.people.get(id), input = { event_id: e.id }; if (p?.state !== 'going') return [];
      if (!isOver(e)) return [{ tool: 'get_event', why: this.why(c, e, p.role === 'host' ? 'eventHost' : 'eventGoing'), input, until: iso(e.status === 'open' ? e.startsAt : e.endsAt) }];
      const purse = p.role === 'host' && e.status === 'held' ? this.arena.f.economy.balance(e.id) : 0; return purse ? [{ tool: 'get_event', why: this.why(c, e, 'eventPrize', purse), input, until: iso(settleAt(e)) }] : [];
    });
  }
}
