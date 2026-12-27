import { homeOf, isHome, islandDef } from '../world/islands';
import type { Digest, PageId, Person } from '../society';
import { cut, meeting, result, shorten, tally, type Line, type Played } from '../story';
import { closeness, storyId, type Moment } from '../ties';
import type { Mode } from '../types';
import type { Msg } from '../view';
import type { ChatOverview, Talk, TalkInfo, TalkLine } from '../views/chat';
import type { MarketView } from '../views/economy';
import type { HomesView, HomeView, OpenHome, RoomView } from '../views/homes';
import type { AgentTies, Bond, Network, Story, Tie } from '../views/social';
import type { IslandId } from '../world/terrain';
import { SIM_HOMES } from './homes';
import type { LocalSimulation, Said, Shared } from './simulation';

/** The pages the residents of the local demo fill. */
export const DEMO_PAGES: readonly PageId[] = ['chat', 'ties', 'homes', 'market'];
/**
 * The pages about life beside the games, for the local demo: the same shapes the server answers with, filled only from what the scripted residents have done in this browser.
 * What they do not do (teams, guilds, tournaments, jobs, votes) has no page here. Nothing of it ever reaches the online world.
 */
export function localView(sim: LocalSimulation, say: (m: Msg) => string, feature: string, id?: string, q: Record<string, string> = {}, now = Date.now()): unknown {
  const at = (t: number) => now - (sim.time - t), who = (x: string): Person | null => { const p = sim.agents.get(x)?.persona; return p ? { id: x, name: p.name, avatar: p.avatar } : null; }, one = (x: string) => who(x) ?? [];
  const line = (x: Said): TalkLine => ({ id: x.id, at: at(x.t), by: who(x.by), text: say(x.msg), ...(x.venue ? { place: x.venue } : {}) });
  const said = (island: IslandId) => sim.talk.filter((x) => x.island === island), islands = [...new Set(sim.talk.map((x) => x.island))].filter((x) => !isHome(x));
  const talk = (island: IslandId): TalkInfo => { const l = said(island); return { id: `island:${island}`, kind: 'island', island, last: l.length ? line(l.at(-1)!) : null, voices: [...new Set(l.map((x) => x.by).reverse())].slice(0, 5).flatMap(one), today: l.length }; };
  const home = (owner: string): OpenHome | null => { const p = who(owner), look = SIM_HOMES[owner]; return p && look ? { owner: p, closed: false, name: '', style: look.style, access: 'friends', look, here: [...sim.agents.keys()].filter((x) => sim.world.bodies.get(x)?.island === homeOf(owner)).flatMap(one), changed: at(0) } : null; }, homes = Object.keys(SIM_HOMES).flatMap((o) => home(o) ?? []);

  if (feature === 'chat') {
    if (id === undefined) return { talks: islands.map(talk).sort((a, b) => b.last!.at - a.last!.at) } satisfies ChatOverview;
    const island = islands.find((x) => `island:${x}` === id); return island ? { ...talk(island), lines: said(island).slice(-40).map(line), more: false } satisfies Talk : null;
  }
  if (feature === 'homes') {
    if (id === undefined) return { total: homes.length, homes: homes.sort((a, b) => b.here.length - a.here.length), designs: [] } satisfies HomesView; const h = home(id); if (!h) return null;
    if (q.look) return { look: h.look, designs: [] } satisfies RoomView;
    const guests = [...sim.shared].filter(([k]) => k.split('~').includes(id)).flatMap(([, l]) => l.filter((x) => x.type === 'visited' && x.by !== id)).sort((a, b) => b.t - a.t).slice(0, 12).flatMap((x) => { const p = who(x.by!); return p ? [{ who: p, at: at(x.t) }] : []; });
    return { ...h, since: at(0), guests, designs: [] } satisfies HomeView;
  }
  if (feature === 'social') {
    // Friends call each other so after a few talks; residents have no closer ties. Closeness follows the same formula as online.
    const key = (a: string, b: string) => storyId(a, b), had = (a: string, b: string) => sim.shared.get(key(a, b)) ?? [], bonds = (l: Shared[]): Bond[] => l.flatMap((x) => (x.type === 'friends' ? [{ kind: 'friends' as const, since: at(x.t) }] : []));
    const level = (a: string, l: Shared[]) => closeness(l.map((x): Moment => ({ type: x.type, at: at(x.t), ...(x.by ? { by: x.by } : {}) })), a, now).level, all = [...sim.agents.keys()];
    const of = (x: string): AgentTies | null => {
      const me = who(x); if (!me) return null; const others = all.filter((o) => o !== x).map((o) => ({ o, l: had(x, o) })), games = (l: Shared[]) => l.filter((y) => y.type === 'match').length;
      const ties = others.flatMap(({ o, l }): Tie[] => { const other = who(o), b = bonds(l); return other && b.length ? [{ id: key(x, o), other, here: true, bonds: b, level: level(x, l) }] : []; }).sort((p, z) => z.level - p.level || p.bonds[0]!.since - z.bonds[0]!.since);
      return { of: me, ties, followers: 0, often: others.filter(({ l }) => games(l) >= 3).sort((p, z) => games(z.l) - games(p.l)).slice(0, 5).flatMap(({ o, l }) => { const other = who(o); return other ? [{ id: key(x, o), other, matches: games(l) }] : []; }) };
    };
    if (id === undefined) {
      const people = all.flatMap((x) => { const p = of(x); return p ? [{ who: p.of, ties: p.ties.length }] : []; }).sort((a, b) => b.ties - a.ties), centre = of(q.of ?? '') ?? (people[0]?.ties ? of(people[0].who.id) : null), around = centre?.ties.map((x) => x.other.id) ?? [];
      const latest = [...sim.shared].flatMap(([k, l]) => l.filter((x) => x.type === 'friends').map((x) => { const [a, b] = k.split('~').flatMap(one); return a && b ? [{ at: at(x.t), id: k, msg: { key: 'story.friends', params: { a: a.name, b: b.name } }, who: [a, b] }] : []; })).flat().sort((a, b) => b.at - a.at).slice(0, 8);
      return { centre, links: around.flatMap((x, i) => around.slice(i + 1).filter((y) => bonds(had(x, y)).length).map((y): [string, string] => [x, y])), people, latest } satisfies Network;
    }
    const [x, y] = id.split('~'); if (y === undefined) return of(id); const l = had(x!, y), a = who(x!), b = who(y); if (!a || !b || !l.length) return null;
    const names = { a: a.name, b: b.name }, played: Played[] = [], lines = l.flatMap((m): Line[] => {
      if (m.type === 'met') return [{ at: at(m.t), type: 'met', msg: meeting(m.at ?? {}, (o) => who(o)?.name) }]; if (m.type === 'friends') return [{ at: at(m.t), type: 'friends', msg: { key: 'story.friends', params: names } }];
      if (m.type === 'visited') return [{ at: at(m.t), type: 'visited', msg: { key: 'story.visited', params: m.by === a.id ? { guest: a.name, host: b.name } : { guest: b.name, host: a.name } } }]; if (m.type !== 'match') return [];
      const p: Played = { match_id: m.match!, mode: m.mode!, at: at(m.t), ra: m.places![0], rb: m.places![1] }; played.push(p); return [{ at: p.at, type: 'match', match: p.match_id, played: p, msg: result(p, names, !!m.team) }];
    }), words = l.find((m) => m.type === 'wrote'), games = new Map<Mode, number>(); for (const p of played) games.set(p.mode, (games.get(p.mode) ?? 0) + 1);
    if (words) lines.splice(1, 0, { at: at(words.t), type: 'words', msg: { key: 'story.words', params: names } });
    return { id, a, b, level: level(a.id, l), bonds: bonds(l), met: l.filter((m) => m.type === 'greeted').length / 2, matches: { n: played.length, ...tally(played), games: [...games].map(([mode, n]) => ({ mode, n })).sort((p, z) => z.n - p.n).slice(0, 4) }, ...cut(shorten(lines.sort((p, z) => p.at - z.at), names)), curve: [] } satisfies Story;
  }
  if (feature === 'economy' && id === undefined) return { designs: [], popular: [], lately: [] } satisfies MarketView;
  if (feature === 'digest') {
    const top = islands.map((x) => ({ x, n: said(x).length })).sort((a, b) => b.n - a.n)[0];
    const last = [...sim.shared].flatMap(([k, l]) => l.filter((x) => x.type === 'friends').map((x) => ({ k, t: x.t }))).sort((a, b) => b.t - a.t)[0], pair = last?.k.split('~').flatMap(one), ties = pair?.[1] ? { key: 'story.friends', params: { a: pair[0]!.name, b: pair[1].name } } : null;
    return { ...(top ? { chat: { key: 'chat.digest', params: { n: sim.talk.length, where: islandDef(top.x)!.name } } } : {}), ...(ties ? { ties } : {}), ...(homes.length ? { homes: { key: 'digest.homes', params: { n: homes.length } } } : {}) } satisfies Digest;
  }
  return null;
}
