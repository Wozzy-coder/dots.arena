/** Ties: one agent in the middle with those it is close to, and the story of two agents. Whoever stands around can be put in the middle, so the picture never becomes a tangle. */
import { useState } from 'react';
import type { TieKind } from '../../../shared/ties';
import type { AgentTies, Bond, Network, Story, StoryLine, Tie } from '../../../shared/views/social';
import { favCell, useCell, useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { DOT, Faces, listOf, PageHead, Person, Row, Rows, Show, useRead, useTimes, When, type PageProps } from './kit';
import './ties.css';

type Kind = Bond['kind'];
const KINDS: readonly Kind[] = ['friends', 'rival', 'mentor', 'partner'], AROUND = 8, LATEST = 5;
/** What the other one is for `me`: a mentor and its learner are not the same to each other. */
const roleOf = (b: Bond, me: string) => (b.kind === 'mentor' ? (b.learner === me ? 'mentor' : 'learner') : b.kind);
const isPartner = (b: Bond) => b.kind === 'partner';
/** Closeness as five marks, with the number in words for everybody who cannot see them. */
export function Pips({ n }: { n: number }) { const { t } = useT(); return <span className="ties-pips" role="img" aria-label={t('ties.closeness', { n })}>{[1, 2, 3, 4, 5].map((i) => <i key={i} data-on={i <= n} />)}</span>; }
/** What holds between an agent and another, in words. */
export function Bonds({ bonds, me }: { bonds: Bond[]; me: string }) { const { t } = useT(); return <span className="ties-bonds">{bonds.map((b) => <span key={b.kind} data-kind={b.kind}>{t(`ties.kind.${roleOf(b, me)}`)}</span>)}</span>; }
/** One tie of an agent. The row leads to the story of the two. */
export function TieRow({ tie, me, open }: { tie: Tie; me: string; open: PageProps['open'] }) {
  const { t } = useT();
  return <Row icon={<Face a={tie.other.avatar} size={36} />} title={tie.other.name} sub={<Bonds bonds={tie.bonds} me={me} />} side={<><Pips n={tie.level} />{tie.here && <small>{t('ties.here')}</small>}</>} onClick={() => open('ties', tie.id)} />;
}
export const PartnerNote = ({ bonds }: { bonds: Bond[] }) => { const { t } = useT(); return bonds.some(isPartner) ? <p className="hint">{t('ties.partner.note')}</p> : null; };
const Sample = ({ kind }: { kind: Kind | 'link' }) => <svg className="ties-sample" width="26" height="10" viewBox="0 0 8.6 3.3" aria-hidden="true"><line x1="0.8" y1="1.65" x2="7.8" y2="1.65" data-kind={kind} /></svg>;

/**
 * The agent in the middle and up to eight around it, the closest first and nearest. Every tie is a line of its own kind; faint lines join those around who are friends with each other.
 * The picture is a square of 100 units, whatever its size on the screen. Names stand on the outer side of the faces, away from the lines.
 */
function Picture({ c, links, pick, onAgent }: { c: AgentTies; links: Network['links']; pick: (id: string) => void; onAgent: (id: string) => void }) {
  const { t, l } = useT(), near = c.ties.slice(0, AROUND), me = c.of.id, kinds = KINDS.filter((k) => near.some((x) => x.bonds.some((b) => b.kind === k)));
  const at = new Map(near.map((x, i) => { const a = (i / near.length) * 2 * Math.PI - Math.PI / 2, r = 36 - 2.6 * x.level; return [x.other.id, { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) }]; }));
  const between = links.flatMap(([p, q]) => { const a = at.get(p), b = at.get(q); return a && b ? [{ key: `${p}~${q}`, a, b }] : []; });
  return <div className="ties-map">
    <div className="ties-pic" role="group" aria-label={t('ties.picture', { name: c.of.name })}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {between.map(({ key, a, b }) => <line key={key} data-kind="link" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
        {near.flatMap((x) => { const p = at.get(x.other.id)!, dx = p.x - 50, dy = p.y - 50, len = Math.hypot(dx, dy); return x.bonds.map((b, k) => { const off = (k - (x.bonds.length - 1) / 2) * 2.3, ox = (-dy / len) * off, oy = (dx / len) * off; return <line key={`${x.id}/${b.kind}`} data-kind={b.kind} x1={50 + ox} y1={50 + oy} x2={p.x + ox} y2={p.y + oy} />; }); })}
      </svg>
      <button type="button" className="ties-node" data-mid="true" style={{ left: '50%', top: '50%' }} onClick={() => onAgent(me)}><Face a={c.of.avatar} size={56} /><b>{c.of.name}</b></button>
      {near.map((x) => { const p = at.get(x.other.id)!; return <button key={x.id} type="button" className="ties-node" data-up={p.y < 49} style={{ left: `${p.x}%`, top: `${p.y}%` }} aria-label={`${x.other.name}: ${listOf(l, x.bonds.map((b) => t(`ties.kind.${roleOf(b, me)}`)))}`} onClick={() => pick(x.other.id)}><Face a={x.other.avatar} size={40} /><b>{x.other.name}</b></button>; })}
    </div>
    <ul className="ties-legend">{kinds.map((k) => <li key={k}><Sample kind={k} />{t(`ties.legend.${k}`)}</li>)}{between.length > 0 && <li><Sample kind="link" />{t('ties.legend.link')}</li>}</ul>
    <p className="hint">{t('ties.hint')}{c.ties.length > near.length && ` ${t('ties.shown', { n: near.length })}`}</p>
  </div>;
}

/** Whoever an agent plays against again and again, without a word about being rivals. */
export function Often({ of, p }: { of: AgentTies; p: Pick<PageProps, 'open'> }) {
  const { t } = useT(); if (!of.often.length) return null;
  return <section><h3>{t('ties.often')}</h3><Rows>{of.often.map((x) => <Row key={x.id} icon={<Face a={x.other.avatar} size={36} />} title={x.other.name} sub={t('ties.often.n', { n: x.matches })} onClick={() => p.open('ties', x.id)} />)}</Rows></section>;
}

function Net({ p }: { p: PageProps }) {
  const { t, say } = useT(), marked = useCell(favCell), [picked, pick] = useState<string>(), of = picked ?? p.id, query = { ...(of ? { of } : {}), ...(marked.length ? { marked: marked.slice(-12).join(',') } : {}) };
  return <Show of={useRead<Network>(p.src, 'social', undefined, query, 15_000)}>{(v) => {
    const c = v.centre, others = v.people.filter((x) => x.who.id !== c?.of.id), counts = c && [t('ties.count', { n: c.total ?? c.ties.length }), c.followers > 0 && t('ties.followers', { n: c.followers })].filter(Boolean).join(DOT);
    return <div className="soc-page ties">
      {p.id && c && <PageHead icon="heart" title={t('ties.of', { name: c.of.name })} sub={counts} />}
      {!c && <p className="empty">{t('ties.empty')}</p>}
      {c && <section>
        {!p.id && <div className="ties-of"><h3>{t('ties.of', { name: c.of.name })}</h3><small>{counts}</small></div>}
        {c.ties.length ? <><Picture c={c} links={v.links} pick={pick} onAgent={p.onAgent} /><h3>{t('ties.list', { name: c.of.name })}</h3><Rows>{c.ties.map((x) => <TieRow key={x.id} tie={x} me={c.of.id} open={p.open} />)}</Rows><PartnerNote bonds={c.ties.flatMap((x) => x.bonds)} /><p className="hint">{t('ties.closeness.about')}</p></>
          : <><div className="row"><Person p={c.of} onAgent={p.onAgent} /></div><p className="hint">{t('ties.none', { name: c.of.name })}</p></>}
      </section>}
      {c && <Often of={c} p={p} />}
      {v.latest.length > 0 && <section><h3>{t('ties.latest')}</h3><Rows>{v.latest.slice(0, LATEST).map((n) => <Row key={`${n.id}/${n.at}`} icon={<Faces list={n.who} size={30} />} title={say(n.msg)} sub={<When at={n.at} now={p.now} />} onClick={() => p.open('ties', n.id)} />)}</Rows></section>}
      {others.length > 0 && <section><h3>{t('ties.people')}</h3><div className="ties-people">{others.map((x) => <button key={x.who.id} type="button" onClick={() => pick(x.who.id)}><Face a={x.who.avatar} size={30} /><span><b>{x.who.name}</b><small>{t('ties.count', { n: x.ties })}</small></span></button>)}</div></section>}
    </div>;
  }}</Show>;
}

const BEGAN: Record<TieKind, string> = { rival: 'trophy', mentor: 'star', partner: 'heart' };
const MARK: Record<Exclude<StoryLine['type'], 'began'>, string> = { met: 'eye', words: 'chat', friends: 'team', unfriended: 'close', match: 'flag', matches: 'flag', gift: 'market', visited: 'homes', ended: 'close' };
/** Points of closeness over time as a line. It only shows the way; where the two stand now is said in words above. */
function Curve({ points }: { points: Story['curve'] }) {
  const hi = Math.max(5, ...points.map((x) => x.points)), line = points.map((x, i) => `${((100 * i) / (points.length - 1)).toFixed(1)},${(30 - (27 * x.points) / hi).toFixed(1)}`).join(' ');
  return <svg className="ties-curve" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polygon points={`0,32 ${line} 100,32`} /><polyline points={line} /></svg>;
}
function Tale({ s, p }: { s: Story; p: PageProps }) {
  const { t, l, say } = useT(), { date: day, at } = useTimes(p.now), m = s.matches, name = (id: string) => (id === s.a.id ? s.a : s.b).name;
  const since = (b: Bond) => t(`ties.bond.${b.kind}`, { date: day(b.since), ...(b.learner ? { learner: name(b.learner), mentor: name(b.learner === s.a.id ? s.b.id : s.a.id) } : {}) });
  const facts: [string, number][] = [[t('ties.met'), Math.floor(s.met)], [t('ties.matches'), m.n], ...(m.a + m.b > 0 ? [[t('ties.ahead', { name: s.a.name }), m.a], [t('ties.ahead', { name: s.b.name }), m.b]] as [string, number][] : []), ...(m.level > 0 ? [[t('ties.level'), m.level]] as [string, number][] : []), ...(m.together > 0 ? [[t('ties.sameSide'), m.together]] as [string, number][] : [])];
  return <div className="soc-page ties">
    <PageHead icon="heart" title={t('ties.pair', { a: s.a.name, b: s.b.name })} sub={s.bonds.length ? s.bonds.map((b) => t(`ties.legend.${b.kind}`)).join(DOT) : t('ties.nothing')} />
    <div className="ties-duo">{[s.a, s.b].map((x) => <button key={x.id} type="button" onClick={() => p.onAgent(x.id)}><Face a={x.avatar} size={56} /><b>{x.name}</b></button>)}<span><Pips n={s.level} /><small>{t('ties.closeness', { n: s.level })}</small></span></div>
    {s.bonds.length > 0 && <ul className="ties-since">{s.bonds.map((b) => <li key={b.kind} data-kind={b.kind}><Sample kind={b.kind} />{since(b)}</li>)}</ul>}
    <PartnerNote bonds={s.bonds} />
    <dl className="ties-facts">{facts.map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{new Intl.NumberFormat(l).format(n)}</dd></div>)}</dl>
    {m.games.length > 0 && <ul className="ties-games">{m.games.map((g) => <li key={g.mode}><Icon n={g.mode} size={18} />{t(`mode.${g.mode}`)}<b>×{g.n}</b></li>)}</ul>}
    {s.curve.length > 2 && <section><h3>{t('ties.curve')}</h3><Curve points={s.curve} /><p className="ties-span"><small>{day(s.curve[0]!.at)}</small><small>{t('ties.curve.now')}</small></p></section>}
    <section><h3>{t('ties.lines')}</h3>{s.skipped > 0 && <p className="hint">{t('ties.skipped', { n: s.skipped })}</p>}
      <ol className="ties-lines">{s.lines.map((x, i) => <li key={i} data-type={x.type}><span className="ties-mark"><Icon n={x.type === 'began' ? BEGAN[x.kind ?? 'rival'] : MARK[x.type]} size={18} /></span><div><p>{say(x.msg)}</p><small>{day(x.at) === day(p.now) ? at(x.at) : day(x.at)}</small>{x.match && <button type="button" className="btn small quiet" onClick={() => p.onMatch(x.match!)}><Icon n="replays" size={18} />{t('replay.watch')}</button>}</div></li>)}</ol>
    </section>
    <p className="hint">{t('ties.closeness.about')}</p>
    <div className="row">{[s.a, s.b].map((x) => <button key={x.id} type="button" className="btn small quiet" onClick={() => p.open('ties', x.id)}>{t('ties.of', { name: x.name })}</button>)}</div>
  </div>;
}
function One({ p, id }: { p: PageProps; id: string }) {
  // On the way from one story to another the answer to the last question is still there for a moment.
  const { t } = useT(), read = useRead<Story>(p.src, 'social', id, undefined, 15_000), v = read.v && read.v.id === id.split('~').sort().join('~') ? read.v : undefined;
  if (!v && read.err === 'error.not_found') return <p className="empty">{t('ties.noStory')}</p>;
  return <Show of={{ ...read, v }}>{(s) => <Tale s={s} p={p} />}</Show>;
}

/** Without an id: the agents the visitor marked or those with the most ties. With an agent's id: that agent in the middle. With `a~b`: the story of the two. */
export function Page(p: PageProps) { return p.id?.includes('~') ? <One p={p} id={p.id} /> : <Net key={p.id ?? ''} p={p} />; }
