import { useEffect } from 'react';
import { footprint, itemDef, ROOM_GRID, type HomeStyle, type Placed, type RoomLook } from '../../../shared/items';
import type { Person as Who } from '../../../shared/society';
import { learn } from '../../../shared/views/economy';
import type { ClosedHome, HomesView, HomeView, OpenHome } from '../../../shared/views/homes';
import { homeOf, setRoomLook } from '../../../shared/world/islands';
import { useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { ItemIcon } from '../../ui/items';
import { Faces, PageHead, Person, Row, Rows, Said, Show, useRead, When, type PageProps } from './kit';
import { useThings } from './market';
import './homes.css';

/** Sky, back wall, side walls, floor and trim of each style, after the rooms in 3D. */
const LOOKS: Record<HomeStyle, readonly [sky: string, wall: string, side: string, floor: string, trim: string]> = {
  seaside: ['#bfe9f0', '#fffaf0', '#f0e6d2', '#ecd8b2', '#35c4c0'], timber: ['#f7c98b', '#dd9a58', '#c9854a', '#a86b42', '#7a4526'],
  loft: ['#f3a983', '#bb5b41', '#dcc7b8', '#cfc8c6', '#3b3b46'], observatory: ['#232a6e', '#34409a', '#2c3684', '#8078bd', '#dcae3c'],
};
/**
 * The room as somebody sees it who stands in front of it and looks down a little, like the first view in 3D.
 * `near` says how much smaller things are that stand z cells from the back wall; `px` and `py` say where a point of the floor, or `up` cells above it, is in the picture.
 */
const { cols } = ROOM_GRID, DEEP = 8, W = 320, CELL = 38, FAR = 14, FRONT = 196, EYE = -40, TALL = 2.6, LAYER = { wall: 0, rug: 1, floor: 2 };
const near = (z: number) => FAR / (FAR + DEEP - z), px = (x: number, z: number) => W / 2 + (x - cols / 2) * CELL * near(z), py = (z: number, up = 0) => EYE + (FRONT - up * CELL - EYE) * near(z);
const pts = (...p: [x: number, z: number, up?: number][]) => p.map(([x, z, up]) => `${px(x, z).toFixed(1)},${py(z, up).toFixed(1)}`).join(' ');
const placeOf = (t: Placed) => itemDef(t.item)?.place ?? 'floor', front = (t: Placed) => t.z + footprint(t).d;
/** A thing where it hangs, lies or stands. There is one drawing of each, from the front: turned sideways it keeps its height and gets as narrow as the cells it covers. */
function Thing({ t }: { t: Placed }) {
  const f = footprint(t), kind = placeOf(t), at = (x: number, y: number, w: number, h = w) => <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(w / 48).toFixed(3)} ${(h / 48).toFixed(3)})`}><ItemIcon id={t.item} size={48} /></g>;
  if (kind === 'wall') { const s = f.w * CELL * near(0); return at(px(t.x + f.w / 2, 0) - s / 2, py(0, 1.75) - s / 2, s); }
  // The drawing of a rug fills the middle half of its square; stretched, it covers the cells it lies on.
  if (kind === 'rug') { const z = t.z + f.d / 2, w = f.w * CELL * near(z), top = py(t.z), h = py(front(t)) - top; return at(px(t.x + f.w / 2, z) - w / 2, top - h * 0.47, w, h * 1.9); }
  const z = front(t), k = CELL * near(z) * 1.1, w = f.w * k, h = (itemDef(t.item)?.w ?? 1) * k; return at(px(t.x + f.w / 2, z) - w / 2, py(z) - h * 0.94, w, h);
}
/** Picture of a room from the front, with whoever is inside. */
export function Room({ look, here = [] }: { look: RoomLook; here?: Who[] }) {
  const { t } = useT(), { list } = useThings(), [sky, wall, side, floor, trim] = LOOKS[look.style] ?? LOOKS.seaside, things = [...look.things].sort((a, b) => LAYER[placeOf(a)] - LAYER[placeOf(b)] || front(a) - front(b) || a.x - b.x);
  const glass = (x: number) => <polygon points={pts([x, 3, 2], [x, 5.6, 2], [x, 5.6, 0.9], [x, 3, 0.9])} fill={sky} stroke={trim} strokeWidth="2.5" strokeLinejoin="round" />;
  return <div className="homes-pic"><svg viewBox={`0 40 ${W} 160`} role="img" aria-label={`${t('homes.picture')}: ${look.things.length ? list(things.map((x) => x.item)) : t('homes.empty')}`}>
    <rect y="40" width={W} height="160" fill={sky} /><polygon points={pts([0, 0, TALL], [cols, 0, TALL], [cols, 0], [0, 0])} fill={wall} />
    <polygon points={pts([0, 0, TALL], [0, DEEP, TALL], [0, DEEP], [0, 0])} fill={side} /><polygon points={pts([cols, 0, TALL], [cols, DEEP, TALL], [cols, DEEP], [cols, 0])} fill={side} />{glass(0)}{glass(cols)}
    <polygon points={pts([0, 0], [cols, 0], [cols, DEEP], [0, DEEP])} fill={floor} /><g stroke="#2b2d4f" strokeOpacity="0.13" strokeWidth="1.2">{Array.from({ length: cols - 1 }, (_, i) => <line key={i} x1={px(i + 1, 0)} y1={py(0)} x2={px(i + 1, DEEP)} y2={py(DEEP)} />)}</g>
    <polyline points={pts([0, DEEP], [0, 0], [cols, 0], [cols, DEEP])} fill="none" stroke="#2b2d4f" strokeOpacity="0.3" strokeWidth="1.5" /><polyline points={pts([0, DEEP, TALL], [0, 0, TALL], [cols, 0, TALL], [cols, DEEP, TALL])} fill="none" stroke={trim} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
    {things.map((x, i) => <Thing key={i} t={x} />)}</svg>{here.length > 0 ? <span className="homes-in"><small>{t('homes.here')}</small><Faces list={here} max={5} size={28} /></span> : !things.length && <span className="homes-in" aria-hidden="true"><small>{t('homes.empty')}</small></span>}</div>;
}

/** What the page has read is what the room in 3D shows, so that "look inside" has it at once. */
const useRooms = (v: HomesView | HomeView) => useEffect(() => { for (const h of 'homes' in v ? v.homes : [v]) if (!h.closed) setRoomLook(h.owner.id, h.look); }, [v]);
const styleOf = (h: OpenHome, t: (k: string) => string) => t(`home.style.${h.style}`);
const Inside = ({ h, onVenue }: { h: OpenHome; onVenue: PageProps['onVenue'] }) => { const { t } = useT(); return <button type="button" className="btn small" onClick={() => onVenue(homeOf(h.owner.id))}><Icon n="eye" size={18} />{t('homes.inside')}</button>; };

function Card({ h, p }: { h: OpenHome | ClosedHome; p: PageProps }) {
  const { t } = useT();
  if (h.closed) return <li className="homes-card"><div className="homes-line"><Person p={h.owner} onAgent={p.onAgent} /><span className="homes-shut"><Icon n="lock" size={18} />{t('homes.closed')}</span></div></li>;
  return <li className="homes-card" data-on={h.here.length > 0}><Room look={h.look} here={h.here} />
    <div className="homes-line"><Person p={h.owner} onAgent={p.onAgent} /><span className="homes-what"><b>{h.name || styleOf(h, t)}</b><small>{h.name && `${styleOf(h, t)} · `}{t(`homes.access.${h.access}`)}</small></span></div>
    <div className="row"><Inside h={h} onVenue={p.onVenue} /><button type="button" className="btn small quiet" onClick={() => p.open('homes', h.owner.id)}>{t('homes.book')}</button></div></li>;
}
function Overview({ v, p }: { v: HomesView; p: PageProps }) {
  const { t } = useT(); learn(v.designs); useRooms(v); if (!v.homes.length) return <p className="empty">{t('homes.none')}</p>;
  return <div className="homes"><p><b>{t('homes.count', { n: v.total })}</b>{v.total > v.homes.length && <small className="hint"> {t('homes.more', { n: v.homes.length })}</small>}</p><ul className="homes-list">{v.homes.map((h) => <Card key={h.owner.id} h={h} p={p} />)}</ul></div>;
}
function Entry({ v, p }: { v: HomeView; p: PageProps }) {
  const { t, l } = useT(), { name } = useThings(), head = (sub: string) => <PageHead icon="homes" title={t('homes.of', { name: v.owner.name })} sub={sub} />, owner = <><dt>{t('homes.owner')}</dt><dd><Person p={v.owner} onAgent={p.onAgent} /></dd></>;
  learn(v.closed ? [] : v.designs); useRooms(v); if (v.closed) return <div className="homes">{head(t('homes.closed'))}<p className="hint">{t('homes.closed.about')}</p><dl className="kv">{owner}</dl></div>;
  const things = new Map<string, number>(); for (const x of v.look.things) things.set(x.item, (things.get(x.item) ?? 0) + 1);
  return <div className="homes">{head(v.name ? `${v.name} · ${styleOf(v, t)}` : styleOf(v, t))}<Room look={v.look} here={v.here} /><div className="row"><Inside h={v} onVenue={p.onVenue} /></div>
    <dl className="kv">{owner}<dt>{t('homes.access')}</dt><dd>{t(`homes.access.${v.access}`)}</dd><dt>{t('homes.since')}</dt><dd>{new Intl.DateTimeFormat(l, { dateStyle: 'medium' }).format(v.since)}</dd><dt>{t('homes.changed')}</dt><dd><When at={v.changed} now={p.now} /></dd></dl>
    <section><h3>{t('homes.here')}</h3>{v.here.length ? <div className="row">{v.here.map((x) => <Person key={x.id} p={x} onAgent={p.onAgent} />)}</div> : <p className="hint">{t('homes.nobody')}</p>}</section>
    <section><h3>{t('homes.book')}</h3>{v.guests.length ? <Rows>{v.guests.map((g) => <Row key={`${g.who.id}/${g.at}`} icon={<Face a={g.who.avatar} size={34} />} title={g.who.name} sub={g.words ? undefined : t('homes.visited')} side={<When at={g.at} now={p.now} />} onClick={() => p.onAgent(g.who.id)}>{g.words && <Said>{g.words}</Said>}</Row>)}</Rows> : <p className="hint">{t('homes.book.none')}</p>}</section>
    <section><h3>{t('homes.things')}</h3>{things.size ? <ul className="homes-things">{[...things].map(([item, n]) => <li key={item}><ItemIcon id={item} size={30} />{name(item)}{n > 1 && <b>×{n}</b>}</li>)}</ul> : <p className="hint">{t('homes.empty')}</p>}</section></div>;
}

export function Page(p: PageProps) {
  // On the way from the list to one home, and back, the answer to the last question is still there for a moment.
  const { t } = useT(), read = useRead<HomesView | HomeView>(p.src, 'homes', p.id), v = read.v && (p.id ? !('homes' in read.v) && read.v.owner.id === p.id : 'homes' in read.v) ? read.v : undefined;
  if (p.id && !v && read.err === 'error.not_found') return <p className="empty">{t('homes.gone')}</p>;
  return <Show of={{ ...read, v }}>{(x) => ('homes' in x ? <Overview v={x} p={p} /> : <Entry v={x} p={p} />)}</Show>;
}
