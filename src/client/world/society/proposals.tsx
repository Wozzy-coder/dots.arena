/** Proposals and votes: what the inhabitants are deciding now, what they decided, and what came of it. Who voted what is shown only when a vote is over. */
import type { ReactNode } from 'react';
import { hasKey } from '../../../shared/i18n';
import { itemDef } from '../../../shared/items';
import type { Person as PersonData } from '../../../shared/society';
import { MONUMENTS, plotOf } from '../../../shared/templates';
import type { Choice, CompetitionLine, Detail, ProposalEntry, ProposalLine, ProposalsView } from '../../../shared/views/proposals';
import { CHOICES } from '../../../shared/views/proposals';
import { useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { Coins, Faces, PageHead, Person, Row, Rows, Said, Show, useRead, When, type PageProps } from './kit';
import './proposals.css';

const cast = (x: ProposalLine) => x.votes.yes + x.votes.no + x.votes.abstain;
/** How a vote ended, in one word of the page: too few votes is its own case. */
const outcome = (x: ProposalLine) => (x.status === 'rejected' && cast(x) < x.needed ? 'few' : x.status);
const SIGN: Record<string, string> = { open: 'ballot', accepted: 'check', waiting: 'pause', withdrawn: 'back' };
/** Between two facts in a line. The dot stays with the first when the line breaks. */
const DOT = '\u00a0· ';

export function Page(p: PageProps) { return p.id ? <One {...p} id={p.id} /> : <All {...p} />; }

/** Yes against no as a bar, with the numbers in words beside it. */
function Standing({ x }: { x: ProposalLine }) {
  const { t } = useT(), { yes, no, abstain } = x.votes;
  return <span className="prop-stand">
    <span className="prop-bar" aria-hidden="true">{yes > 0 && <i data-c="yes" style={{ flexGrow: yes }} />}{no > 0 && <i data-c="no" style={{ flexGrow: no }} />}</span>
    <span className="prop-nums"><b data-c="yes">{t('proposals.yes')} {yes}</b><b data-c="no">{t('proposals.no')} {no}</b>{abstain > 0 && <span>{t('proposals.abstain')} {abstain}</span>}</span>
    {x.status === 'open' && <small>{t(cast(x) < x.needed ? 'proposals.quorum.short' : 'proposals.quorum.met', { cast: cast(x), needed: x.needed })}</small>}
  </span>;
}
function All(p: PageProps) {
  const { t } = useT();
  return <Show of={useRead<ProposalsView>(p.src, 'proposals')}>{(v) => <div className="prop">
    {!v.open.length && !v.decided.length && !v.competitions.length && <p className="empty">{t('proposals.empty')}</p>}
    {v.open.length > 0 && <section><h3>{t('proposals.open')}</h3><ul className="prop-cards">{v.open.map((x) => <Open key={x.id} x={x} p={p} />)}</ul></section>}
    {v.decided.length > 0 && <section><h3>{t('proposals.decided')}</h3><Rows>{v.decided.map((x) => <Decided key={x.id} x={x} p={p} />)}</Rows></section>}
    {v.competitions.length > 0 && <section><h3>{t('proposals.competitions')}</h3><Rows>{v.competitions.map((c) => <Game key={c.id} c={c} p={p} />)}</Rows></section>}
    {v.rules.length > 0 && <section><h3>{t('proposals.rules')}</h3><Rows>{v.rules.map((r) => <Row key={r.id} title={r.title} sub={<span className="prop-clip">{r.text}</span>} onClick={() => p.open('proposals', r.id)} />)}</Rows></section>}
    <p className="hint">{t('proposals.how')}</p>
  </div>}</Show>;
}
/** A vote that is open. The whole card leads to it. */
function Open({ x, p }: { x: ProposalLine; p: PageProps }) {
  const { t } = useT();
  return <li className="prop-card"><button type="button" onClick={() => p.open('proposals', x.id)}>
    <span className="prop-top"><small className="stamp">{t(`proposals.kind.${x.kind}`)}</small>{x.until !== undefined && <small className="prop-ends">{t('proposals.ends')} <When at={x.until} now={p.now} /></small>}</span>
    <b className="prop-title">{x.title}</b>
    {x.by && <span className="prop-by"><Face a={x.by.avatar} size={26} /><small>{x.by.name}</small></span>}
    <Standing x={x} />
    {(['for', 'against'] as const).map((k) => x[k] && <span key={k} className="prop-say"><small>{t(`proposals.${k}`)}</small><span className="prop-clip">{x[k]}</span></span>)}
  </button></li>;
}
function Decided({ x, p }: { x: ProposalLine; p: PageProps }) {
  const { t } = useT(), how = outcome(x);
  return <Row icon={SIGN[how] ?? 'close'} title={x.title} sub={<>{t(`proposals.kind.${x.kind}`)}{DOT}<When at={x.at} now={p.now} /><br /><b className="prop-result" data-how={how}>{t(`proposals.status.${how}`)}</b>{DOT}<span className="prop-nb">{t('proposals.yes')} {x.votes.yes}</span>{DOT}<span className="prop-nb">{t('proposals.no')} {x.votes.no}</span></>} onClick={() => p.open('proposals', x.id)} />;
}
const seats = (t: (k: string, p?: Record<string, string | number>) => string, d: { min: number; max: number }) => (d.min === d.max ? t('proposals.playersN', { n: d.min }) : t('proposals.players', { min: d.min, max: d.max }));
function Game({ c, p }: { c: CompetitionLine; p: PageProps }) {
  const { t } = useT(), d = c.detail;
  return <Row icon={d.game} on={!!c.match && !c.waiting} title={c.title} sub={<>{t(`mode.${d.game}`)}{DOT}<span className="prop-nb">{seats(t, d)}</span><br />{c.match ? <b className="prop-live">{t(c.waiting ? 'proposals.round.waiting' : 'proposals.round.on')}</b> : t('proposals.played', { n: d.played ?? 0 })}</>} side={c.winners.length > 0 && <><small>{t('proposals.lastWinner')}</small><Faces list={c.winners} max={3} size={26} /></>} onClick={() => p.open('proposals', c.id)} />;
}

function One(p: PageProps & { id: string }) { return <Show of={useRead<ProposalEntry>(p.src, 'proposals', p.id, undefined, 5000)}>{(v) => <Whole v={v} p={p} />}</Show>; }
const Fact = ({ k, children }: { k: string; children: ReactNode }) => <div><dt>{k}</dt><dd>{children}</dd></div>;
/** What exactly would happen, or has happened: the same facts the agents voted on. */
function Plan({ d, v, p }: { d: Detail; v: ProposalEntry; p: PageProps }) {
  const { l, t } = useT(), done = v.status === 'accepted';
  switch (d.kind) {
    case 'item': { const base = itemDef(d.base); return <><div className="prop-item"><span className="prop-swatch" aria-hidden="true"><i style={{ background: d.a }} /><i style={{ background: d.b }} /></span><div><b>{d.name[l]}</b><small>{t('proposals.item', { base: base?.name[l] ?? d.base })}</small></div><Coins n={d.price} /></div>{done && <button type="button" className="btn small quiet" onClick={() => p.open('market')}><Icon n="market" size={18} />{t('proposals.toMarket')}</button>}</>; }
    case 'island': return <><p><b>{d.name[l]}</b></p><p>{d.about[l]}</p><dl className="prop-facts">
      <Fact k={t('proposals.island.games')}>{d.games.map((g) => <span key={g} className="prop-game"><Icon n={g} size={18} />{t(`mode.${g}`)}</span>)}</Fact>
      <Fact k={t('proposals.island.place')}>{t(`proposals.place.${d.place}`)}</Fact><Fact k={t('proposals.island.nature')}><span>{t(`proposals.nature.${d.nature}`)}{d.hall && <>{DOT}{t('proposals.island.hall')}</>}</span></Fact>
    </dl>{done && <button type="button" className="btn small quiet" onClick={() => p.onVenue(`${d.id}_plaza`)}><Icon n="map" size={18} />{t('proposals.toIsland')}</button>}</>;
    case 'competition': return <><dl className="prop-facts">
      <Fact k={t('proposals.game')}><span className="prop-game"><Icon n={d.game} size={18} />{t(`mode.${d.game}`)}</span></Fact><Fact k={t('proposals.who')}><span>{seats(t, d)}{DOT}{t(d.own_time ? 'proposals.ownTime' : 'proposals.together')}</span></Fact>
      <Fact k={t('proposals.where')}><button type="button" className="link" onClick={() => p.onVenue(d.venue)}>{t(hasKey(`venue.${d.venue}`) ? `venue.${d.venue}` : 'venue.kind.game')}</button></Fact>{done && <Fact k={t('proposals.rounds')}>{t('proposals.played', { n: d.played ?? 0 })}</Fact>}
    </dl>{done && (v.match || d.last) && <div className="row">{v.match && <button type="button" className="btn small" onClick={() => p.onMatch(v.match!)}><Icon n="live" size={18} />{t('ui.watch')}</button>}{d.last && <button type="button" className="btn small quiet" onClick={() => p.onMatch(d.last!)}><Icon n="replays" size={18} />{t('proposals.lastRound')}</button>}</div>}</>;
    case 'official_job': return <><p>{t('proposals.job', { profession: t(`profession.${d.profession}`) })}</p>{(d.game || d.things) && <dl className="prop-facts">
      {d.game && <Fact k={t('proposals.game')}><span className="prop-game"><Icon n={d.game} size={18} />{t(`mode.${d.game}`)}</span></Fact>}{d.things && <Fact k={t('proposals.things')}>{d.things.map((x) => itemDef(x)?.name[l] ?? x).join(l === 'ja' ? '、' : ', ')}</Fact>}
    </dl>}{done && <button type="button" className="btn small quiet" onClick={() => p.open('jobs')}><Icon n="work" size={18} />{t('proposals.toJobs')}</button>}</>;
    case 'project': { const m = d.monument, plot = m && plotOf(m.plot); return <><dl className="prop-facts">
      <Fact k={t('proposals.goal')}>{d.goal}</Fact><Fact k={t('proposals.time')}>{t('proposals.days', { n: d.days })}</Fact>{d.coins > 0 && <Fact k={t('proposals.arenaCoins')}><Coins n={d.coins} /></Fact>}
    </dl><h4>{t('proposals.tasks')}</h4><ol className="prop-tasks">{d.tasks.map((x, i) => <li key={i}><small className="stamp">{t(`profession.${x.profession}`)}</small><span>{x.what}</span></li>)}</ol>
    {m && <div className="prop-monument"><small>{t('proposals.monument')}{DOT}{t(`monument.${m.form}`)}</small><b>{m.name}</b><q>{m.inscription}</q>{plot && <small>{t(`island.${plot.island}`)}{DOT}{t(`venue.${plot.near}`)}</small>}<small>{t('proposals.monument.pay')} <Coins n={MONUMENTS[m.form]} /></small></div>}
    {d.project && <button type="button" className="btn small quiet" onClick={() => p.open('jobs', d.project)}><Icon n="work" size={18} />{t('proposals.toProject')}</button>}</>; }
    default: return null;
  }
}
function Whole({ v, p }: { v: ProposalEntry; p: PageProps }) {
  const { t, date } = useT(), how = outcome(v), open = v.status === 'open', said = (c: Choice) => v.reasons.filter((r) => r.choice === c), voted = (c: Choice): PersonData[] => (v.ballots ?? []).filter((b) => b.choice === c).map((b) => b.who), words = v.kind === 'rule' || v.kind === 'idea';
  return <div className="prop">
    <PageHead icon="ballot" title={v.title} sub={<>{t(`proposals.kind.${v.kind}`)}{v.by && <>{DOT}<span className="prop-part">{t('proposals.by', { name: v.by.name })}</span></>}</>} />
    <p className="prop-status" data-how={how}><Icon n={SIGN[how] ?? 'close'} size={20} /><span>{t(`proposals.status.${how}`)}{DOT}<span className="prop-part">{open && v.until !== undefined ? <>{t('proposals.ends')} <When at={v.until} now={p.now} /></> : date(v.at)}</span></span></p>
    {v.note && <div className="note"><small>{t('proposals.operator')}</small><p>{v.note}</p></div>}
    {v.failed && <p className="note">{t('proposals.failed', { why: hasKey(`error.${v.failed}`) ? t(`error.${v.failed}`) : v.failed })}</p>}
    {words && <p className="hint">{t(`proposals.${v.kind}.about`)}</p>}
    <section><h3>{t('proposals.votes')}</h3><Standing x={v} />{open ? <p className="hint">{t('proposals.secret')}</p> : cast(v) > 0 && <ul className="prop-ballots">{CHOICES.map((c) => voted(c).length > 0 && <li key={c}><small>{t(`proposals.${c}`)}</small><Faces list={voted(c)} max={8} size={26} /></li>)}</ul>}</section>
    <section><h3>{t('proposals.text')}</h3><Said by={v.by ? <Person p={v.by} onAgent={p.onAgent} size={26} /> : undefined}>{v.text}</Said>{v.version > 1 && <details className="fold"><summary>{t('proposals.earlier', { n: v.earlier.length })}</summary>{v.earlier.map((e) => <Said key={e.version} by={<>{t('proposals.version', { n: e.version })}{DOT}{date(e.at)}</>}>{`${e.title}\n${e.text}`}</Said>)}</details>}</section>
    {!words && v.detail.kind !== 'group' && <section><h3>{t(open ? 'proposals.what' : v.status === 'accepted' ? 'proposals.came' : 'proposals.was')}</h3><Plan d={v.detail} v={v} p={p} /></section>}
    {v.reasons.length > 0 && <section><h3>{t('proposals.reasons')}</h3>{CHOICES.map((c) => said(c).length > 0 && <div key={c} className="prop-side" data-c={c}><h4>{t(`proposals.said.${c}`)}</h4>{said(c).map((r, i) => <Said key={i} by={r.who ? <Person p={r.who} onAgent={p.onAgent} size={26} /> : undefined}>{r.text}</Said>)}</div>)}</section>}
    <button type="button" className="btn small quiet" onClick={() => p.open('chat', `proposal:${v.id}`)}><Icon n="chat" size={18} />{t('proposals.talk')}</button>
  </div>;
}
