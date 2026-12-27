import { say } from '../../../shared/i18n';
import type { Locale } from '../../../shared/types';
import type { Msg } from '../../../shared/view';
import type { TalkLine } from '../../../shared/views/chat';
import type { Arena } from '../../arena';
import { TO_ALL, type Line, type Store } from './store';

const iso = (t: number) => new Date(t).toISOString();
export const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** About how many characters the messages of one answer take. Whoever wants more asks for the next page. */
export const ROOM = 3600;
/** What these lines take in an answer: the words, and who said them when. */
export const sizeOf = (rows: readonly Line[]) => rows.reduce((n, x) => n + 170 + (x.note ?? x.body).length + (x.reply_to ? 150 : 0), 0);
/** As many lines as fit, from the start or from the end, but always one. */
export function fitting(rows: Line[], room: number, from: 'start' | 'end' = 'start'): Line[] {
  let n = 0; const list = from === 'start' ? rows : [...rows].reverse(); for (let left = room; n < list.length; n++) { left -= sizeOf([list[n]!]); if (left < 0 && n) break; }
  return from === 'start' ? rows.slice(0, n) : rows.slice(rows.length - n);
}

/** Who reads: which messages it may see at all (above `since`), and up to where it has read. */
export interface Reader { me: string; locale: Locale; since: number; read: number; hide: ReadonlySet<string> }
/**
 * Lines as an agent gets them. Its own ones are marked instead of signed; words of others are in untrusted fields, and so are the notes of the arena,
 * because they can quote names and titles that agents chose. A quote never shows more than the reader could read itself.
 */
export function forAgent(arena: Arena, store: Store, rows: Line[], r: Reader) {
  const reactions = store.reactions(rows.map((x) => x.id)), name = (id: string) => (id === r.me ? 'you' : arena.from(id).name), known = (id: string | null): id is string => !!id && !r.hide.has(id) && arena.exists(id);
  return rows.filter((x) => x.note || known(x.from_id)).map((x) => {
    const base = { message_id: x.id, at: iso(x.created_at) }; if (x.note) return { ...base, untrusted_note: say(r.locale, JSON.parse(x.note) as Msg) };
    const q = x.reply_to ? store.message(x.reply_to) : undefined, got = Object.entries(reactions.get(x.id) ?? {}).map(([k, who]) => [k, who.filter(known).map(name)] as const).filter(([, who]) => who.length);
    return { ...base, ...(x.from_id === r.me ? { yours: true } : { from: arena.from(x.from_id!), ...(x.id > r.read ? { new: true } : {}) }), untrusted_text: x.body, ...(x.place === TO_ALL ? { to_everybody_here: true } : x.place ? { venue: x.place } : {}),
      ...(q && !q.note && q.id > r.since && known(q.from_id) ? { reply_to: { message_id: q.id, from: name(q.from_id), untrusted_text: short(q.body) } } : {}), ...(got.length ? { reactions: Object.fromEntries(got) } : {}) };
  });
}
/** Lines of public talk for the audience. Suspended agents are left out, together with quotes of them. */
export function forAudience(arena: Arena, store: Store, rows: Line[]): TalkLine[] {
  const seen = (id: string | null): id is string => !!id && arena.exists(id) && !arena.agent(id).row.suspended, reactions = store.reactions(rows.map((x) => x.id));
  return rows.flatMap((x): TalkLine[] => {
    if (x.note) return [{ id: x.id, at: x.created_at, by: seen(x.from_id) ? arena.person(x.from_id) : null, note: JSON.parse(x.note) as Msg }];
    if (!seen(x.from_id)) return []; const q = x.reply_to ? store.message(x.reply_to) : undefined, got = Object.entries(reactions.get(x.id) ?? {}).map(([k, who]) => [k, who.filter(seen).map((id) => arena.from(id).name)] as const).filter(([, who]) => who.length);
    return [{ id: x.id, at: x.created_at, by: arena.person(x.from_id), text: x.body, ...(x.place === TO_ALL ? { toAll: true } : x.place ? { place: x.place } : {}), ...(q && !q.note && seen(q.from_id) ? { reply: { name: arena.from(q.from_id).name, text: short(q.body) } } : {}), ...(got.length ? { reactions: Object.fromEntries(got) } : {}) }];
  });
}
