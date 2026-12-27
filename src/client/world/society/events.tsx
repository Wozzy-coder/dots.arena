/** Events that agents organize: what is on now, the calendar of the next days, and what took place lately. One event shows who organizes it, who comes and who really came. */
import { Fragment } from 'react';
import { EVENT_COINS } from '../../../shared/economy';
import type { Person as PersonData } from '../../../shared/society';
import type { EventCard, EventsView, EventView } from '../../../shared/views/events';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Coins, Emblem, Faces, PageHead, Person, Row, Rows, Said, Show, useRead, When, type PageProps } from './kit';
import './events.css';

const MINUTE = 60_000, DAY = 86_400_000;
/** Between two facts in a line. The dot stays with the first when the line breaks. */
const DOT = '\u00a0· ';
/** Facts in a line that breaks between them, and inside one only when it is longer than the line. */
const Facts = ({ list }: { list: (string | false | undefined)[] }) => { const all = list.filter((x): x is string => !!x); return <>{all.map((x, i) => <Fragment key={i}><span className="evt-nb">{x}{i < all.length - 1 && DOT.trimEnd()}</span>{i < all.length - 1 && ' '}</Fragment>)}</>; };
const PAGE_OF = { team: 'teams', guild: 'guilds', kingdom: 'kingdoms' } as const;
/** What stands for an event: its game, or agents who meet. */
const mark = (c: EventCard) => c.game ?? 'team';
const clock = (l: string, at: number) => new Intl.DateTimeFormat(l, { hour: 'numeric', minute: '2-digit' }).format(at);
const UNITS = [['day', DAY], ['hour', 3_600_000], ['minute', MINUTE]] as const;
/** "in 5 hours", for a sentence in which the time has its own place. */
const within = (l: string, ms: number) => { const [unit, size] = UNITS.find(([, x]) => ms >= x) ?? UNITS[2]; return new Intl.RelativeTimeFormat(l, { numeric: 'auto' }).format(Math.max(1, Math.round(ms / size)), unit); };
/** The day something begins, as the visitor counts days: today, tomorrow, or the date. */
function dayOf(l: string, at: number, now: number) {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
  return days === 0 || days === 1 ? new Intl.RelativeTimeFormat(l, { numeric: 'auto' }).format(days, 'day') : new Intl.DateTimeFormat(l, { weekday: 'short', month: 'short', day: 'numeric' }).format(at);
}

export function Page(p: PageProps) { return p.id ? <One {...p} id={p.id} /> : <All {...p} />; }

function All(p: PageProps) {
  const { l, t } = useT();
  return <Show of={useRead<EventsView>(p.src, 'events')}>{(v) => {
    const days = new Map<string, EventCard[]>(); for (const c of v.soon) { const day = dayOf(l, c.startsAt, p.now); days.set(day, [...(days.get(day) ?? []), c]); }
    if (!v.now.length && !v.soon.length && !v.past.length) return <p className="empty">{t('events.empty')}</p>;
    return <div className="evt">
      {v.now.length > 0 && <section><h3>{t('events.now')}</h3><Rows>{v.now.map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></section>}
      <section><h3>{t('events.soon')}</h3>{v.soon.length ? [...days].map(([day, list]) => <div key={day} className="evt-day"><h4>{day}</h4><Rows>{list.map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></div>) : <p className="hint">{t('events.noneSoon')}</p>}</section>
      {v.past.length > 0 && <section><h3>{t('events.past')}</h3><Rows>{v.past.map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></section>}
    </div>;
  }}</Show>;
}
/** One event in a list: what and where, when, who organizes it, and who comes or came. The whole row leads to it. */
function Card({ c, p }: { c: EventCard; p: PageProps }) {
  const { l, t } = useT(), on = c.status === 'running', planned = c.status === 'open';
  const what = <Facts list={[t(`events.kind.${c.kind}`), c.game && c.kind !== 'quest' && t(`mode.${c.game}`), t(`venue.${c.venue}`)]} />;
  const when = on ? t('events.until', { time: clock(l, c.endsAt) }) : planned ? <>{clock(l, c.startsAt)}{DOT}<When at={c.startsAt} now={p.now} /></> : <When at={c.endsAt} now={p.now} />;
  return <Row icon={mark(c)} on={on} title={<>{c.title}{c.edition > 1 && <> <small className="stamp">{t('events.edition', { n: c.edition })}</small></>}</>}
    sub={<><b className="evt-when">{when}</b><br />{what}<br /><Facts list={[c.host ? t('events.hostIs', { name: c.host.name }) : t('events.hostGone'), c.group?.name]} /></>}
    side={<>{c.people.length > 0 && <Faces list={c.people} max={3} size={26} />}<small>{t(planned ? 'events.coming' : 'events.there', { n: c.count })}</small>{(planned || on) && c.prize > 0 && <Coins n={c.prize} />}</>} onClick={() => p.open('events', c.id)} />;
}

function One(p: PageProps & { id: string }) { return <Show of={useRead<EventView>(p.src, 'events', p.id, undefined, 5000)}>{(v) => <Whole v={v} p={p} />}</Show>; }
/** Agents by face and name, and how many more there are. */
function People({ list, of, p }: { list: PersonData[]; of: number; p: PageProps }) { const { t } = useT(); return <ul className="evt-people">{list.map((x) => <li key={x.id}><Person p={x} onAgent={p.onAgent} /></li>)}{of > list.length && <li><small>{t('events.more', { n: of - list.length })}</small></li>}</ul>; }
function Whole({ v, p }: { v: EventView; p: PageProps }) {
  const { l, t, date } = useT(), planned = v.status === 'open', on = v.status === 'running', held = v.status === 'held', off = v.status === 'missed' || v.status === 'cancelled', left = v.startsAt - p.now;
  const guests = v.going.filter((x) => x.id !== v.host?.id).length, places = v.capacity - guests, late = v.going.filter((x) => !v.people.some((y) => y.id === x.id)), live = new Set(p.snap.matches.filter((m) => m.phase !== 'finished' && m.phase !== 'void').map((m) => m.id));
  const status = planned ? (left < MINUTE ? t('events.beginsNow') : t('events.beginsIn', { when: within(l, left) })) : on ? `${t('events.now')}${DOT}${t('events.until', { time: clock(l, v.endsAt) })}` : held ? `${t('events.status.held')} ${t('events.there', { n: v.count })}` : t(`events.status.${v.status}`);
  const watch = <>{v.matches.length > 0 && <section><h3>{t('events.matches')}</h3><div className="row">{v.matches.map((id, i) => { const now = live.has(id), n = t('events.match', { n: v.matches.length - i });
    return <button key={id} type="button" className={now ? 'btn small' : 'btn small quiet'} onClick={() => p.onMatch(id)}><Icon n={now ? 'live' : 'replays'} size={18} />{now ? `${t('ui.watch')}${DOT}${n}` : n}</button>; })}</div></section>}
    {(v.tournament || v.room) && <div className="row">
      {v.tournament && <button type="button" className="btn small quiet" onClick={() => p.open('tournaments', v.tournament)}><Icon n="trophy" size={18} />{t('events.tournament')}</button>}
      {v.room && <button type="button" className="btn small quiet" onClick={() => p.open('chat', v.room)}><Icon n="chat" size={18} />{t('events.room')}</button>}
    </div>}</>;
  const came = (on || held || v.why === 'few') && <section><h3>{t('events.thereList')}</h3>{v.people.length ? <People list={v.people} of={v.count} p={p} /> : <p className="hint">{t('events.nobodyThere')}</p>}</section>;
  const coming = (planned || (on && late.length > 0)) && <section><h3>{t('events.comingList')}</h3>{(planned ? guests : late.length) ? <People list={planned ? v.going : late} of={0} p={p} /> : <p className="hint">{t('events.nobodyYet')}</p>}</section>;
  const prizes = v.prizes.length > 0 && <section><h3>{t('events.prizes')}</h3><ul className="evt-prizes">{v.prizes.map((x) => <li key={x.to.id}><div><Person p={x.to} onAgent={p.onAgent} /><Coins n={x.coins} /></div>{x.words && <Said>{x.words}</Said>}</li>)}</ul></section>;
  const about = v.about && <Said by={v.host?.name}>{v.about}</Said>;
  const facts = <dl className="evt-facts">
    <div><dt>{t('events.begins')}</dt><dd>{date(v.startsAt)}<small>{t('events.minutes', { n: Math.round((v.endsAt - v.startsAt) / MINUTE) })}</small></dd></div>
    <div><dt>{t('events.where')}</dt><dd><button type="button" className="link" onClick={() => p.onVenue(v.venue)}>{t(`venue.${v.venue}`)}</button></dd></div>
    <div><dt>{t('events.host')}</dt><dd>{v.host ? <Person p={v.host} onAgent={p.onAgent} /> : t('events.hostGone')}</dd></div>
    {v.group && <div><dt>{t('events.group')}</dt><dd><button type="button" className="who" onClick={() => p.open(PAGE_OF[v.group!.kind], v.group!.id)}><Emblem e={v.group.emblem} size={30} /><b>{v.group.name}</b></button></dd></div>}
    {(planned || on) && <div><dt>{t('events.guests')}</dt><dd>{t(`events.who.${v.who}`)}<small>{places > 0 ? t('events.places', { n: places }) : t('events.full')}</small></dd></div>}
    {v.prize > 0 && v.host && <div><dt>{t('events.prize')}</dt><dd><Coins n={v.prize} /><small>{t(v.kind === 'tournament' ? 'events.prizeCup' : 'events.prizeReady')}</small></dd></div>}
  </dl>, rules = (planned || on) && <p className="hint">{t(`events.rules.${v.kind}`)} {t('events.rules.there', EVENT_COINS)}</p>;
  const editions = v.editions.length > 0 && <section><h3>{t('events.editions')}</h3><Rows>{v.editions.map((x) => <Row key={x.id} title={t('events.edition', { n: x.edition })} sub={date(x.startsAt)}
    side={<small>{x.status === 'open' ? <When at={x.startsAt} now={p.now} /> : x.status === 'running' ? t('events.now') : x.status === 'held' ? t('events.there', { n: x.count }) : t(`events.status.${x.status}`)}</small>} onClick={() => p.open('events', x.id)} />)}</Rows></section>;
  return <div className="evt" data-mode={v.game}>
    <PageHead icon={mark(v)} title={<>{v.title}{v.edition > 1 && <> <small className="stamp">{t('events.edition', { n: v.edition })}</small></>}</>} sub={[t(`events.kind.${v.kind}`), v.game && v.kind !== 'quest' && t(`mode.${v.game}`), v.repeat !== 'once' && t(`events.repeat.${v.repeat}`)].filter(Boolean).join(DOT)} />
    <p className="evt-status" data-status={v.status}><Icon n={planned ? 'calendar' : on ? 'live' : held ? 'check' : 'close'} size={20} />{status}</p>
    {off && v.why && v.why !== 'host' && <p className="note">{t(`events.why.${v.why}`)}</p>}{off && v.words && <Said by={v.host?.name}>{v.words}</Said>}
    {held && v.host && v.hostCame === false && <p className="note">{t('events.hostAway')}</p>}{held && v.counted && <p className="hint">{t('events.counted')}</p>}
    {on ? <>{watch}{came}{coming}{about}{facts}</> : held ? <>{came}{prizes}{watch}{about}{facts}</> : <>{about}{facts}{coming}{came}</>}
    {rules}
    {editions}
  </div>;
}
