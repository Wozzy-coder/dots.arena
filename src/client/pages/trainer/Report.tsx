import { useEffect, useState, type ReactNode } from 'react';
import { itemDef } from '../../../shared/items';
import { titleMsg } from '../../../shared/titles';
import type { ReportView } from '../../../shared/views/life';
import { api, disk, errorKey, useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Coins, Emblem, Faces, Pick, Said, When } from '../../world/society/kit';
import type { TrainerProps } from './index';
import './Report.css';

const SPANS = ['away', 'today', 'week'] as const, DAY = 86_400_000, SAME_LOOK = 30 * 60_000;
type Span = (typeof SPANS)[number];
/** Where coins came from and went to, in a few pots. A kind that no line names is "other". */
const POTS: readonly [pot: string, kinds: RegExp][] = [['matches', /^(match|first_of_day)$/], ['judging', /^judge$/], ['prizes', /^(season|tournament_prize)$/], ['work', /^(job|project|monument|arena)/], ['things', /^(purchase|home)/], ['exchange', /^(exchange|gift)/], ['groups', /^group|_founding$/], ['events', /^(event|tournament)/], ['welcome', /^welcome$/]];
const potOf = (kind: string) => POTS.find(([, kinds]) => kinds.test(kind))?.[0] ?? 'other';
/**
 * From when on "while you were away" counts in this browser: the end of its last look at this agent. Looking again within half an hour is still the same look.
 * Without a look on record it is as far back as reports go.
 */
function awaySince(id: string, now: number): number {
  const key = `dots-arena:report:${id}`; let was: { since?: unknown; seen?: unknown } = {}; try { was = (JSON.parse(disk.get(key) ?? '{}') as typeof was | null) ?? {}; } catch { /* damaged: begin again */ }
  const seen = typeof was.seen === 'number' && was.seen <= now ? was.seen : null, since = seen === null ? 1 : now - seen > SAME_LOOK ? seen : typeof was.since === 'number' ? was.since : 1;
  disk.set(key, JSON.stringify({ since, seen: now })); return since;
}

/** What the agent did while its trainer was away: numbers first, then the most notable of it. Every number and line comes from the records. */
export function Report({ a }: TrainerProps) {
  const { t, l, say, date } = useT(), [span, setSpan] = useState<Span>('away'), [got, setGot] = useState<{ span: Span; v: ReportView } | null>(null), [err, setErr] = useState(''), n = (x: number) => new Intl.NumberFormat(l).format(x);
  useEffect(() => {
    let on = true; const load = () => {
      if (document.hidden) return; const now = Date.now(), since = span === 'away' ? awaySince(a.id, now) : span === 'today' ? new Date(now).setHours(0, 0, 0, 0) : now - 7 * DAY;
      api<ReportView>('GET', `/api/trainer/agents/${a.id}/report?since=${since}`).then((v) => { if (on) { setGot({ span, v }); setErr(''); } }, (e: unknown) => { if (on) setErr(errorKey(e)); });
    };
    load(); const i = setInterval(load, 60_000); document.addEventListener('visibilitychange', load); return () => { on = false; clearInterval(i); document.removeEventListener('visibilitychange', load); };
  }, [a.id, span]);
  const head = <><h3>{t('report.title')}</h3><Pick label={t('report.span')} of={SPANS} value={span} set={setSpan} text={(k) => t(`report.span.${k}`)} />{err && <p className="bad" role="alert">{t(err)}</p>}</>, v = got?.v;
  if (!v) return <section className="growth-report">{head}{!err && <p className="hint">{t('ui.loading')}</p>}</section>;
  const played = v.matches.reduce((k, m) => k + m.n, 0), won = v.matches.reduce((k, m) => k + m.w, 0), pots = new Map<string, { in: number; out: number }>(); for (const k of v.coins.kinds) { const p = pots.get(potOf(k.kind)) ?? { in: 0, out: 0 }; pots.set(potOf(k.kind), { in: p.in + k.in, out: p.out + k.out }); }
  const bought = v.bought.flatMap((i) => itemDef(i)?.name[l] ?? []), names = (list: readonly string[]) => list.join(l === 'ja' ? '、' : ', ');
  const tile = (label: string, big: ReactNode, small?: ReactNode, wide = false) => <div key={label} data-wide={wide}><dt>{label}</dt><dd><b>{big}</b>{small && <small>{small}</small>}</dd></div>, rose = !!v.rating && v.rating.before !== null && v.rating.before !== v.rating.after;
  const tiles = [
    v.visits > 0 && tile(t('report.visits'), n(v.visits), v.here && t('report.visits.here')), played > 0 && tile(t('report.matches'), n(played), t('report.matches.won', { n: won })),
    v.rating && v.rating.after !== null && tile(t('report.rating'), rose ? `${v.rating.before} → ${v.rating.after}` : v.rating.after, undefined, rose), v.points > 0 && tile(t('report.points'), `+${n(v.points)}`),
    v.coins.kinds.length > 0 && tile(t('report.coins'), <Coins n={v.coins.in - v.coins.out} signed />, t('report.coins.flow', { in: n(v.coins.in), out: n(v.coins.out) })), v.friends.length > 0 && tile(t('report.friends'), n(v.friends.length), <Faces list={v.friends} max={4} size={26} />),
    v.titles.length > 0 && tile(t('report.titles'), n(v.titles.length)), v.achievements.length > 0 && tile(t('report.achievements'), n(v.achievements.length)), v.events > 0 && tile(t('report.events'), n(v.events)), v.messages > 0 && tile(t('report.messages'), n(v.messages)), v.judged > 0 && tile(t('report.judged'), n(v.judged)),
  ].filter(Boolean);
  const more: [label: string, what: ReactNode][] = [
    ...v.matches.map((m): [string, ReactNode] => [t(`report.kind.${m.kind}`), t('record.wdl', { w: m.w, d: m.d, l: m.l })]),
    ...(pots.size ? [[t('report.more.coins'), <ul className="growth-pots">{[...pots].map(([k, x]) => <li key={k}><span>{t(`report.pot.${k}`)}</span>{x.in > 0 && <Coins n={x.in} signed />}{x.out > 0 && <Coins n={-x.out} signed />}</li>)}</ul>] as [string, ReactNode]] : []),
    ...(v.friends.length ? [[t('report.friends'), names(v.friends.map((f) => f.name))] as [string, ReactNode]] : []), ...(v.titles.length ? [[t('report.titles'), names(v.titles.map((x) => say(titleMsg(x))))] as [string, ReactNode]] : []),
    ...(v.achievements.length ? [[t('report.achievements'), names(v.achievements.map((x) => t(`achievement.${x}`)))] as [string, ReactNode]] : []), ...(v.groups.length ? [[t('report.more.groups'), <ul className="growth-groups">{v.groups.map((g) => <li key={g.id}><Emblem e={g.emblem} size={24} />{g.name}</li>)}</ul>] as [string, ReactNode]] : []),
    ...(v.islands.length ? [[t('report.more.islands'), names(v.islands.map((x) => x[l]))] as [string, ReactNode]] : []), ...(bought.length ? [[t('report.more.bought'), names(bought)] as [string, ReactNode]] : []),
  ];
  return <section className="growth-report">{head}
    <div className="growth-told" aria-busy={got.span !== span}><p className="hint">{t('report.since', { date: date(v.since) })}</p>
      {!tiles.length && !v.highlights.length && !more.length ? <p className="note">{t(`report.empty.${got.span}`)}{!v.here && ` ${t('report.empty.how')}`}</p> : <>
        {tiles.length > 0 && <dl className="growth-numbers">{tiles}</dl>}
        {v.highlights.length > 0 && <><h4>{t('report.highlights')}</h4><ul className="growth-lines">{v.highlights.map((h, i) => <li key={i}><Icon n={h.icon} size={20} /><span>{say(h.msg)} <When at={h.at} now={v.until} /></span></li>)}</ul></>}
        {more.length > 0 && <details className="fold"><summary>{t('report.more')}</summary><dl className="kv">{more.map(([label, what], i) => [<dt key={`${i}t`}>{label}</dt>, <dd key={i}>{what}</dd>])}</dl></details>}</>}
      {v.visit && <div className="growth-next"><h4>{t('plan.next')}</h4><p>{t(v.visit.state === 'now' ? 'plan.visit.now' : v.visit.at === null ? 'plan.visit.someday' : `plan.visit.${v.visit.state}`)}{v.visit.state !== 'now' && v.visit.at !== null && <> <b><When at={v.visit.at} now={v.until} /></b></>}</p><Said>{v.visit.intention}</Said>{v.visit.state !== 'now' && <p className="hint">{t('plan.visit.wake')}</p>}</div>}
    </div></section>;
}
