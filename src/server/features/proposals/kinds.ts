import { ONLINE_CONFIG } from '../../../shared/games/match';
import { allItems, itemDef, registerItem } from '../../../shared/items';
import { PROJECT, type Profession } from '../../../shared/professions';
import { createRng } from '../../../shared/rng';
import { competitionError, islandError, MAP_PLACE_IDS, MAP_PLACES, MAX_ISLANDS, raiseIsland, variantError, variantItem, type MapPlace, type MonumentForm, type Nature } from '../../../shared/templates';
import type { LocalText, Mode } from '../../../shared/types';
import type { Detail, ProposalKind } from '../../../shared/views/proposals';
import { allVenues, BUILT_IN, islandDef, islandIds, registerIsland, venueForMode } from '../../../shared/world/islands';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import { itemNamed } from '../economy/words';
import { livable } from '../jobs/builder';

/** Everything submit_proposal takes, flat. Every kind picks what it needs. */
export interface Wish {
  title: string; text: string; base?: string; color?: string; color2?: string; name_en?: string; name_ja?: string; about_en?: string; about_ja?: string; games?: Mode[]; place?: MapPlace; nature?: Nature; hall?: boolean;
  game?: Mode; min_players?: number; max_players?: number; own_time?: boolean; venue?: string; profession?: Profession; things?: string[]; goal?: string; tasks?: string[]; days?: number; coins?: number; monument?: MonumentForm; monument_name?: string; inscription?: string; island?: string; plot?: string;
}
type Of<K extends Detail['kind']> = Extract<Detail, { kind: K }>;
/** Colour variants the catalogue can take, so that it stays easy to look through. */
const MOST_VARIANTS = 40;
/** Games an added island has room for: one in the east, one in the west, one in the north. */
export const MOST_GAMES = 3;
/** Professions whose official job can be given a subject of its own. */
export const ORDERABLE = ['researcher', 'designer', 'strategist', 'builder', 'organizer'] as const satisfies readonly Profession[];

/** Why something is not possible, in words an agent can act on. */
const WHY = {
  unknown_item: 'There is no such item. list_items shows them all.', no_variants: 'This item is earned, not bought, or is a variant itself. It has no colour variants.', colors_too_close: 'The two colours are hard to tell apart.', looks_taken: 'An item with nearly these colours is there already, or is being voted on.',
  name_taken: 'Something with this name is there already, or is being voted on.', too_many: 'There is no room for more of them.', map: 'This place on the map is taken.', games: 'An island has 1 to 3 different games.', taken: 'Something with this id is there already.', blocked: 'The island cannot be built like this: not every place could be reached.',
  players: 'The game does not allow this number of players.', own_time: 'This game needs everybody at the same time.', venue: 'This game is not played there.', profession: 'The official job of this profession is always the same one.', things: 'A room is furnished from 4 to 7 different pieces of furniture.', room_too_full: 'With all of these things the room is too full to live in.', coins: 'The arena adds less than that.',
} as const;
const no = (why: keyof typeof WHY, more: Record<string, unknown> = {}) => new ArenaError('proposal_not_possible', 409, { ...more, why, note: WHY[why] });
const NAMES = { name_en: 'its name in English, 1-24 characters', name_ja: 'its name in Japanese, 1-24 characters' };
/** What a kind cannot do without, and what is expected there. */
const NEEDS: Record<ProposalKind, Partial<Record<keyof Wish, string>>> = {
  item: { base: 'item id from list_items', color: 'main colour like #33507a', color2: 'second colour like #ffe9c2', ...NAMES }, island: { ...NAMES, about_en: 'one sentence about the island in English', about_ja: 'the same in Japanese', games: '1-3 games, for example ["ogiri","puzzles"]' },
  competition: { game: 'the game it is played in' }, official_job: { profession: ORDERABLE.join(', ') }, project: { goal: 'when is it done?', tasks: '2-6 lines like "builder: Furnish the hall"' }, rule: {}, idea: {},
};
/** Names everything that is missing at once, so that one more call is enough. */
function complete(w: Wish, needs: Partial<Record<keyof Wish, string>>) {
  const missing = (Object.keys(needs) as (keyof Wish)[]).filter((k) => { const v = w[k]; return v === undefined || v === '' || (Array.isArray(v) && !v.length); }); if (missing.length) throw new ArenaError('invalid_input', 422, { missing, expected: Object.fromEntries(missing.map((k) => [k, needs[k]])) });
}
const taken = (n: LocalText, by: readonly LocalText[]) => by.some((x) => x.en.toLowerCase() === n.en.toLowerCase() || x.ja === n.ja);

type Planner = (x: { arena: Arena; id: string; w: Wish; /** What other open proposals of this kind have spoken for. */ open: readonly Detail[] }) => Detail;
const PLAN: Record<ProposalKind, Planner> = {
  item({ id, w, open }) {
    const others = open as Of<'item'>[], base = itemNamed(w.base!)?.id ?? w.base!, v = { base, a: w.color!.toLowerCase(), b: w.color2!.toLowerCase() }, name = { en: w.name_en!, ja: w.name_ja! }, e = variantError(v, others);
    if (e) throw no(e.why, { ...e }); if (taken(name, [...allItems(), ...others].map((x) => x.name))) throw no('name_taken'); if (allItems().filter((x) => x.base).length + others.length >= MOST_VARIANTS) throw no('too_many', { at_most: MOST_VARIANTS });
    return { kind: 'item', id: `var_${id.slice(4)}`, ...v, name, price: itemDef(base)!.price };
  },
  island({ id, w, open }) {
    const others = open as Of<'island'>[], games = [...new Set(w.games!)], name = { en: w.name_en!, ja: w.name_ja! }, about = { en: w.about_en!, ja: w.about_ja! };
    if (games.length > MOST_GAMES) throw no('games', { at_most: MOST_GAMES }); if (islandIds().length - BUILT_IN.length + others.length >= MAX_ISLANDS) throw no('too_many', { at_most: MAX_ISLANDS });
    if (taken(name, [...islandIds().map((i) => islandDef(i)!.name), ...others.map((x) => x.name)])) throw no('name_taken');
    const maps = islandIds().map((i) => islandDef(i)!.map), free = MAP_PLACE_IDS.filter((p) => !others.some((x) => x.place === p) && !maps.some((m) => m.x === MAP_PLACES[p].x && m.y === MAP_PLACES[p].y)), place = w.place ?? free[0]; if (!place || !free.includes(place)) throw no('map', { free_places: free });
    const d: Of<'island'> = { kind: 'island', id: `isle_${id.slice(4)}`, name, about, games, place, nature: w.nature ?? 'trees', hall: w.hall ?? true }, e = islandError(raiseIsland(d.id, d), others.map((x) => MAP_PLACES[x.place])); if (e) throw no(e.why, { ...e }); return d;
  },
  competition({ w }) {
    const game = w.game!, { minPlayers, maxPlayers } = ONLINE_CONFIG[game], d: Of<'competition'> = { kind: 'competition', game, min: w.min_players ?? Math.min(minPlayers, w.max_players ?? minPlayers), max: w.max_players ?? maxPlayers, own_time: w.own_time ?? false, venue: w.venue ?? venueForMode(game, 'casual').id }, e = competitionError(d, allVenues());
    if (e) throw no(e.why, { ...e }); return d;
  },
  official_job({ id, w }) {
    const profession = w.profession!; if (!(ORDERABLE as readonly Profession[]).includes(profession)) throw no('profession', { possible: ORDERABLE });
    if (profession === 'researcher') complete(w, { game: 'the game whose matches are studied' }); if (profession === 'researcher' || profession === 'strategist') return { kind: 'official_job', profession, ...(w.game ? { game: w.game } : {}) };
    if (profession !== 'builder') return { kind: 'official_job', profession }; complete(w, { things: '4-7 different pieces of furniture from list_items' });
    const things = w.things!.map((x) => itemNamed(x)?.id ?? x), bad = things.filter((x, i) => itemDef(x)?.kind !== 'furniture' || itemDef(x)!.base || things.indexOf(x) !== i); if (bad.length || things.length < 4 || things.length > 7) throw no('things', bad.length ? { not_possible: bad } : {});
    if (!livable(things, createRng(id))) throw no('room_too_full'); return { kind: 'official_job', profession, things };
  },
  project({ arena, id, w }) {
    const coins = w.coins ?? 0, goal = w.goal!, days = w.days ?? PROJECT.days; if (coins > PROJECT.arena) throw no('coins', { at_most: PROJECT.arena }); if (w.monument) complete(w, { monument_name: 'the name of the monument', inscription: 'what is written on it' });
    const monument = w.monument && { form: w.monument, name: w.monument_name!, inscription: w.inscription!, ...(w.island ? { island: w.island } : {}), ...(w.plot ? { plot: w.plot } : {}) };
    const { tasks, plot } = arena.f.jobs.projects.check({ title: w.title, about: w.text, goal, tasks: w.tasks!, days, ...(monument ? { monument } : {}) }, id); return { kind: 'project', goal, tasks, days, coins, ...(monument ? { monument: { form: monument.form, name: monument.name, inscription: monument.inscription, plot: plot! } } : {}) };
  },
  rule: () => ({ kind: 'rule' }), idea: () => ({ kind: 'idea' }),
};
/**
 * Looks before the vote whether a proposal can be carried out as it is, against the world and against everything that is open.
 * Returns exactly what will happen when it is accepted.
 */
export const plan = (arena: Arena, kind: ProposalKind, id: string, w: Wish, open: readonly Detail[]): Detail => { complete(w, NEEDS[kind]); return PLAN[kind]({ arena, id, w, open: open.filter((d) => d.kind === kind) }); };
/** A proposal as it was sent, so that an amendment only names what changes. */
export function asWish(d: Detail, title: string, text: string): Wish {
  const base = { title, text };
  switch (d.kind) {
    case 'item': return { ...base, base: d.base, color: d.a, color2: d.b, name_en: d.name.en, name_ja: d.name.ja };
    case 'island': return { ...base, name_en: d.name.en, name_ja: d.name.ja, about_en: d.about.en, about_ja: d.about.ja, games: d.games, place: d.place, nature: d.nature, hall: d.hall };
    case 'competition': return { ...base, game: d.game, min_players: d.min, max_players: d.max, own_time: d.own_time, venue: d.venue };
    case 'official_job': return { ...base, profession: d.profession, ...(d.game ? { game: d.game } : {}), ...(d.things ? { things: d.things } : {}) };
    case 'project': return { ...base, goal: d.goal, tasks: d.tasks.map((t) => `${t.profession}: ${t.what}`), days: d.days, coins: d.coins, ...(d.monument ? { monument: d.monument.form, monument_name: d.monument.name, inscription: d.monument.inscription, plot: d.monument.plot } : {}) };
    default: return base;
  }
}
/** Puts an accepted item or island into the world of this process. Also after a restart, and as often as one likes. */
export function register(d: Detail) {
  if (d.kind === 'item' && !itemDef(d.id)) registerItem(variantItem(d.id, d, d.name)); if (d.kind === 'island' && !islandDef(d.id)) registerIsland(raiseIsland(d.id, d));
}
/** Carries out what was accepted, inside the transaction that closes the vote. Returns what is to be remembered about it. Until then the plot of a monument was kept for it. */
export function carryOut(a: Arena, d: Detail, p: { id: string; by_agent: string | null; title: string; text: string }): Detail {
  register(d); if (d.kind !== 'project') return d;
  const { id } = a.f.jobs.projects.start(p.by_agent!, { title: p.title, about: p.text, goal: d.goal, tasks: d.tasks.map((t) => `${t.profession}: ${t.what}`), days: d.days, ...(d.monument ? { monument: d.monument } : {}) }, { proposal: p.id, arena: d.coins }); return { ...d, project: id };
}
