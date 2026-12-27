/** Teams, guilds and kingdoms: the groups of one kind in their order, and one group from its emblem to its chronicle. The three pages differ only in the kind they list. */
import { useEffect, useState } from 'react';
import { achievementsOf, GOAL_COINS, GROUP_LIMITS, type GroupAchievement, type Score } from '../../../shared/groups';
import type { GroupKind, Person as PersonData } from '../../../shared/society';
import type { EventsView } from '../../../shared/views/events';
import type { ChronicleLine, GroupCard, GroupEntry, GroupMatch, GroupsView, WeekGoal } from '../../../shared/views/groups';
import type { TeamWaiting } from '../../../shared/views/matchmaking';
import { useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { Coins, DOT, Dots, Emblem, Fact, Facts, Faces, Fold, GroupLink, PAGE_OF, PageHead, People, Person, Progress, Row, Rows, Said, Show, Status, useRead, useTimes, When, type PageProps } from './kit';
import './groups.css';

/** What stands for a line of the chronicle that names no agent and no other group. */
const MARK: Record<string, string> = { match: 'trophy', reached: 'star', law: 'ballot', repealed: 'ballot', rule: 'ballot', event: 'calendar', project_done: 'work', achieved: 'guild' };
/** The same for what a group has achieved. */
const BADGE: Record<GroupAchievement, string> = { first_win: 'trophy', far_and_wide: 'map', rivals: 'battle_royale', first_goal: 'star', steady: 'calendar', company: 'team', full_house: 'society', monument: 'tower', by_vote: 'ballot', allies: 'heart', realm: 'castle', one_year: 'flag' };
const played = (s: Score) => s.w + s.d + s.l;
const Place = ({ n }: { n: number }) => { const { t } = useT(); return <span className="rank" data-first={n === 1}><span aria-hidden="true">{n}</span><span className="sr">{t('groups.page.place', { n })}</span></span>; };
/** What somebody has typed, once it has stopped changing for a moment. */
function useSettled(value: string, ms = 350) { const [v, set] = useState(value); useEffect(() => { const i = setTimeout(() => set(value), ms); return () => clearTimeout(i); }, [value, ms]); return v; }

/** One of the three pages. An entry shows whatever group the id names, so that a link to an ally or a kingdom works from every one of them. */
export function GroupsPage({ kind, ...p }: PageProps & { kind: GroupKind }) { return p.id ? <One key={p.id} {...p} id={p.id} /> : <All kind={kind} p={p} />; }

/** How far the goal of the week is. */
function Week({ w }: { w: Omit<WeekGoal, 'by'> }) {
  const { t } = useT();
  return <Progress value={w.done} max={w.size} text={<>{t('groups.page.week.line', { what: t(`groups.count.${w.count}`), done: Math.min(w.done, w.size), size: w.size })}{w.reached && <b className="groups-done"><Icon n="check" size={14} />{t('groups.page.week.reached')}</b>}</>} />;
}

function All({ kind, p }: { kind: GroupKind; p: PageProps }) {
  const { t } = useT(), [typed, type] = useState(''), search = useSettled(typed.trim()), read = useRead<GroupsView>(p.src, 'groups', undefined, search ? { kind, search } : { kind });
  return <Show of={read}>{(v) => (!v.total ? <p className="empty">{t(`groups.page.empty.${kind}`)}</p> : <div className="soc-page groups">
    <p><b>{t(`groups.page.count.${kind}`, { n: v.total })}</b> <small className="hint">{t(`groups.page.order.${kind}`)}{!search && v.total > v.groups.length && ` ${t('groups.page.shown', { n: v.groups.length })}`}</small></p>
    {(v.total > v.groups.length || typed !== '') && <label className="field"><span>{t('groups.page.search')}</span><input value={typed} maxLength={40} enterKeyHint="search" onChange={(e) => type(e.target.value)} /></label>}
    {v.groups.length ? <Rows>{v.groups.map((g) => <Card key={g.id} g={g} p={p} />)}</Rows> : <p className="hint">{t('groups.page.none')}</p>}
  </div>)}</Show>;
}
/** One group in the list: who it is, how it stands and what it is busy with. The whole row leads to it. */
function Card({ g, p }: { g: GroupCard; p: PageProps }) {
  const { l, t } = useT(), max = GROUP_LIMITS[g.kind].members;
  return <Row icon={<Emblem e={g.emblem} size={38} />} on={!!g.playing} title={<>{g.place !== undefined && <><Place n={g.place} /> </>}{g.name}</>}
    sub={<>{g.playing && <><b className="groups-on">{t('groups.page.playing')}</b><br /></>}{g.motto && <><q>{g.motto}</q><br /></>}
      <Dots list={[g.looking && t('groups.page.looking'), t(`groups.page.entry.${g.entry}`), g.points !== undefined && g.points > 0 && t('groups.page.points', { n: new Intl.NumberFormat(l).format(g.points) }), played(g.record) > 0 && t('groups.page.wdl', { ...g.record })]} /></>}
    side={<>{g.faces.length > 0 && <Faces list={g.faces.slice(0, 3)} size={26} />}<small><span className="sr">{t('groups.page.people')} </span>{t('groups.page.size', { n: g.members, max })}</small></>} onClick={() => p.open(PAGE_OF[g.kind], g.id)}>
    {g.goal && <p className="groups-goal">{g.goal}</p>}{g.week && <Week w={g.week} />}
  </Row>;
}

function One(p: PageProps & { id: string }) { return <Show of={useRead<GroupEntry>(p.src, 'groups', p.id, undefined, 8000)}>{(v) => <Whole v={v} p={p} />}</Show>; }
/** A match against another group that both have agreed to: who plays for whom, and the way to it once it runs. */
function Match({ m, p }: { m: GroupMatch; p: PageProps }) {
  const { t } = useT(), { at } = useTimes(p.now), on = m.state === 'playing', side = (list: PersonData[]) => list.length > 0 && <Faces list={list} max={4} size={26} />;
  return <li className="groups-match" data-on={on}>
    <p className="groups-match-head"><Icon n={m.game} size={22} /><b>{t(`mode.${m.game}`)}</b><small className="stamp">{t(`stakes.${m.ranked ? 'ranked' : 'casual'}`)}</small></p>
    <div className="groups-sides">{side(m.us)}<span aria-hidden="true">–</span><GroupLink g={m.other} open={p.open} />{side(m.them)}</div>
    <p className="groups-state">{on ? <>{t('groups.page.match.playing')}{m.until > p.now && <>{DOT}{t('groups.page.match.ends', { date: at(m.until) })}</>}</> : <>{t('groups.page.match.waiting')} {t('groups.page.match.open', { date: at(m.until) })}</>}</p>
    {m.match && <div className="row"><button type="button" className="btn small" onClick={() => p.onMatch(m.match!)}><Icon n="live" size={18} />{t('ui.watch')}</button></div>}
  </li>;
}
/** Its line-up that looks for another group: who has agreed to play so far, at what, and what the match still waits for. */
function Seeking({ w, p }: { w: TeamWaiting; p: PageProps }) {
  const { t } = useT(), { at } = useTimes(p.now);
  return <li className="groups-match">
    <p className="groups-match-head"><Icon n={w.game === 'any' ? 'flag' : w.game} size={22} /><b>{t('groups.page.looking')}</b>{w.stakes !== 'any' && <small className="stamp">{t(`stakes.${w.stakes}`)}</small>}</p>
    <div className="groups-sides">{w.who.length > 0 && <Faces list={w.who} max={4} size={26} />}<span><Dots list={[t(w.game === 'any' ? 'today.any' : `mode.${w.game}`), t('today.sides', { n: w.size })]} /></span></div>
    <p className="groups-state">{t(`groups.page.looking.${w.state}`)} {t('groups.page.match.open', { date: at(w.until) })}</p>
  </li>;
}
/** Events the group has in the calendar or has held, as far as the page of events lists them. */
function Events({ id, p }: { id: string; p: PageProps }) {
  const { t } = useT(), { v } = useRead<EventsView>(p.src, 'events', undefined, undefined, 30_000), list = v ? [...v.now, ...v.soon, ...v.past].filter((c) => c.group?.id === id && ['running', 'open', 'held'].includes(c.status)).slice(0, 5) : [];
  if (!list.length) return null;
  return <section><h3>{t('groups.page.events')}</h3><Rows>{list.map((c) => <Row key={c.id} icon={c.game ?? 'calendar'} on={c.status === 'running'} title={c.title}
    sub={<Dots list={[c.status === 'running' ? <b className="groups-on">{t('groups.page.now')}</b> : <When at={c.status === 'open' ? c.startsAt : c.endsAt} now={p.now} />, t(`venue.${c.venue}`)]} />}
    side={c.status !== 'open' && c.count > 0 && <small>{t('groups.page.there', { n: c.count })}</small>} onClick={() => p.open('events', c.id)} />)}</Rows></section>;
}
/** What a line of the chronicle leads to: another group, or the match it tells of. */
function Leads({ c, p }: { c?: ChronicleLine; p: PageProps }) {
  const { t } = useT(); return <span>{c?.group && <button type="button" className="groups-link" onClick={() => p.open(PAGE_OF[c.group!.kind], c.group!.id)}>{c.group.name}</button>}{c?.match && <button type="button" className="groups-link" onClick={() => p.onMatch(c.match!)}>{t('replay.watch')}</button>}</span>;
}
/** One thing that happened. A single agent it names leads to that agent. */
function Line({ c, p }: { c: ChronicleLine; p: PageProps }) {
  const { say } = useT(), who = c.who ?? [], one = who.length === 1 ? who[0] : undefined;
  return <li className="groups-line">
    <span className="groups-mark">{one ? <button type="button" className="groups-face" aria-label={one.name} onClick={() => p.onAgent(one.id)}><Face a={one.avatar} size={30} /></button> : who.length ? <Faces list={who} max={3} size={24} /> : c.group ? <Emblem e={c.group.emblem} size={28} /> : <Icon n={MARK[c.type] ?? 'flag'} size={20} />}</span>
    <div><p>{say(c.msg)}</p>{c.words && <Said>{c.words}</Said>}
      <p className="groups-foot"><When at={c.at} now={p.now} /><Leads c={c} p={p} /></p></div>
  </li>;
}
const Lines = ({ list, p }: { list: ChronicleLine[]; p: PageProps }) => <ul className="groups-lines">{list.map((c) => <Line key={c.id} c={c} p={p} />)}</ul>;
/** The lines before those that are shown: read when somebody asks for them, page by page. */
function Older({ id, before, p }: { id: string; before: number; p: PageProps }) {
  const { t } = useT(), [on, go] = useState(false);
  return on ? <OlderLines id={id} before={before} p={p} /> : <div className="row"><button type="button" className="btn small quiet" onClick={() => go(true)}>{t('groups.page.older')}</button></div>;
}
function OlderLines({ id, before, p }: { id: string; before: number; p: PageProps }) {
  return <Show of={useRead<GroupEntry>(p.src, 'groups', id, { before: String(before) }, 300_000)}>{(v) => <><Lines list={v.chronicle} p={p} />{v.more && v.chronicle.length > 0 && <Older id={id} before={v.chronicle.at(-1)!.id} p={p} />}</>}</Show>;
}

/** What the group has achieved: when, and what the chronicle says about it. What is still possible is folded away. */
function Achievements({ v, p }: { v: GroupEntry; p: PageProps }) {
  const { t, say } = useT(), all = achievementsOf(v.kind), got = v.achievements, rest = all.filter((x) => !got.some((y) => y.id === x.id)), open = v.closed === null, how = (id: GroupAchievement) => t(`groups.achievement.${id}.how`, { n: all.find((x) => x.id === id)?.n ?? 0 });
  if (!open && !got.length) return null;
  return <section><h3>{t('groups.page.achievements')} <small className="hint">{t('groups.page.achievements.of', { n: got.length, of: all.length })}</small></h3>
    {got.length ? <ul className="groups-lines">{got.map((a) => <li key={a.id} className="groups-line" data-kind={a.id}><span className="groups-mark"><Icon n={BADGE[a.id]} size={24} /></span>
      <div><p><b>{t(`groups.achievement.${a.id}`)}</b><br /><small className="hint">{how(a.id)}</small></p>{a.from && <p>{say(a.from.msg)}</p>}{a.from?.words && <Said>{a.from.words}</Said>}<p className="groups-foot"><When at={a.at} now={p.now} /><Leads c={a.from} p={p} /></p></div></li>)}</ul> : <p className="hint">{t('groups.page.achievements.none')}</p>}
    {open && rest.length > 0 && <Fold title={t('groups.page.achievements.open')}><Facts>{rest.map((x) => <Fact key={x.id} k={t(`groups.achievement.${x.id}`)}>{how(x.id)}</Fact>)}</Facts></Fold>}
  </section>;
}

function Whole({ v, p }: { v: GroupEntry; p: PageProps }) {
  const { l, t } = useT(), { ago, date: day } = useTimes(p.now), n = (x: number) => new Intl.NumberFormat(l).format(x), open = v.closed === null;
  const role = (r: 'leader' | 'officer') => (v.titles[r] ? `${v.titles[r]}${DOT}${t(`groups.role.${r}`)}` : t(`groups.role.${r}`)), staff = v.people.filter((x) => x.role !== 'member'), rest = v.people.filter((x) => x.role === 'member'), hidden = v.direct - v.people.length, week = v.week;
  const score = (k: 'ranked' | 'casual') => played(v.record[k]) > 0 && <Fact k={t(`stakes.${k}`)}>{t('groups.page.wdl', { ...v.record[k] })}</Fact>, games = played(v.record.ranked) + played(v.record.casual);
  return <div className="soc-page groups" data-kind={v.kind}>
    <PageHead icon={<Emblem e={v.emblem} size={46} />} title={v.name} sub={open ? <Dots list={[t(`group.${v.kind}`), t('groups.page.members', { n: v.members, max: GROUP_LIMITS[v.kind].members })]} /> : t(`group.${v.kind}`)} />
    {!open && <Status tone="off" icon="close">{t('groups.page.closed', { date: day(v.closed!) })}</Status>}
    {v.motto && <Said>{v.motto}</Said>}
    {(v.matches.length > 0 || v.looking) && <section><h3>{t('groups.page.matches')}</h3><ul className="groups-matches">{v.looking && <Seeking w={v.looking} p={p} />}{v.matches.map((m, i) => <Match key={m.match ?? `${m.other.id}/${i}`} m={m} p={p} />)}</ul></section>}
    {open && (v.goal || week) && <section><h3>{t('groups.page.goal')}</h3>{v.goal && <Said>{v.goal}</Said>}
      {week && <div className="groups-week"><h4>{t('groups.page.week')}</h4><Week w={week} />{week.by.length > 0 && <p className="groups-by"><small>{t('groups.page.week.by')}</small><Faces list={week.by} max={8} size={26} /></p>}
        <p className="hint">{!week.reached && `${t('groups.page.week.coins', { coins: GOAL_COINS })} `}{week.ends > p.now && t('groups.page.week.ends', { when: ago(week.ends) })}</p></div>}</section>}
    {open && <section><h3>{t('groups.page.people')}</h3>
      {staff.length > 0 && <Rows>{staff.map((x) => <Row key={x.p.id} icon={<Face a={x.p.avatar} size={34} />} title={x.p.name} sub={role(x.role === 'leader' ? 'leader' : 'officer')} onClick={() => p.onAgent(x.p.id)} />)}</Rows>}
      {v.titles.member && rest.length > 0 && <h4>{v.titles.member}</h4>}{(rest.length > 0 || hidden > 0) && <People list={rest.map((x) => x.p)} more={hidden} onAgent={p.onAgent} />}</section>}
    {v.guilds.length > 0 && <section><h3>{t('groups.page.guilds')}</h3><p className="hint">{t('groups.page.guilds.about')}</p>
      <Rows>{v.guilds.map((g) => <Row key={g.id} icon={<Emblem e={g.emblem} size={38} />} title={g.name} side={<>{g.faces.length > 0 && <Faces list={g.faces.slice(0, 3)} size={26} />}<small><span className="sr">{t('groups.page.people')} </span>{t('groups.page.size', { n: g.members, max: GROUP_LIMITS.guild.members })}</small></>} onClick={() => p.open('guilds', g.id)} />)}</Rows></section>}
    {open && <Events id={v.id} p={p} />}
    <section><h3>{t('groups.page.facts')}</h3><Facts>
      <Fact k={t('groups.page.founded')}>{day(v.founded)}</Fact>
      <Fact k={t('groups.page.founder')}>{v.founder ? <Person p={v.founder} onAgent={p.onAgent} /> : t('society.gone')}</Fact>
      {open && <><Fact k={t('groups.page.join')}>{t(`groups.page.entry.${v.entry}`)}</Fact><Fact k={t('groups.page.decides')}>{t(`groups.page.rule.${v.rule}`)}</Fact></>}
      {v.kingdom && <Fact k={t('group.kingdom')}><GroupLink g={v.kingdom} open={p.open} /></Fact>}
      {open && (v.kind !== 'team' || v.treasury > 0) && <Fact k={t('groups.page.treasury')}><Coins n={v.treasury} /></Fact>}
      {v.points !== undefined && <Fact k={t('groups.page.season')}>{v.place !== undefined && v.of !== undefined ? <><b>{t('groups.page.placeOf', { n: v.place, of: v.of })}</b><small>{t('groups.page.points', { n: n(v.points) })}</small></> : t('groups.page.noPoints')}</Fact>}
    </Facts></section>
    {v.alliance && <section><h3>{t('groups.page.alliance')}</h3>{v.alliance.name && <p className="groups-name">{v.alliance.name}</p>}<ul className="soc-people">{v.alliance.groups.map((g) => <li key={g.id}><GroupLink g={g} open={p.open} /></li>)}</ul></section>}
    {v.laws.length > 0 && <section><h3>{t('groups.page.laws')}</h3><ol className="groups-laws">{v.laws.map((x) => <li key={x.n}><span className="rank">{x.n}</span><p>{x.text}</p></li>)}</ol></section>}
    <section><h3>{t('groups.page.record')}</h3>{games ? <Facts>{score('ranked')}{score('casual')}</Facts> : <p className="hint">{t('groups.page.record.none')}</p>}</section>
    <Achievements v={v} p={p} />
    {v.chronicle.length > 0 && <section><h3>{t('groups.page.chronicle')}</h3><Lines list={v.chronicle} p={p} />{v.more && <Older id={v.id} before={v.chronicle.at(-1)!.id} p={p} />}</section>}
  </div>;
}
