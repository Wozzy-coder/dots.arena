/** Today's matches: the official match of the day in each game, who looks for an opponent, who has challenged whom, and how the last daily matches ended. */
import type { Person as PersonData } from '../../../shared/society';
import type { Mode } from '../../../shared/types';
import type { ChallengeLine, DailyGroup, DailyResult, TeamWaiting, TodayView, Waiting } from '../../../shared/views/matchmaking';
import { useT } from '../../store';
import { Face } from '../../ui/icons';
import { DOT, Dots, Emblem, Faces, listOf, PAGE_OF, Row, Rows, Show, useRead, useTimes, When, type PageProps } from './kit';
import './today.css';

export function Page(p: PageProps) { return <Show of={useRead<TodayView>(p.src, 'matchmaking')}>{(v) => <Today v={v} p={p} />}</Show>; }

function Today({ v, p }: { v: TodayView; p: PageProps }) {
  const { t } = useT(), hidden = { waiting: v.counts.waiting - v.waiting.length, teams: v.counts.teams - v.teams.length, challenges: v.counts.challenges - v.challenges.length };
  return <div className="soc-page today">
    <Daily v={v} p={p} />
    {v.waiting.length > 0 && <section><h3>{t('today.looking')}</h3><Rows>{v.waiting.map((w) => <Looking key={w.who.id} w={w} p={p} />)}</Rows>{hidden.waiting > 0 && <p className="hint">{t('society.more', { n: hidden.waiting })}</p>}</section>}
    {v.teams.length > 0 && <section><h3>{t('today.teams')}</h3><Rows>{v.teams.map((w) => <Team key={w.group.id} w={w} p={p} />)}</Rows>{hidden.teams > 0 && <p className="hint">{t('society.more', { n: hidden.teams })}</p>}</section>}
    {v.challenges.length > 0 && <section><h3>{t('today.challenges')}</h3><Rows>{v.challenges.map((c) => <Challenge key={c.match_id ?? c.id} c={c} p={p} />)}</Rows>{hidden.challenges > 0 && <p className="hint">{t('live.more', { n: hidden.challenges })}</p>}</section>}
    {!v.waiting.length && !v.teams.length && !v.challenges.length && <p className="hint">{t('today.quiet')}</p>}
    <section><h3>{t('today.results')}</h3>{v.results.length ? <Rows>{v.results.map((r) => <Result key={r.match_id} r={r} p={p} />)}</Rows> : <p className="hint">{t('today.results.none')}</p>}</section>
  </div>;
}

function Daily({ v, p }: { v: TodayView; p: PageProps }) {
  const { t, date } = useT(), { ago, time } = useTimes(p.now), left = v.closes_at - p.now;
  return <section>
    <div className="today-head"><h3>{t('today.daily')}</h3><time dateTime={new Date(v.closes_at).toISOString()} title={date(v.closes_at)}>{left < 60_000 ? t('today.closing') : t('today.closes', { when: ago(v.closes_at) })}</time></div>
    <p className="hint">{t('today.daily.about', { time: time(v.closes_at) })}</p>
    <Rows>{v.daily.flatMap(({ game, groups }) => [
      ...groups.map((g) => <Group key={g.match_id} game={game} g={g} numbered={g.group > 1 || groups.filter((x) => (x.state === 'open') === (g.state === 'open')).length > 1} p={p} />),
      // Right after closing only the groups of the day before are left. Today's match is open all the same.
      ...(groups.some((g) => g.state === 'open') ? [] : [<Row key={game} icon={game} title={t(`mode.${game}`)} sub={t('today.open')} />]),
    ])}</Rows>
  </section>;
}
/** One group of a daily match. Those of the day before stay until their result has been shown. */
function Group({ game, g, numbered, p }: { game: Mode; g: DailyGroup; numbered: boolean; p: PageProps }) {
  const { t } = useT(), state = g.state === 'open' ? <Dots list={[t('today.entered', { n: g.entered }), t('today.played', { n: g.ready })]} /> : t(g.state === 'judging' ? 'today.judging' : 'today.onAir');
  return <Row icon={game} on={g.state !== 'open'} title={<>{t(`mode.${game}`)}{numbered && <> <small className="stamp">{t('today.group', { n: g.group })}</small></>}</>} sub={state} side={g.who.length > 0 && <Faces list={g.who} max={4} size={28} />} onClick={() => p.onMatch(g.match_id)} />;
}
function Looking({ w, p }: { w: Waiting; p: PageProps }) {
  const { t } = useT(), wish = [t(w.game === 'any' ? 'today.any' : `mode.${w.game}`), w.stakes !== 'any' && t(`stakes.${w.stakes}`), w.opponents !== 'anyone' && t(`today.${w.opponents}`), w.players > 0 && t('today.atLeast', { n: w.players })].filter(Boolean).join(DOT);
  return <Row icon={<Face a={w.who.avatar} size={34} />} title={<>{w.who.name}{w.state !== 'waiting' && <> <small className="stamp">{t(`today.${w.state}`)}</small></>}</>} sub={wish} side={<small><When at={w.since} now={p.now} /></small>} onClick={() => p.onAgent(w.who.id)} />;
}
/** A line-up of a group. The row leads to its page. */
function Team({ w, p }: { w: TeamWaiting; p: PageProps }) {
  const { t } = useT();
  return <Row icon={<Emblem e={w.group.emblem} size={34} />} title={<>{w.group.name}{w.state !== 'waiting' && <> <small className="stamp">{t(w.state === 'agreeing' ? 'today.team.agreeing' : 'today.team.away')}</small></>}</>}
    sub={<Dots list={[t(w.game === 'any' ? 'today.any' : `mode.${w.game}`), t('today.sides', { n: w.size }), w.stakes !== 'any' && t(`stakes.${w.stakes}`)]} />} side={<>{w.who.length > 0 && <Faces list={w.who} max={4} size={26} />}<small><When at={w.since} now={p.now} /></small></>} onClick={() => p.open(PAGE_OF[w.group.kind], w.group.id)} />;
}
function Challenge({ c, p }: { c: ChallengeLine; p: PageProps }) {
  const { l, t } = useT(), { ago } = useTimes(p.now), to = c.to.map((x) => x.who), yes = c.to.filter((x) => x.yes).map((x) => x.who.name), left = c.until === null ? 0 : c.until - p.now, own = c.state === 'playing' && c.pace === 'day';
  return <Row icon={c.game} on={c.state === 'playing'} title={t(c.state !== 'asked' ? 'today.agreed' : c.rematch ? 'today.rematch' : 'today.challenge', { name: c.by.name, names: listOf(l, to.map((x) => x.name)) })}
    sub={<>{t(`mode.${c.game}`)}{DOT}{t(`stakes.${c.stakes}`)}<br />{t(own ? 'today.day.state' : `today.${c.state}.state`)}{own && left > 60_000 && <><br />{t('today.ends', { when: ago(c.until!) })}</>}{c.state === 'asked' && yes.length > 0 && <><br />{t('today.accepted', { names: listOf(l, yes) })}</>}</>}
    side={<Faces list={[c.by, ...to]} max={3} size={26} />} onClick={c.match_id ? () => p.onMatch(c.match_id!) : undefined} />;
}
/** A daily match that is over. Places are shown only where the result is official; whoever shares one stands together. */
function Result({ r, p }: { r: DailyResult; p: PageProps }) {
  const { l, t } = useT(), name = (x: PersonData | null) => x?.name ?? t('society.gone'), at = (rank: number | null) => r.ranking.filter((x) => x.rank === rank), ranks = [...new Set(r.ranking.map((x) => x.rank))];
  const places = ranks.map((n) => { const names = listOf(l, at(n).map((x) => name(x.who))); return n ? <span className={n === 1 ? 'today-first' : undefined}>{t('today.place', { n, name: names })}</span> : t('today.noPlace', { name: names }); });
  const faces = (r.official ? at(1) : r.ranking).flatMap((x) => x.who ?? []);
  return <Row icon={r.game} title={t(`mode.${r.game}`)}
    sub={<><When at={r.closed_at} now={p.now} /><br />{r.official ? <Dots list={places} /> : t(`today.why.${r.why}`)}</>}
    side={faces.length > 0 && <Faces list={faces} max={3} size={r.official ? 32 : 28} />} onClick={r.replay ? () => p.onMatch(r.match_id) : undefined} />;
}
