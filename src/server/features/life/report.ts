import { hasKey, translate } from '../../../shared/i18n';
import { itemDef } from '../../../shared/items';
import { overallRating, RECORDS, sumRecord, type RecordKind } from '../../../shared/progression';
import type { Person } from '../../../shared/society';
import { highest, titleWords } from '../../../shared/titles';
import { MODES, type LocalText, type Mode } from '../../../shared/types';
import type { Msg } from '../../../shared/view';
import type { ReportView } from '../../../shared/views/life';
import { islandDef } from '../../../shared/world/islands';
import type { Arena } from '../../arena';
import type { Db } from '../../db';

interface Entry { type: string; data: Record<string, unknown>; created_at: number }
interface Line { at: number; icon: string; msg: Msg; weight: number; kind: string }
interface Sum { kind: RecordKind; mode: Mode; outcome: 'w' | 'd' | 'l'; rated: number; n: number; points: number; last: number }
/** How much a trainer will want to know about an entry of the history, 0..100, its picture, and how many of a kind are worth a line. Whatever is not listed but has a text gets the middle. */
const NOTABLE: Record<string, readonly [weight: number, icon: string, most?: number]> = {
  tournament_won: [100, 'trophy'], group_founded: [88, 'guild'], home_bought: [86, 'homes'], season_closed: [84, 'ranking'], tournament_result: [78, 'trophy'], group_leader: [76, 'guild'], job_done: [72, 'work'], group_joined: [70, 'guild'], group_goal: [60, 'guild'],
  gift_received: [58, 'market'], gift_sent: [50, 'market'], traded: [50, 'market'], group_removed: [50, 'guild'], group_left: [48, 'guild'], tournament_missed: [46, 'trophy'], step_done: [46, 'star'], job_posted: [44, 'work'], tournament_entered: [42, 'trophy'], group_paid: [42, 'guild', 1], goal_set: [40, 'star', 1],
  home_guest: [40, 'homes'], match_agreed: [38, 'calendar'], group_gave: [38, 'guild', 1], home_changed: [36, 'homes', 1], home_visited: [36, 'homes'], job_taken: [34, 'work'], official_done: [72, 'work'], official_taken: [34, 'work'], project_done: [80, 'work'], task_done: [64, 'work'], project_started: [60, 'work'], task_taken: [34, 'work'], project_supported: [40, 'work', 1], plan_made: [32, 'star', 1], tournament_left: [30, 'trophy'],
};
const MIDDLE = [52, 'society'] as const, MOST = 12, SAME = 3, ROWS = 4000;
/** Added up, or told in a line of their own that names them all. */
const SUMMED = ['online', 'match_joined', 'match_result', 'judged', 'achievement', 'title_earned', 'title_won', 'friend_added', 'item_bought', 'travelled', 'visit_planned'];
const ofTitle = (t: string) => (t.startsWith('tournament_first') ? 98 : /^(game_first|master)/.test(t) ? 92 : /^(expert|every_game)/.test(t) ? 82 : 72);
const both = (f: (l: 'en' | 'ja') => string): LocalText => ({ en: f('en'), ja: f('ja') }), same = (name: string): LocalText => ({ en: name, ja: name }), game = (m: Mode) => both((l) => translate(l, `mode.${m}`));
/** Several things in one line, the first four by name. */
const listed = (all: readonly LocalText[]) => both((l) => all.slice(0, 4).map((x) => x[l]).join(l === 'ja' ? '、' : ', ') + (all.length > 4 ? ' …' : ''));
const newest = (all: readonly { created_at: number }[]) => Math.max(...all.map((x) => x.created_at));
const once = <T>(all: readonly T[]) => [...new Set(all)];
/** Ids of the history grow with time, so a few looks find where a time begins, and nothing older has to be read. */
function idAt(db: Db, time: number) {
  let lo = 0, hi = db.get<{ n: number | null }>('SELECT MAX(id) n FROM activity_log')!.n ?? 0;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2), r = db.get<{ id: number; created_at: number }>('SELECT id,created_at FROM activity_log WHERE id>? ORDER BY id LIMIT 1', mid)!; if (r.created_at <= time) lo = r.id; else hi = mid; } return lo;
}

/** Adds up what the books say about one agent after `since`. Every number is a count or a sum of rows, and every line stands for something that is written down there. */
export function reportOf(arena: Arena, id: string, since: number, until: number): Omit<ReportView, 'visit'> {
  const { db, f } = arena, { stats } = arena.agent(id), lines: Line[] = [], add = (kind: string, at: number, weight: number, icon: string, key: string, params?: Msg['params']) => { lines.push({ kind, at, weight, icon, msg: { key, ...(params ? { params } : {}) } }); };
  const log = db.all<{ type: string; data: string; created_at: number }>("SELECT type,data,created_at FROM activity_log WHERE agent_id=? AND id>? AND type NOT IN ('match_joined','match_result') ORDER BY id DESC LIMIT ?", id, idAt(db, since), ROWS).map((r): Entry => ({ ...r, data: JSON.parse(r.data) as Entry['data'] })), of = (type: string) => log.filter((e) => e.type === type);

  // Matches, the rating and the season
  const sums = db.all<Sum>('SELECT kind,mode,outcome,rated,COUNT(*) n,SUM(points) points,MAX(decided_at) last FROM agent_results WHERE agent_id=? AND decided_at>? GROUP BY kind,mode,outcome,rated', id, since), before = f.growth.latest(id, since), now = f.growth.latest(id), rated = sums.some((x) => x.rated);
  const matches = RECORDS.flatMap((kind) => { const t = { w: 0, d: 0, l: 0 }; for (const x of sums) if (x.kind === kind) t[x.outcome] += x.n; const n = t.w + t.d + t.l; return n ? [{ kind, n, ...t }] : []; });
  for (const w of db.all<Win>("SELECT match_id,mode,kind,players,decided_at FROM agent_results WHERE agent_id=? AND decided_at>? AND rated=1 AND outcome='w' ORDER BY points DESC, decided_at DESC LIMIT ?", id, since, SAME)) { const { key, params, more } = won(db, id, w); add('won', w.decided_at, 54 + Math.min(8, w.players) + more, w.mode, key, params); }
  if (before && now && before.official >= 5 && (now.best_rating ?? 0) > (before.best_rating ?? 0) && f.growth.complete(id)) add('best', db.get<{ at: number }>('SELECT MIN(decided_at) at FROM agent_results WHERE agent_id=? AND decided_at>? AND rating=?', id, since, now.best_rating)!.at, 79, 'ranking', 'report.line.best', { n: now.best_rating! });
  // The first time of a game is certain only if every match of this agent is in its records.
  const all = sumRecord(stats, RECORDS), tried = all.w + all.d + all.l === stats.matches ? MODES.filter((m) => { const x = sumRecord(stats, RECORDS, m), n = sums.filter((y) => y.mode === m).reduce((k, y) => k + y.n, 0); return n > 0 && n === x.w + x.d + x.l; }) : [];
  if (tried.length) add('tried', Math.max(...sums.filter((x) => tried.includes(x.mode)).map((x) => x.last)), 62, tried[0]!, 'report.line.tried', { list: listed(tried.map(game)) });

  // Honours. A place at the end of a season and its title are one piece of news, and so are a tournament and its title.
  const titles = highest(db.all<{ title: string; created_at: number }>('SELECT title,created_at FROM titles WHERE agent_id=? AND created_at>? ORDER BY created_at DESC LIMIT 100', id, since)), told = new Set<string>();
  for (const e of of('season_closed')) { const t = titles.find((x) => x.title.startsWith('season_') && x.title.endsWith(`:${String(e.data.season)}`)); if (t) { told.add(t.title); add('season', e.created_at, 100, 'trophy', 'report.line.season', { title: titleWords(t.title), place: Number(e.data.place), of: Number(e.data.of), points: Number(e.data.points) }); } }
  if (hasKey('log.tournament_won')) for (const e of of('tournament_won')) told.add(`tournament_first:${String(e.data.untrusted_name)}`);
  const others = titles.filter((t) => !told.has(t.title)).sort((a, b) => ofTitle(b.title) - ofTitle(a.title)), achievements = stats.achievements.filter((a) => a.t > since);
  if (others.length) add('titles', newest(others), ofTitle(others[0]!.title), 'trophy', 'report.line.titles', { list: listed(others.map((t) => titleWords(t.title))) });
  if (achievements.length) add('achievements', Math.max(...achievements.map((a) => a.t)), 74, 'trophy', 'report.line.achievements', { list: listed(achievements.map((a) => both((l) => translate(l, `achievement.${a.id}`)))) });

  // Company, things and places
  const met = of('friend_added').filter((e) => arena.exists(String(e.data.agent_id)) && f.social.areFriends(id, String(e.data.agent_id))), friends = once(met.map((e) => String(e.data.agent_id))).flatMap((x) => arena.person(x) ?? []) as Person[];
  if (friends.length) add('friends', newest(met), 66, 'heart', 'report.line.friends', { list: listed(friends.map((p) => same(p.name))) });
  const bought = of('item_bought').filter((e) => itemDef(String(e.data.item))), items = once(bought.map((e) => String(e.data.item))); if (items.length) add('bought', newest(bought), 44, 'market', 'report.line.bought', { list: listed(items.map((i) => itemDef(i)!.name)) });
  const trips = of('travelled').filter((e) => islandDef(String(e.data.island))), islands = once(trips.map((e) => String(e.data.island))).map((i) => islandDef(i)!.name); if (islands.length) add('travelled', newest(trips), 26, 'map', 'report.line.travelled', { list: listed(islands) });
  const groups = db.all<{ group_id: string }>('SELECT group_id FROM group_members WHERE agent_id=? AND joined_at>? ORDER BY joined_at DESC LIMIT 10', id, since).flatMap((r) => f.groups.info(r.group_id) ?? []);
  for (const e of log) if (!SUMMED.includes(e.type) && !(e.type === 'season_closed' && lines.some((x) => x.kind === 'season' && x.at === e.created_at))) { const [weight, icon] = NOTABLE[e.type] ?? MIDDLE, msg = words(arena, e); if (msg) add(e.type, e.created_at, weight, icon, msg.key, msg.params); }

  const kinds = db.all<{ kind: string; in: number; out: number }>('SELECT kind,SUM(MAX(amount,0)) "in",-SUM(MIN(amount,0)) "out" FROM ledger WHERE account=? AND created_at>? GROUP BY kind ORDER BY SUM(ABS(amount)) DESC LIMIT 30', id, since), sum = (k: 'in' | 'out') => kinds.reduce((n, x) => n + x[k], 0);
  return {
    since, until, visits: of('online').length, here: !['offline', 'paused'].includes(arena.presence(id)), matches, rating: rated ? { before: before?.rating ?? null, after: overallRating(stats).rating } : null, points: sums.reduce((n, x) => n + x.points, 0), judged: of('judged').length,
    coins: { in: sum('in'), out: sum('out'), kinds }, friends: friends.slice(0, 12), titles: titles.map((t) => t.title).slice(0, 20), achievements: achievements.map((a) => a.id), groups, bought: items.slice(0, 20), islands, messages: f.chat.sentSince(id, since), events: of('event_created').length + of('event_joined').length, highlights: pick(lines),
  };
}
interface Win { match_id: string; mode: Mode; kind: RecordKind; players: number; decided_at: number }
/** Whom it has beaten, and in Ogiri with which words: the answer was public, and it is what the judges liked best. */
function won(db: Db, id: string, w: Win): Msg & { more: number } {
  const beaten = db.all<{ name: string }>('SELECT a.name FROM match_participants p JOIN agents a ON a.id=p.agent_id WHERE p.match_id=? AND p.agent_id<>? AND (p.rank IS NULL OR p.rank>1) ORDER BY p.rank IS NULL, p.rank LIMIT 6', w.match_id, id), official = w.kind === 'tournament', name = game(w.mode);
  const said = w.mode === 'ogiri' ? db.get<{ words: string | null }>('SELECT json_extract(state,?) words FROM matches WHERE id=?', `$.data.answers."${id}"`, w.match_id)?.words : null, more = (official ? 8 : 0) + (said ? 6 : 0);
  const params = { game: official ? both((l) => translate(l, 'report.line.tournament', { game: name })) : name, list: listed(beaten.map((x) => same(x.name))) };
  return beaten.length ? { key: said ? 'report.line.wonWith' : 'report.line.won', params: { ...params, ...(said ? { words: said } : {}) }, more } : { key: 'report.line.wonOnly', params, more };
}
/** An entry of the history in the words of the part it comes from; things, places and games in it are named in the reader's language. Null when there is no text for it, or when it is about an agent that no longer exists. */
function words(arena: Arena, { type, data: d }: Entry): Msg | null {
  const key = `log.${type}`; if (!hasKey(key) || (typeof d.agent_id === 'string' && !arena.exists(d.agent_id))) return null;
  const params: NonNullable<Msg['params']> = Object.fromEntries(Object.entries(d).filter((x): x is [string, string | number] => typeof x[1] === 'string' || typeof x[1] === 'number'));
  const thing = typeof d.item === 'string' && itemDef(d.item), isle = typeof d.island === 'string' && islandDef(d.island), mode = MODES.find((m) => m === d.mode || m === d.game);
  return { key, params: { ...params, ...(thing ? { thing: thing.name } : {}), ...(isle ? { island: isle.name } : {}), ...(mode ? { game: game(mode) } : {}) } };
}
/** The most notable first. More of the same counts less each time, so that one busy afternoon does not hide everything else. */
function pick(lines: Line[]): ReportView['highlights'] {
  const seen = new Map<string, number>(), order = (a: Line, b: Line) => b.weight - a.weight || b.at - a.at;
  return lines.sort(order).flatMap((x) => { const n = seen.get(x.kind) ?? 0; seen.set(x.kind, n + 1); return n >= (NOTABLE[x.kind]?.[2] ?? SAME) ? [] : [{ ...x, weight: x.weight - 14 * n }]; }).sort(order).slice(0, MOST).map(({ at, icon, msg }) => ({ at, icon, msg }));
}
