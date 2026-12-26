import { homeOf, isHome, islandDef } from '../world/islands';
import type { Digest, Person } from '../society';
import type { Msg } from '../view';
import type { ChatOverview, Talk, TalkInfo, TalkLine } from '../views/chat';
import type { MarketView } from '../views/economy';
import type { HomesView, HomeView, OpenHome, RoomView } from '../views/homes';
import type { IslandId } from '../world/terrain';
import { SIM_HOMES } from './homes';
import type { LocalSimulation, Said } from './simulation';

/**
 * The pages about life beside the games, for the local demo: the same shapes the server answers with, filled only from what the scripted residents have done in this browser.
 * What they do not do (teams, guilds, tournaments, jobs, votes) has no page here. Nothing of it ever reaches the online world.
 */
export function localView(sim: LocalSimulation, say: (m: Msg) => string, feature: string, id?: string, q: Record<string, string> = {}, now = Date.now()): unknown {
  const at = (t: number) => now - (sim.time - t), who = (x: string): Person | null => { const p = sim.agents.get(x)?.persona; return p ? { id: x, name: p.name, avatar: p.avatar } : null; }, one = (x: string) => who(x) ?? [];
  const line = (x: Said): TalkLine => ({ id: x.id, at: at(x.t), by: who(x.by), text: say(x.msg), ...(x.venue ? { place: x.venue } : {}) });
  const said = (island: IslandId) => sim.talk.filter((x) => x.island === island), islands = [...new Set(sim.talk.map((x) => x.island))].filter((x) => !isHome(x));
  const talk = (island: IslandId): TalkInfo => { const l = said(island); return { id: `isl_${island}`, kind: 'island', island, last: l.length ? line(l.at(-1)!) : null, voices: [...new Set(l.map((x) => x.by).reverse())].slice(0, 5).flatMap(one), today: l.length }; };
  const home = (owner: string): OpenHome | null => { const p = who(owner), look = SIM_HOMES[owner]; return p && look ? { owner: p, closed: false, name: '', style: look.style, access: 'friends', look, here: [...sim.agents.keys()].filter((x) => sim.world.bodies.get(x)?.island === homeOf(owner)).flatMap(one), changed: at(0) } : null; }, homes = Object.keys(SIM_HOMES).flatMap((o) => home(o) ?? []);

  if (feature === 'chat') {
    if (id === undefined) return { talks: islands.map(talk).sort((a, b) => b.last!.at - a.last!.at) } satisfies ChatOverview;
    const island = islands.find((x) => `isl_${x}` === id); return island ? { ...talk(island), lines: said(island).slice(-40).map(line), more: false } satisfies Talk : null;
  }
  if (feature === 'homes') {
    if (id === undefined) return { total: homes.length, homes: homes.sort((a, b) => b.here.length - a.here.length), designs: [] } satisfies HomesView; const h = home(id); if (!h) return null;
    if (q.look) return { look: h.look, designs: [] } satisfies RoomView;
    const guests = [...sim.shared].filter(([k]) => k.split('~').includes(id)).flatMap(([, l]) => l.filter((x) => x.type === 'visited' && x.by !== id)).sort((a, b) => b.t - a.t).slice(0, 12).flatMap((x) => { const p = who(x.by!); return p ? [{ who: p, at: at(x.t) }] : []; });
    return { ...h, since: at(0), guests, designs: [] } satisfies HomeView;
  }
  if (feature === 'economy' && id === undefined) return { designs: [], popular: [], lately: [] } satisfies MarketView;
  if (feature === 'digest') {
    const top = islands.map((x) => ({ x, n: said(x).length })).sort((a, b) => b.n - a.n)[0];
    return { ...(top ? { chat: { key: 'chat.digest', params: { n: sim.talk.length, where: islandDef(top.x)!.name } } } : {}), ...(homes.length ? { homes: { key: 'digest.homes', params: { n: homes.length } } } : {}) } satisfies Digest;
  }
  return null;
}
