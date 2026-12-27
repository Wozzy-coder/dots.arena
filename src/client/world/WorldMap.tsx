import type { JSX } from 'react';
import type { WorldSnapshot } from '../../shared/view';
import type { EventsView } from '../../shared/views/events';
import type { AgentTies } from '../../shared/views/social';
import { islandDef, islandIds, venueOf } from '../../shared/world/islands';
import type { IslandDef, IslandId, VenueId } from '../../shared/world/terrain';
import { onAir } from '../scene/display';
import type { WorldSource } from '../source';
import { hasKey, useT } from '../store';
import { Modal } from '../ui/bits';
import { Face, Icon } from '../ui/icons';
import { DOT, listOf, useRead, useTimes } from './society/kit';
import './WorldMap.css';

const Tree = ({ x, y, c = '#5fae72', s = 1 }: { x: number; y: number; c?: string; s?: number }) => <><path d={`M${x} ${y}v${-7 * s}`} stroke="#8a5f43" strokeWidth={2 * s} /><circle cx={x} cy={y - 10 * s} r={5.5 * s} fill={c} /></>;
/** A small drawing of each kind of island. Decoration only; name and numbers stand next to it as text. */
const PICTURES: Record<string, JSX.Element> = {
  central: <><path d="M8 66c4-20 30-32 66-32s66 12 70 32c-6 14-34 22-70 22S14 80 8 66z" fill="#f8e4b8" /><path d="M20 63c6-15 26-22 54-22s50 7 58 22c-8 11-30 17-58 17s-46-6-54-17z" fill="#a5d88a" /><path d="M28 60c2-13 8-20 13-20s11 7 13 20z" fill="#ff7f6b" /><path d="M34 60c0-10 4-15 7-15s7 5 7 15z" fill="#ffb3c1" /><ellipse cx="76" cy="66" rx="12" ry="4.5" fill="#fff1d8" /><path d="M76 65V52m0 0c-5-6-9-2-9 2m9-2c5-6 9-2 9 2" stroke="#35c4c0" strokeWidth="2.4" fill="none" strokeLinecap="round" /><ellipse cx="108" cy="62" rx="16" ry="6" fill="none" stroke="#eab38c" strokeWidth="4" /><Tree x={64} y={52} /><Tree x={94} y={54} c="#82cc7c" /><Tree x={58} y={76} c="#82cc7c" /></>,
  kingdom: <><path d="M8 68c4-20 30-30 66-30s66 10 70 30c-6 13-34 20-70 20S14 81 8 68z" fill="#d9c49a" /><path d="M20 65c6-14 26-21 54-21s50 7 58 21c-8 11-30 16-58 16s-46-5-54-16z" fill="#8fae6a" /><path d="M58 62V30h6v5h6v-5h8v5h6v-5h6v32z" fill="#cbbfa8" /><path d="M50 62V24l6-9 6 9v38zM86 62V24l6-9 6 9v38z" fill="#b8a98f" /><path d="M50 24l6-10 6 10zM86 24l6-10 6 10z" fill="#a8402f" /><path d="M70 62V52a4.500 4.500 0 0 1 9 0v10z" fill="#5b4330" /><path d="M110 66v-9l8-6 8 6v9z" fill="#e9dcc2" /><path d="M107 58l11-9 11 9z" fill="#a8402f" /><Tree x={34} y={66} c="#4a7a52" /><Tree x={42} y={74} c="#5f8f4a" /><Tree x={104} y={76} c="#4a7a52" /></>,
  battle: <><path d="M8 68c4-18 30-28 66-28s66 10 70 28c-6 13-34 20-70 20S14 81 8 68z" fill="#5b6191" /><path d="M18 65c6-13 26-20 56-20s52 7 60 20c-8 11-32 16-60 16s-48-5-56-16z" fill="#2f3459" /><path d="M34 64V30h13v34zM50 64V18h11v46zM96 64V24h12v40zM112 64V36h12v28z" fill="#6c74b8" /><path d="M36 35h9M36 41h9M52 24h7M52 31h7M98 30h8M98 37h8M114 42h8M114 48h8" stroke="#38e1d6" strokeWidth="2" /><path d="M66 66l12-8 14 8-13 8z" fill="#ff4f8b" /><path d="M72 66l6.500-4 7.5 4-7 4z" fill="#ffe14d" /><path d="M22 72c24 9 80 9 104 0" stroke="#38e1d6" strokeWidth="2" fill="none" /></>,
  discovery: <><path d="M8 68c4-18 30-28 66-28s66 10 70 28c-6 13-34 20-70 20S14 81 8 68z" fill="#efe9da" /><path d="M20 65c6-13 26-20 54-20s50 7 58 20c-8 11-30 16-58 16s-46-5-54-16z" fill="#b7dcb0" /><path d="M34 63a16 16 0 0 1 32 0z" fill="#ffffff" /><path d="M42 63a9 16 0 0 1 16 0M50 47v16" stroke="#9cc3e6" strokeWidth="1.8" fill="none" /><path d="M100 62l4-32h6l4 32z" fill="#dfe6f2" /><circle cx="107" cy="25" r="8" fill="#3f7fe0" /><circle cx="107" cy="25" r="3" fill="#cfe6ff" /><path d="M72 74h22v-10H72zM76 74v-6h14M83 68v3" stroke="#4c9a72" strokeWidth="2.6" fill="none" /><path d="M120 66l5-9 5 9z" fill="#5fae72" /><path d="M24 68l4-8 4 8z" fill="#5fae72" /></>,
};
const Extra = () => <><path d="M8 68c4-18 30-28 66-28s66 10 70 28c-6 13-34 20-70 20S14 81 8 68z" fill="#f3dcb4" /><path d="M20 65c6-13 26-20 54-20s50 7 58 20c-8 11-30 16-58 16s-46-5-54-16z" fill="#93c98a" /><Tree x={48} y={62} /><Tree x={100} y={64} c="#82cc7c" /><path d="M66 64V50l9-7 9 7v14z" fill="#fff1d8" /><path d="M62 51l13-11 13 11z" fill="#35c4c0" /></>;
export const nameOf = (t: (k: string) => string, l: 'ja' | 'en', def: IslandDef | undefined) => (def ? (hasKey(`island.${def.id}`) ? t(`island.${def.id}`) : def.name[l]) : t('island.home'));

/** The whole world at a glance: who is where and what is being played on the map, and under it what is about to begin and where the friends of the visitor's agent are. Looking somewhere else changes nothing in the world. */
export function WorldMap({ src, snap, island, stars, auto, onAuto, onPick, onEvent, onClose }: { src: WorldSource; snap: WorldSnapshot; island: IslandId; stars: string[]; auto: boolean; onAuto: (on: boolean) => void; onPick: (id: IslandId) => void; /** to the place of an event */ onEvent: (id: VenueId) => void; onClose: () => void }) {
  const { t, l } = useT(), now = src.kind === 'local' ? Date.now() : src.clock(), { at, time } = useTimes(now), defs = islandIds().map((id) => islandDef(id)!), home = defs[0]!, events = useRead<EventsView>(src, 'events', undefined, undefined, 30_000).v, dear = snap.agents.find((a) => a.id === stars[0]), ties = useRead<AgentTies>(src, 'social', stars[0] ?? '-', undefined, 60_000).v;
  const friends = new Set(ties?.ties?.filter((x) => x.bonds.some((b) => b.kind === 'friends' || b.kind === 'partner')).map((x) => x.other.id)), rank = (id: string) => (stars.includes(id) ? 2 : Number(friends.has(id)));
  const card = (d: IslandDef) => {
    const here = snap.agents.filter((a) => a.island === d.id), games = snap.matches.filter((m) => onAir(m) && venueOf(m.venue)?.island === d.id), faces = [...here].sort((a, b) => rank(b.id) - rank(a.id));
    return <li key={d.id} style={{ left: `${d.map.x}%`, top: `${d.map.y}%` }}><button type="button" className="isle" data-island={d.id} aria-current={island === d.id} aria-label={t(island === d.id ? 'map.watching' : 'map.watch', { island: nameOf(t, l, d) })} onClick={() => onPick(d.id)}>
      <svg viewBox="0 0 152 92" aria-hidden="true">{PICTURES[d.theme] ?? <Extra />}</svg><b>{nameOf(t, l, d)}</b><span className="isle-facts"><span>{t('map.here', { n: here.length })}</span>{games.length > 0 && <span className="isle-live">{t('map.games', { n: games.length })}</span>}</span><span className="stack">{faces.slice(0, 5).map((a) => <Face key={a.id} a={a.avatar} size={24} />)}</span></button></li>;
  };
  // Titles and names need more room than the map of a phone has, so they stand under it.
  const news = defs.flatMap((d) => {
    const on = events?.now.find((e) => e.island === d.id), next = on ?? events?.soon.find((e) => e.island === d.id && e.startsAt - now < 86_400_000), near = snap.agents.filter((a) => a.island === d.id && friends.has(a.id)), line = (icon: string, title: string, to: () => void, ...facts: string[]) => <li key={`${d.id}/${icon}`}><button type="button" onClick={to}><Icon n={icon} size={20} /><span><b>{title}</b><small>{[nameOf(t, l, d), ...facts].join(DOT)}</small></span></button></li>;
    return [next && line('calendar', next.title, () => onEvent(next.venue), t(`venue.${next.venue}`), on ? `${t('map.eventNow')}, ${t('events.until', { time: time(on.endsAt) })}` : t('map.eventAt', { time: at(next.startsAt) })), dear && near.length > 0 && line('heart', t('map.friends', { name: dear.name, list: listOf(l, near.slice(0, 3).map((a) => a.name)) }), () => onPick(d.id))].filter(Boolean);
  });
  return <Modal title={t('map.title')} onClose={onClose}><div className="worldmap"><svg className="routes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{defs.slice(1).map((d) => <path key={d.id} d={`M${home.map.x} ${home.map.y} Q ${(home.map.x + d.map.x) / 2 + 6} ${(home.map.y + d.map.y) / 2 - 5} ${d.map.x} ${d.map.y}`} vectorEffect="non-scaling-stroke" />)}</svg><ul>{defs.map(card)}</ul></div>
    {news.length > 0 && <ul className="map-news">{news}</ul>}
    <label className="switch"><input type="checkbox" role="switch" checked={auto} onChange={(e) => onAuto(e.target.checked)} /><span>{t('map.auto')}<small>{t('map.autoHint')}</small></span></label><p className="hint"><Icon n="eye" size={16} /> {t('map.note')}</p></Modal>;
}
