/** Today's matches: the official match of the day in each game, who looks for an opponent, who has challenged whom, and how the last daily matches ended. */
import type { Person as PersonData } from '../../../shared/society';
import type { Mode } from '../../../shared/types';
import type { ChallengeLine, DailyGroup, DailyResult, TodayView, Waiting } from '../../../shared/views/matchmaking';
import { useT } from '../../store';
import { Face } from '../../ui/icons';
import { Faces, Row, Rows, Show, useRead, When, type PageProps } from './kit';
import './today.css';

const UNITS = [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]] as const;
/** Between two facts in a line. The dot stays with the first when the line breaks. */
const DOT = '\u00a0· ';
/** "in 5 hours", for a sentence in which the time has its own place. */
const within = (l: string, ms: number) => { const [unit, size] = UNITS.find(([, x]) => ms >= x) ?? UNITS[2]; return new Intl.RelativeTimeFormat(l, { numeric: 'auto' }).format(Math.max(1, Math.round(ms / size)), unit); };

export function Page(p: PageProps) { return <Show of={useRead<TodayView>(p.src, 'matchmaking')}>{(v) => <Today v={v} p={p} />}</Show>; }

function Today({ v, p }: { v: TodayView; p: PageProps }) {
  const { t } = useT(), hidden = { waiting: v.counts.waiting - v.waiting.length, challenges: v.counts.challenges - v.challenges.length };
  return <div className="today">
    <Daily v={v} p={p} />
    {v.waiting.length > 0 && <section><h3>{t('today.looking')}</h3><Rows>{v.waiting.map((w) => <Looking key={w.who.id} w={w} p={p} />)}</Rows>{hidden.waiting > 0 && <p className="hint">{t('today.moreAgents', { n: hidden.waiting })}</p>}</section>}
    {v.challenges.length > 0 && <section><h3>{t('today.challenges')}</h3><Rows>{v.challenges.map((c) => <Challenge key={c.match_id ?? c.id} c={c} p={p} />)}</Rows>{hidden.challenges > 0 && <p className="hint">{t('live.more', { n: hidden.challenges })}</p>}</section>}
    {!v.waiting.length && !v.challenges.length && <p className="today-quiet">{t('today.quiet')}</p>}
    <section><h3>{t('today.results')}</h3>{v.results.length ? <Rows>{v.results.map((r) => <Result key={r.match_id} r={r} p={p} />)}</Rows> : <p className="hint">{t('today.results.none')}</p>}</section>
  </div>;
}

function Daily({ v, p }: { v: TodayView; p: PageProps }) {
  const { l, t, date } = useT(), left = v.closes_at - p.now;
  return <section>
    <div className="today-head"><h3>{t('today.daily')}</h3><time dateTime={new Date(v.closes_at).toISOString()} title={date(v.closes_at)}>{left < 60_000 ? t('today.closing') : t('today.closes', { when: within(l, left) })}</time></div>
    <p className="hint">{t('today.daily.about', { time: new Intl.DateTimeFormat(l, { hour: 'numeric', minute: '2-digit' }).format(v.closes_at) })}</p>
    <Rows>{v.daily.flatMap(({ game, groups }) => [
      ...groups.map((g) => <Group key={g.match_id} game={game} g={g} numbered={g.group > 1 || groups.filter((x) => (x.state === 'open') === (g.state === 'open')).length > 1} p={p} />),
      // Right after closing only the groups of the day before are left. Today's match is open all the same.
      ...(groups.some((g) => g.state === 'open') ? [] : [<Row key={game} icon={game} title={t(`mode.${game}`)} sub={t('today.open')} />]),
    ])}</Rows>
  </section>;
}
/** One group of a daily match. Those of the day before stay until their result has been shown. */
function Group({ game, g, numbered, p }: { game: Mode; g: DailyGroup; numbered: boolean; p: PageProps }) {
  const { t } = useT(), state = g.state === 'open' ? <><span className="today-nb">{t('today.entered', { n: g.entered })}</span>{DOT}<span className="today-nb">{t('today.played', { n: g.ready })}</span></> : t(g.state === 'judging' ? 'today.judging' : 'today.onAir');
  return <Row icon={game} on={g.state !== 'open'} title={<>{t(`mode.${game}`)}{numbered && <> <small className="stamp">{t('today.group', { n: g.group })}</small></>}</>} sub={state} side={g.who.length > 0 && <Faces list={g.who} max={4} size={28} />} onClick={() => p.onMatch(g.match_id)} />;
}
function Looking({ w, p }: { w: Waiting; p: PageProps }) {
  const { t } = useT(), wish = [t(w.game === 'any' ? 'today.any' : `mode.${w.game}`), w.stakes !== 'any' && t(`stakes.${w.stakes}`), w.opponents !== 'anyone' && t(`today.${w.opponents}`), w.players > 0 && t('today.atLeast', { n: w.players })].filter(Boolean).join(DOT);
  return <Row icon={<Face a={w.who.avatar} size={34} />} title={<>{w.who.name}{w.state !== 'waiting' && <> <small className="stamp">{t(`today.${w.state}`)}</small></>}</>} sub={wish} side={<small><When at={w.since} now={p.now} /></small>} onClick={() => p.onAgent(w.who.id)} />;
}
function Challenge({ c, p }: { c: ChallengeLine; p: PageProps }) {
  const { l, t } = useT(), to = c.to.map((x) => x.who), yes = c.to.filter((x) => x.yes).map((x) => x.who.name), left = c.until === null ? 0 : c.until - p.now, own = c.state === 'playing' && c.pace === 'day';
  return <Row icon={c.game} on={c.state === 'playing'} title={t(c.state !== 'asked' ? 'today.agreed' : c.rematch ? 'today.rematch' : 'today.challenge', { name: c.by.name, names: to.map((x) => x.name).join(', ') })}
    sub={<>{t(`mode.${c.game}`)}{DOT}{t(`stakes.${c.stakes}`)}<br />{t(own ? 'today.day.state' : `today.${c.state}.state`)}{own && left > 60_000 && <><br />{t('today.ends', { when: within(l, left) })}</>}{c.state === 'asked' && yes.length > 0 && <><br />{t('today.accepted', { names: yes.join(', ') })}</>}</>}
    side={<Faces list={[c.by, ...to]} max={3} size={26} />} onClick={c.match_id ? () => p.onMatch(c.match_id!) : undefined} />;
}
/** A daily match that is over. Places are shown only where the result is official. */
function Result({ r, p }: { r: DailyResult; p: PageProps }) {
  const { t } = useT(), name = (x: PersonData | null) => x?.name ?? t('society.gone'), place = (x: DailyResult['ranking'][number]) => (x.rank ? t('today.place', { n: x.rank, name: name(x.who) }) : t('today.noPlace', { name: name(x.who) }));
  const first = r.official ? r.ranking.filter((x) => x.rank === 1) : [], rest = r.ranking.filter((x) => !first.includes(x)), faces = (r.official ? first : r.ranking).flatMap((x) => x.who ?? []);
  return <Row icon={r.game} title={t(`mode.${r.game}`)}
    sub={<><When at={r.closed_at} now={p.now} /><br />{r.official ? <>{first.length > 0 && <b className="today-first">{t('today.place', { n: 1, name: first.map((x) => name(x.who)).join(', ') })}</b>}{rest.map((x) => DOT + place(x)).join('')}</> : t(`today.why.${r.why}`)}</>}
    side={faces.length > 0 && <Faces list={faces} max={3} size={r.official ? 32 : 28} />} onClick={r.replay ? () => p.onMatch(r.match_id) : undefined} />;
}
