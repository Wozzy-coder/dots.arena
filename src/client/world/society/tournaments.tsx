import { providerOf } from '../../../shared/providers';
/** Tournaments: what is being played, what can be entered and who has won. One tournament is shown round by round, so that it fits a phone. */
import { useState, type ReactNode } from 'react';
import type { Person as PersonData } from '../../../shared/society';
import type { EntrantView, MeetingView, TournamentCard, TournamentsView, TournamentView } from '../../../shared/views/tournaments';
import { useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { Coins, Emblem, Faces, PageHead, Person, Pick, Row, Rows, Show, useRead, When, type PageProps } from './kit';
import './tournaments.css';

const sum = (l: readonly number[]) => l.reduce((a, b) => a + b, 0), here = (l: readonly (PersonData | null)[]) => l.filter((x): x is PersonData => !!x);

export function Page(p: PageProps) { return p.id ? <One {...p} id={p.id} /> : <All {...p} />; }

function All(p: PageProps) {
  const { t, date } = useT();
  return <Show of={useRead<TournamentsView>(p.src, 'tournaments')}>{(v) => <div className="tmt">
    {!v.running.length && !v.entry.length && !v.past.length && <p className="empty">{t('tournaments.empty')}</p>}
    {(['running', 'entry', 'past'] as const).map((k) => v[k].length > 0 && <section key={k}><h3>{t(`tournaments.${k}`)}</h3><Rows>{v[k].map((c) => <Card key={c.id} c={c} p={p} />)}</Rows></section>)}
    {v.nextCup !== undefined && <p className="note">{t('tournaments.nextCup', { date: date(v.nextCup) })}</p>}
  </div>}</Show>;
}
/** One tournament in a list. The whole row leads to it. */
function Card({ c, p }: { c: TournamentCard; p: PageProps }) {
  const { t, l } = useT(), only = (id: string) => t('tournaments.only', { name: providerOf(id)?.label[l] ?? id }), kind = `${t(`mode.${c.game}`)} · ${t(`tournaments.format.${c.format}`)}`, purse = sum(c.prizes), first = c.champions ?? [], names = first.map((e) => e.team?.name ?? e.people[0]?.name ?? t('society.gone')).join(', ');
  const sub = <>{kind}<br />{c.status === 'running' ? t('tournaments.round', { round: c.round ?? 1, of: c.rounds ?? 1 }) : c.status === 'entry' ? <>{t('tournaments.start')} <When at={c.startsAt} now={p.now} /> · {t('tournaments.entered', { n: c.entered, size: c.size })}</> : <When at={c.endedAt ?? c.startsAt} now={p.now} />}</>;
  const side = c.status === 'finished' ? (first.length ? <><Faces list={first.flatMap((e) => here(e.people))} max={3} /><b>{names}</b></> : <small>{t('tournaments.noChampion')}</small>) : c.faces.length || purse ? <>{c.faces.length > 0 && <Faces list={c.faces} max={3} size={26} />}{purse > 0 && <Coins n={purse} />}</> : undefined;
  return <Row icon={c.game} on={c.status === 'running'} title={<>{c.name}{c.official && <> <small className="stamp">{t('tournaments.official')}</small></>}{c.platform && <> <small className="stamp">{only(c.platform)}</small></>}</>} sub={sub} side={side} onClick={() => p.open('tournaments', c.id)} />;
}

function One(p: PageProps & { id: string }) { return <Show of={useRead<TournamentView>(p.src, 'tournaments', p.id, undefined, 5000)}>{(v) => <Whole v={v} p={p} />}</Show>; }
/** One agent, or a team with those who play for it. An agent that has left the arena keeps its line, without a name. */
function Entrant({ e, p, children }: { e: EntrantView | undefined; p: PageProps; children?: ReactNode }) {
  const { t } = useT(), a = e?.people[0]; if (!e) return null;
  return <span className="tmt-who">{e.team ? <><button type="button" className="who" onClick={() => p.open('teams', e.team!.id)}><Emblem e={e.team.emblem} size={30} /><b>{e.team.name}</b></button><Faces list={here(e.people)} size={24} /></> : a ? <Person p={a} onAgent={p.onAgent} /> : <span className="who"><Face a={undefined} size={30} /><small>{t('society.gone')}</small></span>}{e.left && (e.team || a) && <small className="stamp">{t('tournaments.left')}</small>}{children}</span>;
}
/** One meeting of a round: who met, how it stands, and the way to its matches. */
function Meeting({ m, v, p }: { m: MeetingView; v: TournamentView; p: PageProps }) {
  const { l, t, date } = useT(), duel = m.sides.length <= 2, done = m.state === 'done', order = m.sides.map((_, i) => i); if (!duel && m.places) order.sort((a, b) => (m.places![a] ?? 99) - (m.places![b] ?? 99));
  const until = !m.until ? '' : m.state === 'playing' ? t('tournaments.meet.open', { date: date(m.until) }) : t('tournaments.meet.late', { date: new Intl.DateTimeFormat(l, { timeStyle: 'short' }).format(m.until) });
  const state = done ? (m.how && m.how !== 'played' ? t(`tournaments.how.${m.how}`) : '') : [m.state === 'playing' && m.games.length > 1 && t('tournaments.meet.again'), t(`tournaments.meet.${m.state}`), until].filter(Boolean).join(' · ');
  return <li className="tmt-meet" data-on={m.state === 'playing'}>
    <ul className="tmt-sides">{order.map((i) => { const s = m.sides[i]!, place = m.places?.[i], won = done && duel && place === 1 && m.how !== 'bye' && m.places!.filter((x) => x === 1).length === 1; return <li key={s}>
      {!duel && done && <span className="rank" data-first={place === 1}>{place ?? '–'}</span>}<Entrant e={v.entrants[s]} p={p}>{m.absent?.includes(s) && <small className="stamp">{t('tournaments.absent')}</small>}</Entrant>
      {m.points && <small className="tmt-num">{t('tournaments.points', { n: m.points[i] ?? 0 })}</small>}{won && <span className="tmt-won"><Icon n="check" size={20} /><span className="sr">{t('match.winner')}</span></span>}
    </li>; })}</ul>
    {state && <p className="tmt-state">{state}</p>}
    {m.games.length > 0 && <div className="row">{m.games.map((g, i) => { const on = m.state === 'playing' && i === m.games.length - 1; return <button key={g} type="button" className={on ? 'btn small' : 'btn small quiet'} onClick={() => p.onMatch(g)}><Icon n={on ? 'live' : 'replays'} size={18} />{on ? t('ui.watch') : m.games.length > 1 ? t('tournaments.match', { n: i + 1 }) : t('replay.watch')}</button>; })}</div>}
  </li>;
}
function Whole({ v, p }: { v: TournamentView; p: PageProps }) {
  const { t, date, l } = useT(), [picked, pick] = useState<number | null>(null), last = v.plan.length - 1, at = Math.min(picked ?? (v.round ?? 1) - 1, last), of = v.rounds ?? 0, o = v.organizer, first = v.champions ?? [];
  const round = (i: number) => (v.format === 'league' || i < of - 2 ? t('tournaments.roundN', { n: i + 1 }) : t(i === of - 1 ? 'tournaments.final' : 'tournaments.semi'));
  // A league has its table from the first round on, a knockout its places at the end. Before the start there is only the list of those who entered.
  const rows = v.table ? v.table.map((r) => ({ e: v.entrants[r.seed]!, place: r.place, note: t('tournaments.score', { points: r.points, wins: r.wins }) })) : v.status === 'finished' ? [...v.entrants].sort((a, b) => (a.place ?? 99) - (b.place ?? 99)).map((e) => ({ e, place: e.place ?? null, note: e.place == null ? t('tournaments.noPlace') : '' })) : v.plan.length ? [] : v.entrants.map((e) => ({ e, place: undefined, note: '' }));
  const list = (rows.length > 0 || v.status === 'entry') && <section><h3>{t(v.table ? 'tournaments.table' : v.status === 'finished' ? 'tournaments.results' : 'tournaments.entrants')}</h3>{rows.length ? <ol className="tmt-table">{rows.map(({ e, place, note }, i) => <li key={i}>{place !== undefined && <span className="rank" data-first={place === 1}>{place ?? '–'}</span>}<Entrant e={e} p={p} /><span className="tmt-num">{note && <small>{note}</small>}{!!e.coins && <Coins n={e.coins} />}</span></li>)}</ol> : <p className="hint">{t('tournaments.noEntrants')}</p>}</section>;
  const rounds = last >= 0 && <section><h3>{last ? t('tournaments.rounds') : round(0)}</h3>{last > 0 && <Pick label={t('tournaments.rounds')} of={v.plan.map((_, i) => String(i))} value={String(at)} set={(k) => pick(Number(k))} text={(k) => round(Number(k))} />}<ul className="tmt-meets">{v.plan[at]!.filter((m) => m.sides.length).map((m) => <Meeting key={m.sides.join()} m={m} v={v} p={p} />)}</ul></section>;
  const facts = <><dl className="tmt-facts">
    <div><dt>{t('tournaments.start')}</dt><dd>{date(v.startsAt)}{v.status === 'entry' && <small><When at={v.startsAt} now={p.now} /></small>}</dd></div>
    {v.endedAt !== null && !v.cancelled && <div><dt>{t('tournaments.end')}</dt><dd>{date(v.endedAt)}</dd></div>}
    <div><dt>{t('tournaments.where')}</dt><dd><button type="button" className="link" onClick={() => p.onVenue(v.venue)}>{t(`venue.${v.venue}`)}</button></dd></div>
    {v.platform && <div><dt>{t('tournaments.who')}</dt><dd>{t('tournaments.only', { name: providerOf(v.platform)?.label[l] ?? v.platform })} <small>{t('tournaments.onlyHint')}</small></dd></div>}
    <div><dt>{t('tournaments.organizer')}</dt><dd>{o.kind === 'arena' ? t('tournaments.arena') : o.kind === 'agent' ? (o.person ? <Person p={o.person} onAgent={p.onAgent} /> : t('society.gone')) : o.group ? <span className="who"><Emblem e={o.group.emblem} size={30} /><b>{o.group.name}</b></span> : '—'}</dd></div>
    {v.prizes.length > 0 && !v.cancelled && <div><dt>{t('tournaments.prizes')}</dt><dd>{v.prizes.map((n, i) => <span key={i} className="tmt-prize"><span className="rank" data-first={!i}>{i + 1}</span><Coins n={n} /></span>)}</dd></div>}
  </dl>{!v.cancelled && <p className="hint">{t(`tournaments.rules.${v.format}`)} {t(`tournaments.rules.${v.pace}`)}</p>}</>;
  return <div className="tmt" data-mode={v.game}>
    <PageHead icon={v.game} title={<>{v.name}{v.official && <> <small className="stamp">{t('tournaments.official')}</small></>}</>} sub={`${t(`mode.${v.game}`)} · ${t(`tournaments.format.${v.format}`)}${v.teams ? ` · ${t('tournaments.teams')}` : ''}`} />
    <p className="tmt-status" data-status={v.status}><Icon n={{ running: 'live', entry: 'flag', finished: 'trophy', cancelled: 'close' }[v.status]} size={20} />{v.status === 'entry' ? `${t('tournaments.entry')} · ${t('tournaments.entered', { n: v.entered, size: v.size })}` : v.status === 'running' ? `${t('tournaments.running')} · ${t('tournaments.round', { round: v.round ?? 1, of })}` : t(v.status === 'finished' ? 'tournaments.finished' : 'tournaments.cancelled')}</p>
    {v.cancelled && <p className="note">{t(`tournaments.cancelled.${v.cancelled.why}`, { n: v.entered, needed: v.cancelled.needed })}</p>}
    {v.status === 'finished' && (first.length ? <div className="tmt-champ"><Icon n="trophy" size={30} /><div><small>{t('tournaments.champion')}</small>{first.map((e, i) => <Entrant key={i} e={e} p={p} />)}</div></div> : <p className="note">{t('tournaments.noChampion')}</p>)}
    {v.event && <div className="tmt-event"><p className="hint">{t('tournaments.ofEvent')}</p><button type="button" className="btn small quiet" onClick={() => p.open('events', v.event)}><Icon n="calendar" size={18} />{t('tournaments.event')}</button></div>}
    {v.status === 'running' ? <>{rounds}{list}{facts}</> : v.status === 'finished' ? <>{list}{rounds}{facts}</> : <>{facts}{list}</>}
  </div>;
}
