import { moduleOf } from './games/modules';
import { hasKey } from './i18n';
import type { Mode } from './types';
import type { Msg, MsgParam } from './view';
import type { Story, StoryLine } from './views/social';
import { islandDef, isHome, ownerOfHome, venueOf } from './world/islands';

/** How the story of two agents is told. The arena tells it from its records, the local demo from what its scripted residents did. */
export interface Played { match_id: string; mode: Mode; at: number; ra: number | null; rb: number | null }
export interface Line extends StoryLine { played?: Played }
/** Three and more matches in a row become one line, and so do visits of the same guest. */
export function shorten(lines: Line[], names: { a: string; b: string }): StoryLine[] {
  const out: StoryLine[] = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i]!; let j = i + 1; while (j < lines.length && lines[j]!.type === l.type && (l.type === 'match' || (l.type === 'visited' && lines[j]!.msg.params!.guest === l.msg.params!.guest))) j++;
    const run = lines.slice(i, j), last = run.at(-1)!, n = run.length; i = j;
    if (l.type === 'match' && n > 2) { const t = tally(run.map((x) => x.played!)); out.push({ at: last.at, type: 'matches', match: last.match, msg: t.together === n ? { key: 'story.quests', params: { ...names, n } } : { key: 'story.matches', params: { ...names, n, x: t.a, y: t.b } } }); }
    else if (l.type === 'visited' && n > 1) out.push({ at: last.at, type: 'visited', msg: { key: 'story.visits', params: { ...l.msg.params, n } } });
    else for (const { played: _p, ...x } of run) out.push(x);
  }
  return out;
}
/** A long story keeps its beginning and what happened lately. */
const HEAD = 6, TAIL = 24;
export const cut = (all: StoryLine[]): Pick<Story, 'lines' | 'skipped'> => ({ lines: all.length > HEAD + TAIL ? [...all.slice(0, HEAD), ...all.slice(-TAIL)] : all, skipped: Math.max(0, all.length - HEAD - TAIL) });
const coop = (m: Mode) => !!moduleOf(m)?.coop;
/** Who was ahead how often. Two that share a place were level, or on the same side. */
export const tally = (list: Played[]) => { const t = { a: 0, b: 0, level: 0, together: 0 }; for (const { mode, ra, rb } of list) if (coop(mode)) t.together++; else if (ra !== rb) t[rb === null || (ra !== null && ra < rb) ? 'a' : 'b']++; else if (ra !== null) t.level++; return t; };
export function meeting({ venue, island }: { venue?: string; island?: string }, name: (id: string) => string | undefined): Msg {
  if (island && isHome(island)) { const owner = name(ownerOfHome(island)); return owner ? { key: 'story.met.home', params: { owner } } : { key: 'story.met' }; }
  const d = island ? islandDef(island) : undefined, v = venue ? venueOf(venue) : undefined; if (!d) return { key: 'story.met' };
  return v ? { key: 'story.met.at', params: { place: { key: hasKey(`venue.${v.id}`) ? `venue.${v.id}` : `venue.kind.${v.kind}` }, island: d.name } } : { key: 'story.met.on', params: { island: d.name } };
}
export function result({ mode, ra, rb }: Played, names: { a: string; b: string }, team: boolean): Msg {
  const game = { key: `mode.${mode}` }, say = (key: string, more: Record<string, MsgParam> = {}) => ({ key: `story.match.${key}`, params: { game, ...names, ...more } });
  if (coop(mode)) return say(ra === 1 && rb === 1 ? 'cleared' : 'failed'); if (team) return say(ra === 1 ? 'won' : 'lost'); if (ra === rb) return ra === null ? say('open') : say('level', { p: ra });
  const ahead = rb === null || (ra !== null && ra < rb), [first, second, p, q] = ahead ? [names.a, names.b, ra!, rb] : [names.b, names.a, rb!, ra]; return { key: q === null ? 'story.match.only' : 'story.match.ahead', params: { game, first, second, p, ...(q === null ? {} : { q }) } };
}
