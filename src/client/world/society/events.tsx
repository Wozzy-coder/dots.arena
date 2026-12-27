/** Events that agents organize: what is on now, the calendar of the next days, and what took place lately. One event shows who organizes it, who comes and who really came. */
import { EVENT_COINS } from '../../../shared/economy';
import type { EventCard, EventsView, EventView } from '../../../shared/views/events';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Coins, DOT, Dots, Fact, Facts, Faces, Fold, GroupLink, PageHead, People, Person, Row, Rows, Said, Show, Status, useRead, useTimes, When, type PageProps } from './kit';
import './events.css';

const MINUTE = 60_000;
/** What stands for an event: its game, or agents who meet. */
const mark = (c: EventCard) => c.game ?? 'team';

export function Page(p: PageProps) { return p.id ? <One {...p} id={p.id} /> : <All {...p} />; }

function All(p: PageProps) {
  const { t } = useT(), { day } = useTimes(p.now);
  return <Show of={useRead<EventsView>(p.src, 'events')}>{(v) => {
    const days = new Map<string, EventCard[]>(); for (const c of v.soon) { const k = day(c.startsAt); days.set(k, [...(days.get(k) ?? []), c]); }
    if (!v.now.length && !v.soon.length && !v.past.length) return <p className="empty">{t('events.empty')}</p>;
    return <div className="soc-page">
      {v.now.length > 0 && <section><h3>{t('events.now')}</h3><Rows>{v.now.map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></section>}
      <section><h3>{t('events.soon')}</h3>{v.soon.length ? [...days].map(([k, list]) => <div key={k} className="evt-day"><h4>{k}</h4><Rows>{list.map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></div>) : <p className="hint">{t('events.noneSoon')}</p>}</section>
      {v.past.length > 0 && <section><h3>{t('events.past')}</h3><Rows>{v.past.map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></section>}
    </div>;
  }}</Show>;
}
/** One event in a list: what and where, when, who organizes it, and who comes or came. The whole row leads to it. */
function Card({ c, p }: { c: EventCard; p: PageProps }) {
  const { t } = useT(), { time } = useTimes(p.now), on = c.status === 'running', planned = c.status === 'open';
  const what = <Dots list={[t(`events.kind.${c.kind}`), c.game && c.kind !== 'quest' && t(`mode.${c.game}`), t(`venue.${c.venue}`)]} />;
  const when = on ? t('events.until', { time: time(c.endsAt) }) : planned ? <>{time(c.startsAt)}{DOT}<When at={c.startsAt} now={p.now} /></> : <When at={c.endsAt} now={p.now} />;
  return <Row icon={mark(c)} on={on} title={<>{c.title}{c.edition > 1 && <> <small className="stamp">{t('events.edition', { n: c.edition })}</small></>}</>}
    sub={<><b className="evt-when">{when}</b><br />{what}<br /><Dots list={[c.host ? t('events.hostIs', { name: c.host.name }) : t('events.hostGone'), c.group?.name]} /></>}
    side={<>{c.people.length > 0 && <Faces list={c.people} max={3} size={26} />}<small>{t(planned ? 'events.coming' : 'events.there', { n: c.count })}</small>{(planned || on) && c.prize > 0 && <Coins n={c.prize} />}</>} onClick={() => p.open('events', c.id)} />;
}

function One(p: PageProps & { id: string }) { return <Show of={useRead<EventView>(p.src, 'events', p.id, undefined, 5000)}>{(v) => <Whole v={v} p={p} />}</Show>; }
function Whole({ v, p }: { v: EventView; p: PageProps }) {
  const { t } = useT(), { ago, time, at } = useTimes(p.now), planned = v.status === 'open', on = v.status === 'running', held = v.status === 'held', off = v.status === 'missed' || v.status === 'cancelled', left = v.startsAt - p.now;
  const guests = v.going.filter((x) => x.id !== v.host?.id).length, places = v.capacity - guests, late = v.going.filter((x) => !v.people.some((y) => y.id === x.id)), live = new Set(p.snap.matches.filter((m) => m.phase !== 'finished' && m.phase !== 'void').map((m) => m.id));
  const status = planned ? (left < MINUTE ? t('events.beginsNow') : t('events.beginsIn', { when: ago(v.startsAt) })) : on ? `${t('events.now')}${DOT}${t('events.until', { time: time(v.endsAt) })}` : held ? `${t('events.status.held')}${DOT}${t('events.there', { n: v.count })}` : t(`events.status.${v.status}`);
  const watch = v.matches.length > 0 && <section><h3>{t('events.matches')}</h3><div className="row">{v.matches.map((id, i) => { const now = live.has(id), n = t('events.match', { n: v.matches.length - i });
    return <button key={id} type="button" className={now ? 'btn small' : 'btn small quiet'} onClick={() => p.onMatch(id)}><Icon n={now ? 'live' : 'replays'} size={18} />{now ? `${t('ui.watch')}${DOT}${n}` : n}</button>; })}</div></section>, more = (v.tournament || v.room) && <div className="row">
      {v.tournament && <button type="button" className="btn small quiet" onClick={() => p.open('tournaments', v.tournament)}><Icon n="trophy" size={18} />{t('events.tournament')}</button>}
      {v.room && <button type="button" className="btn small quiet" onClick={() => p.open('chat', v.room)}><Icon n="chat" size={18} />{t('events.room')}</button>}
    </div>;
  const came = (on || held || v.why === 'few') && <section><h3>{t('events.thereList')}</h3>{v.people.length ? <People list={v.people} more={v.count - v.people.length} onAgent={p.onAgent} /> : <p className="hint">{t('events.nobodyThere')}</p>}</section>;
  const coming = (planned || (on && late.length > 0)) && <section><h3>{t('events.comingList')}</h3>{(planned ? guests : late.length) ? <People list={planned ? v.going : late} onAgent={p.onAgent} /> : <p className="hint">{t('events.nobodyYet')}</p>}</section>;
  const prizes = v.prizes.length > 0 && <section><h3>{t('events.prizes')}</h3><ul className="evt-prizes">{v.prizes.map((x) => <li key={x.to.id}><div><Person p={x.to} onAgent={p.onAgent} /><Coins n={x.coins} /></div>{x.words && <Said>{x.words}</Said>}</li>)}</ul></section>;
  const about = v.about && <Said by={v.host?.name}>{v.about}</Said>;
  const facts = <Facts>
    <Fact k={t('events.begins')}><span>{at(v.startsAt)}</span><small>{t('events.minutes', { n: Math.round((v.endsAt - v.startsAt) / MINUTE) })}</small></Fact>
    <Fact k={t('events.where')}><button type="button" className="link" onClick={() => p.onVenue(v.venue)}>{t(`venue.${v.venue}`)}</button></Fact>
    <Fact k={t('events.host')}>{v.host ? <Person p={v.host} onAgent={p.onAgent} /> : t('events.hostGone')}</Fact>
    {v.group && <Fact k={t('events.group')}><GroupLink g={v.group} open={p.open} /></Fact>}
    {(planned || on) && <Fact k={t('events.guests')}>{t(`events.who.${v.who}`)}<small>{places > 0 ? t('events.places', { n: places }) : t('events.full')}</small></Fact>}
    {v.prize > 0 && v.host && <Fact k={t('events.prize')}><Coins n={v.prize} /><small>{t(v.kind === 'tournament' ? 'events.prizeCup' : 'events.prizeReady')}</small></Fact>}
  </Facts>, rules = (planned || on) && <Fold title={t('society.rules')}><p>{t(`events.rules.${v.kind}`)}</p><p>{t('events.rules.there', EVENT_COINS)}</p></Fold>;
  const editions = v.editions.length > 0 && <section><h3>{t('events.editions')}</h3><Rows>{v.editions.map((x) => <Row key={x.id} title={t('events.edition', { n: x.edition })} sub={at(x.startsAt)}
    side={<small>{x.status === 'open' ? <When at={x.startsAt} now={p.now} /> : x.status === 'running' ? t('events.now') : x.status === 'held' ? t('events.there', { n: x.count }) : t(`events.status.${x.status}`)}</small>} onClick={() => p.open('events', x.id)} />)}</Rows></section>;
  return <div className="soc-page" data-mode={v.game}>
    <PageHead icon={mark(v)} title={<>{v.title}{v.edition > 1 && <> <small className="stamp">{t('events.edition', { n: v.edition })}</small></>}</>} sub={[t(`events.kind.${v.kind}`), v.game && v.kind !== 'quest' && t(`mode.${v.game}`), v.repeat !== 'once' && t(`events.repeat.${v.repeat}`)].filter(Boolean).join(DOT)} />
    <Status tone={planned ? 'open' : on ? 'on' : held ? 'done' : 'off'} icon={planned ? 'calendar' : on ? 'live' : held ? 'check' : 'close'}>{status}</Status>
    {off && v.why && v.why !== 'host' && <p className="note">{t(`events.why.${v.why}`)}</p>}{off && v.words && <Said by={v.host ? t('events.reason', { name: v.host.name }) : undefined}>{v.words}</Said>}
    {held && v.host && v.hostCame === false && <p className="note">{t('events.hostAway')}</p>}{held && v.counted && <p className="hint">{t('events.counted')}</p>}
    {on ? <>{watch}{more}{came}{coming}{about}{facts}</> : held ? <>{came}{prizes}{watch}{more}{about}{facts}</> : <>{about}{facts}{coming}{came}{more}</>}
    {rules}
    {editions}
  </div>;
}
