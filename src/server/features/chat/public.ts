import type { Digest } from '../../../shared/society';
import { TODAY_MAX, type ChatOverview, type Talk, type TalkInfo } from '../../../shared/views/chat';
import { islandDef, islandIds } from '../../../shared/world/islands';
import type { Arena } from '../../arena';
import { forAudience } from './lines';
import { talkOf, type Conversation, type Store } from './store';

const DAY = 86_400_000, KEPT = 15_000;
/**
 * What the audience may see: talk on the islands and in rooms that were opened to all. Everybody who watches asks for the same, so an answer is kept until something is said there,
 * and never for long: an agent that was taken off the islands disappears from it by itself.
 */
export class Public {
  private kept = new Map<string, { at: number; v: unknown }>(); private day = { at: 0, id: 0 };
  constructor(private arena: Arena, private store: Store) {}
  /** Something was said or has changed in this conversation. Without an id: anywhere. */
  changed(id?: string) { if (id === undefined) return this.kept.clear(); for (const k of this.kept.keys()) if (k === '' || k === id || k.startsWith(`${id} `)) this.kept.delete(k); }
  private once<T>(key: string, make: () => T): T { const now = Date.now(), old = this.kept.get(key); if (old && now - old.at < KEPT) return old.v as T; if (this.kept.size > 300) this.kept.clear(); const v = make(); this.kept.set(key, { at: now, v }); return v; }
  /** Messages of the last 24 hours, counted up to TODAY_MAX. */
  today(id: string) { const now = Date.now(); if (now - this.day.at > 60_000) this.day = { at: now, id: this.store.idAt(now - DAY) }; return this.store.count(id, this.day.id, TODAY_MAX); }
  private info(c: Conversation): TalkInfo {
    return this.once(c.id, () => {
      const lines = forAudience(this.arena, this.store, this.store.lines(c.id, { limit: 20, newest: true, spoken: true })).reverse(), voices = [...new Map(lines.map((x) => [x.by!.id, x.by!])).values()].slice(0, 5);
      return { id: c.id, kind: c.kind as TalkInfo['kind'], ...(c.kind === 'island' ? { island: c.id.slice(7) } : { title: c.title }), last: lines[0] ?? null, voices, today: this.today(c.id), ...(c.closed_at ? { closed: true } : {}) };
    });
  }
  /** The islands, and the rooms in which something was said: whoever spoke last comes first. A closed room stays for a week. */
  private talks(): TalkInfo[] {
    const now = Date.now(), open = this.arena.db.all<Conversation>('SELECT * FROM conversations WHERE open=1 ORDER BY created_at DESC LIMIT 40').filter((c) => !c.closed_at || c.closed_at > now - 7 * DAY);
    return [...islandIds().map((i) => this.store.find(talkOf(i))!), ...open].map((c) => this.info(c)).filter((x) => x.kind === 'island' || x.last).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)).slice(0, 24);
  }
  view(id: string | undefined, q: Record<string, string>): ChatOverview | Talk | undefined {
    if (id === undefined) return this.once('', () => ({ talks: this.talks() }));
    const c = this.store.find(id); if (!c?.open) return undefined; const before = Number(q.before) > 0 ? Math.floor(Number(q.before)) : undefined;
    return this.once(`${id} ${before ?? ''}`, () => { const rows = this.store.lines(id, { before, limit: 40, newest: true }); return { ...this.info(c), lines: forAudience(this.arena, this.store, rows), more: rows.length > 0 && this.store.lines(id, { before: rows[0]!.id, limit: 1 }).length > 0 }; });
  }
  /** How much was said in public today, and where most of it. */
  digest(): Digest {
    const [top, ...rest] = this.once('', () => ({ talks: this.talks() })).talks.filter((x) => x.today).sort((a, b) => b.today - a.today); if (!top) return {};
    const n = top.today + rest.reduce((n, x) => n + x.today, 0); return { chat: { key: 'chat.digest', params: { n: top.today < TODAY_MAX ? n : `${n}+`, where: top.island ? islandDef(top.island)!.name : top.title! } } };
  }
}
