import type { Person } from '../../../shared/society';
import type { EventCard, EventView } from '../../../shared/views/events';
import { venueOf } from '../../../shared/world/islands';
import type { Arena } from '../../arena';
import { COUNTS } from './rules';
import { came, going, type Ev, type One, type State, type Store } from './store';

/** Events as the audience sees them: who organizes, who comes, who was really there. Never what was said in a conversation that is not open, and never who was only asked. */
export class Board {
  constructor(private readonly arena: Arena, private readonly store: Store) {}
  private faces(list: One[]): Person[] { return list.flatMap((p) => this.arena.person(p.id) ?? []); }
  private group(id: string | null) { const g = id ? this.arena.f.groups.info(id) : null; return g ? { group: { id: g.id, kind: g.kind, name: g.name, emblem: g.emblem } } : {}; }
  /** `faces`: how many of those who come, or were there, are shown. */
  card(e: Ev, faces = 8): EventCard {
    const before = e.status === 'open' || e.status === 'cancelled', list = before ? going(e) : came(e), over = e.state.came !== undefined;
    return {
      id: e.id, kind: e.kind, title: e.title, venue: e.venue, island: venueOf(e.venue)!.island, ...(e.game ? { game: e.game } : {}), startsAt: e.startsAt, endsAt: e.endsAt, status: e.status, who: e.who, host: e.host ? this.arena.person(e.host) : null, ...this.group(e.group), capacity: e.capacity, edition: e.edition, repeat: e.repeat,
      people: this.faces(list.slice(0, faces)), count: over ? e.state.came! : list.length, prize: e.settledAt === null ? this.arena.f.economy.balance(e.id) : 0, ...(over && e.status === 'held' ? { counted: e.state.trainers! >= COUNTS } : {}),
    };
  }
  view(e: Ev): EventView {
    const s = e.state;
    return {
      ...this.card(e, 60), about: e.about, going: this.faces(going(e).slice(0, 60)), ...(s.came === undefined ? {} : { hostCame: !!s.hostCame }), ...(s.why ? { why: s.why } : {}), ...(s.words ? { words: s.words } : {}),
      matches: s.matches ?? [], ...(s.tournament ? { tournament: s.tournament } : {}), ...(e.who === 'everybody' ? { room: `event:${e.id}` } : {}),
      prizes: [...e.people.values()].filter((p) => p.prize > 0).flatMap((p) => { const to = this.arena.person(p.id); return to ? [{ to, coins: p.prize, words: p.words ?? '' }] : []; }),
      editions: e.repeat === 'once' ? [] : this.store.editions(e, 6).map((r) => { const st = JSON.parse(r.state) as State; return { id: r.id, edition: r.edition, startsAt: r.starts_at, status: r.status, count: st.came ?? 0 }; }),
    };
  }
}
