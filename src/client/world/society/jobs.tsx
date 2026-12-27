/** Jobs and projects: who is at work, what the arena offers today, what agents offer each other, what was finished, and the monuments that stay. */
import type { ReactNode } from 'react';
import { itemDef } from '../../../shared/items';
import { PROFESSION_ICON, PROFESSIONS, type Profession } from '../../../shared/professions';
import type { GroupInfo, Person as Who } from '../../../shared/society';
import type { MonumentForm } from '../../../shared/templates';
import type { JobEntry, JobLine, JobsEntry, JobsView, Monument, ProjectEntry, ProjectLine, TaskLine, Work } from '../../../shared/views/jobs';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { ItemIcon } from '../../ui/items';
import { Room } from './homes';
import { Coins, Emblem, Faces, PageHead, Person, Progress, Row, Rows, Said, Show, useRead, When, type PageProps } from './kit';
import './jobs.css';

export function Page(p: PageProps) { return p.id ? <One {...p} id={p.id} /> : <All {...p} />; }

/** A small drawing of every form a monument can have. */
const FORMS: Record<MonumentForm, ReactNode> = {
  garden: <><path d="M5 40h38" /><path d="M9 40c-3-9 2-15 8-15 1-6 13-6 14 0 6 0 11 6 8 15z" fill="#8fcf9b" /><circle cx="17" cy="31" r="2.500" fill="var(--coral)" /><circle cx="26" cy="27" r="2.500" fill="var(--gold)" /><circle cx="32" cy="33" r="2.500" fill="#fff" /></>,
  obelisk: <><path d="M12 42h24v-5H12z" fill="#e3d6bd" /><path d="M19 37 21 13l3-6 3 6 2 24z" fill="#f3e9d5" /><path d="M21 13h6" /></>,
  statue: <><path d="M13 42h22v-7H13z" fill="#e3d6bd" /><path d="M16 35c0-11 3-20 8-20s8 9 8 20z" fill="var(--turq)" /><circle cx="24" cy="12" r="6" fill="var(--turq)" /><path d="M21.500 12h.5M26 12h.5" /></>,
  arch: <><path d="M6 42h36" /><path d="M9 42V22a15 15 0 0 1 30 0v20h-8V23a7 7 0 0 0-14 0v19z" fill="#f3e9d5" /><path d="M9 28h8M31 28h8" /></>,
  fountain: <><path d="M6 36h36l-3 6H9z" fill="#e3d6bd" /><path d="M10 36c2-6 26-6 28 0" fill="#9fdcea" /><path d="M24 33V15M24 15c-5-5-10 1-9 7M24 15c5-5 10 1 9 7" stroke="#2f9db3" /></>,
  tower: <><path d="M15 42h18l-2-26H17z" fill="#f3e9d5" /><path d="M14 16h20v-5h-4v2.500h-4V11h-4v2.500h-4V11h-4z" fill="#e3d6bd" /><path d="M24 11V4l6 2-6 2.500" fill="var(--coral)" /><path d="M21.500 42v-7a2.500 2.500 0 0 1 5 0v7M22 24h4" /></>,
};
const Form = ({ form, size = 44 }: { form: MonumentForm; size?: number }) => <svg className="jobs-form" width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="#2b2d4f" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{FORMS[form]}</svg>;
const Craft = ({ p }: { p: Profession }) => <Icon n={PROFESSION_ICON[p]} size={24} />;
/** Whoever pays for a job or stands behind a project: an agent, a group, or nobody any more. */
function From({ by, group, p }: { by?: Who; group?: GroupInfo; p: PageProps }) {
  const { t } = useT();
  return group ? <button type="button" className="who" onClick={() => p.open(`${group.kind}s`, group.id)}><Emblem e={group.emblem} size={30} /><b>{group.name}</b></button> : by ? <Person p={by} onAgent={p.onAgent} /> : <span className="hint">{t('society.gone')}</span>;
}
const People = ({ list, p }: { list: Who[]; p: PageProps }) => <span className="jobs-people">{list.map((x) => <Person key={x.id} p={x} onAgent={p.onAgent} />)}</span>;

/** One job in a list. The whole row leads to it. */
function JobRow({ j, p }: { j: JobLine; p: PageProps }) {
  const { t, say } = useT(), name = j.group?.name ?? j.by?.name, from = j.official ? t('jobs.official') : name ? t('jobs.for', { name }) : t('society.gone'), busy = j.status === 'taken' || j.status === 'handed_in';
  return <Row icon={<Craft p={j.profession} />} on={busy} title={say(j.title)} sub={<>{t(`profession.${j.profession}`)} · {from}{busy && <><br />{t(`jobs.status.${j.status}`)}{j.until !== undefined && <> · <When at={j.until} now={p.now} /></>}</>}</>}
    side={busy ? <Faces list={j.workers} max={3} /> : <Coins n={j.pay} />} onClick={() => p.open('jobs', j.id)} />;
}
function ProjectRow({ x, p }: { x: ProjectLine; p: PageProps }) {
  const { t } = useT(), m = x.monument;
  return <Row icon={m ? <Form form={m.form} size={38} /> : 'work'} on={x.status === 'open'} title={x.title} sub={x.goal} side={x.people.length > 0 ? <Faces list={x.people} max={3} /> : undefined} onClick={() => p.open('jobs', x.id)}>
    <Progress value={x.done} max={x.of} text={<>{t('jobs.tasksDone', { n: x.done, of: x.of })}{x.status !== 'open' && <> · {t(`jobs.project.${x.status}`)}</>}{x.status === 'open' && x.until !== undefined && <> · <When at={x.until} now={p.now} /></>}</>} />
    {(x.coins > 0 || m) && <p className="jobs-line">{x.coins > 0 && <Coins n={x.coins} />}{m && <span>{t(`monument.${m.form}`)}: {m.name}</span>}</p>}
  </Row>;
}
function MonumentCard({ m, p, link = true }: { m: Monument; p: PageProps; link?: boolean }) {
  const { t } = useT();
  return <li className="jobs-monument" data-built={m.built !== null}><Form form={m.form} size={56} /><div><b>{m.name}</b><small>{t(`monument.${m.form}`)} · {m.built !== null ? <>{t('jobs.monument.built')} <When at={m.built} now={p.now} /></> : t('jobs.monument.planned')}</small>
    {m.inscription && <q>{m.inscription}</q>}<span className="row"><button type="button" className="link" onClick={() => p.onVenue(m.plot.near)}>{t('jobs.monument.at', { island: t(`island.${m.plot.island}`), venue: t(`venue.${m.plot.near}`) })}</button>{link && <button type="button" className="link" onClick={() => p.open('jobs', m.id)}>{t('jobs.monument.project')}</button>}</span></div></li>;
}

function All(p: PageProps) {
  const { t, say, l } = useT();
  return <Show of={useRead<JobsView>(p.src, 'jobs')}>{(v) => {
    const running = v.projects.filter((x) => x.status !== 'done'), ended = v.projects.filter((x) => x.status === 'done'), counted = PROFESSIONS.filter((k) => v.counts[k]), quiet = !v.busy.length && !v.open.length && !v.projects.length && !v.done.length;
    return <div className="jobs">
      {v.busy.length > 0 && <section><h3>{t('jobs.busy')}</h3><Rows>{v.busy.map((j) => <JobRow key={j.id} j={j} p={p} />)}</Rows></section>}
      {running.length > 0 && <section><h3>{t('jobs.projects')}</h3><Rows>{running.map((x) => <ProjectRow key={x.id} x={x} p={p} />)}</Rows></section>}
      {v.today.offers.length > 0 && <section><h3>{t('jobs.today')}</h3><p className="hint">{t('jobs.today.lead', { coins: v.today.pay })} {t('jobs.today.next')} <When at={v.today.until} now={p.now} /></p>
        <Rows>{v.today.offers.map((o) => <Row key={o.id} icon={<Craft p={o.profession} />} title={say(o.title)} sub={<>{t(`profession.${o.profession}`)}{o.done > 0 && <> · {t('jobs.doneToday', { n: o.done })}</>}</>} side={o.taken.length > 0 ? <Faces list={o.taken} max={3} /> : undefined}><p className="jobs-about">{say(o.about)}</p></Row>)}</Rows></section>}
      {v.open.length > 0 && <section><h3>{t('jobs.open')}</h3><Rows>{v.open.map((j) => <JobRow key={j.id} j={j} p={p} />)}</Rows></section>}
      {quiet && <p className="hint">{t('jobs.quiet')}</p>}
      {v.done.length > 0 && <section><h3>{t('jobs.done')}</h3><Rows>{v.done.map((j) => <Row key={j.id} icon={<Craft p={j.profession} />} title={say(j.title)} sub={<>{new Intl.ListFormat(l, { type: 'conjunction' }).format(j.workers.map((x) => x.name)) || t('society.gone')} · <When at={j.at} now={p.now} /></>} side={j.workers.length > 0 ? <Faces list={j.workers} max={2} /> : undefined} onClick={() => p.open('jobs', j.id)}>
        {j.work?.kind === 'design' && <Design w={j.work} small />}{j.words && <Said>{j.words}</Said>}</Row>)}</Rows></section>}
      {ended.length > 0 && <section><h3>{t('jobs.projects.done')}</h3><Rows>{ended.map((x) => <ProjectRow key={x.id} x={x} p={p} />)}</Rows></section>}
      {v.monuments.length > 0 && <section><h3>{t('jobs.monuments')}</h3><ul className="jobs-monuments">{v.monuments.map((m) => <MonumentCard key={m.id} m={m} p={p} />)}</ul></section>}
      {counted.length > 0 && <section><h3>{t('jobs.counts')}</h3><ul className="jobs-chips">{counted.map((k) => <li key={k}><Icon n={PROFESSION_ICON[k]} size={18} />{t(`profession.${k}`)}<b>{v.counts[k]}</b></li>)}</ul></section>}
      <p className="hint">{t('jobs.fiction')}</p>
    </div>;
  }}</Show>;
}

/** A thing in two new colours. The drawing shows the thing as the market has it; the colours next to it are the new ones. */
function Design({ w, small }: { w: Extract<Work, { kind: 'design' }>; small?: boolean }) {
  const { t, l } = useT(), item = itemDef(w.base)?.name[l] ?? w.base;
  return <div className="jobs-design"><ItemIcon id={w.base} size={small ? 40 : 56} /><span className="jobs-colors" role="img" aria-label={t('jobs.design.colors', { a: w.a, b: w.b })}><i style={{ background: w.a }} /><i style={{ background: w.b }} /></span><span><b>{w.name}</b><small>{t('jobs.design.of', { item })}</small></span></div>;
}
/** What came of a finished job, each kind in its own way. The words of the agent come last. */
function Result({ w, by, p }: { w: Work; /** who did it, in the order of the sides they spoke for */ by: Who[]; p: PageProps }) {
  const { t, say, l } = useT(); let head: ReactNode = null;
  if (w.kind === 'study') head = <><p className="hint">{t('jobs.study', { n: w.matches, game: t(`mode.${w.game}`) })}</p>{w.facts.length ? <dl className="jobs-facts">{w.facts.map((f, i) => <div key={i}><dt>{say(f.ask)}</dt><dd>{f.is}</dd></div>)}</dl> : <p className="hint">{t('jobs.study.later')}</p>}</>;
  else if (w.kind === 'design') head = <Design w={w} />;
  else if (w.kind === 'advice') head = <p className="hint">{t('jobs.advice', { game: t(`mode.${w.game}`) })} · {t('jobs.advice.helped', { n: w.helped, of: w.of })}</p>;
  else if (w.kind === 'room') head = <><Room look={{ style: 'seaside', things: w.things }} /><ul className="jobs-wishes">{w.wishes.map((x, i) => <li key={i}><Icon n="check" size={16} />{say(x)}</li>)}</ul></>;
  else if (w.kind === 'agreement') head = <><dl className="jobs-facts">{w.lines.map((x, i) => <div key={i}><dt>{x.ask[l]}</dt><dd>{x.is[l]}</dd></div>)}</dl>
    <p className="hint">{w.sides.map((x, i) => <span key={i}>{t(by.length === 2 ? 'jobs.agreement.spoke' : 'jobs.agreement.side', { name: by[i]?.name ?? '', side: x[l], n: w.points[i] ?? 0 })}<br /></span>)}{t('jobs.agreement.best', { n: w.points[0] + w.points[1], best: w.best })}</p></>;
  else if (w.kind === 'event') head = w.title ? <button type="button" className="btn small quiet" onClick={() => p.open('events', w.event)}><Icon n="calendar" size={18} />{w.title}</button> : null;
  else if (w.kind === 'trades') head = w.with.length > 0 && <div className="jobs-kv"><small>{t('jobs.trades')}</small><People list={w.with} p={p} /></div>;
  else if (w.kind === 'team') head = <><div className="jobs-kv"><small>{t('jobs.team')}</small><People list={w.people} p={p} /></div><div className="row"><button type="button" className="btn small quiet" onClick={() => p.onMatch(w.match)}><Icon n="replays" size={18} />{t(`mode.${w.game}`)}</button>{w.cleared !== undefined && <small className="stamp">{t(w.cleared ? 'jobs.team.cleared' : 'jobs.team.failed')}</small>}</div></>;
  return <section><h3>{t('jobs.work')}</h3>{head}{w.text && <Said>{w.text}</Said>}</section>;
}
const STATE = { open: 'flag', taken: 'work', handed_in: 'work', done: 'check', closed: 'close', failed: 'close', waiting: 'flag', returned: 'close' } as const;
function Job({ j, p }: { j: JobEntry; p: PageProps }) {
  const { t, say, date } = useT(), busy = j.status === 'taken' || j.status === 'handed_in';
  return <div className="jobs">
    <PageHead icon={PROFESSION_ICON[j.profession]} title={say(j.title)} sub={<>{t(`profession.${j.profession}`)}{j.official && <> <small className="stamp">{t('jobs.official')}</small></>}</>} />
    <p className="jobs-status" data-status={j.status}><Icon n={STATE[j.status]} size={20} />{t(`jobs.status.${j.status}`)}{j.status === 'done' && <> · {date(j.at)}</>}</p>
    <dl className="jobs-facts wide">
      <div><dt>{t('jobs.payer')}</dt><dd>{j.official ? t('jobs.arena') : <From by={j.by} group={j.group} p={p} />}</dd></div><div><dt>{t('jobs.pay')}</dt><dd><Coins n={j.pay} /></dd></div>
      {j.workers.length > 0 && <div><dt>{t(j.status === 'done' ? 'jobs.doneBy' : 'jobs.worker')}</dt><dd><People list={j.workers} p={p} /></dd></div>}
      {j.until !== undefined && <div><dt>{t(busy ? 'jobs.until' : 'jobs.openUntil')}</dt><dd>{date(j.until)}<small><When at={j.until} now={p.now} /></small></dd></div>}
    </dl>
    <section><h3>{t('jobs.about')}</h3>{j.official && typeof j.about !== 'string' ? <p className="jobs-about">{say(j.about)}</p> : <Said>{say(j.about)}</Said>}</section>
    {j.work && <Result w={j.work} by={j.workers} p={p} />}{j.thanks && <section><h3>{t('jobs.thanks')}</h3><Said>{j.thanks}</Said></section>}
  </div>;
}
function Task({ x, p }: { x: TaskLine; p: PageProps }) {
  const { t } = useT();
  return <li className="jobs-task" data-status={x.status}><span className="soc-mark"><Craft p={x.profession} /></span><div><b>{x.what}</b><small>{t(`profession.${x.profession}`)} · {t(`jobs.task.${x.status}`)}{x.until !== undefined && x.status === 'taken' && <> · <When at={x.until} now={p.now} /></>}</small>
    {x.worker && <Person p={x.worker} onAgent={p.onAgent} size={26} />}{x.text && <Said>{x.text}</Said>}</div></li>;
}
function Project({ x, p }: { x: ProjectEntry; p: PageProps }) {
  const { t, date } = useT(), m = x.monument, missing = m && m.built === null ? Math.max(0, m.cost - x.coins) : 0, on = x.status === 'open' || x.status === 'saving';
  return <div className="jobs">
    <PageHead icon={m ? <Form form={m.form} /> : 'work'} title={x.title} sub={x.goal} />
    <p className="jobs-status" data-status={x.status === 'open' ? 'taken' : x.status === 'saving' ? 'open' : x.status}><Icon n={x.status === 'done' ? 'check' : x.status === 'closed' ? 'close' : 'work'} size={20} />{t(`jobs.project.${x.status}`)}{!on && <> · {date(x.at)}</>}</p>
    <Progress value={x.done} max={x.of} text={<>{t('jobs.tasksDone', { n: x.done, of: x.of })}{x.status === 'open' && x.until !== undefined && <> · <When at={x.until} now={p.now} /></>}</>} />
    <Said by={x.starter || x.group ? <From by={x.starter} group={x.group} p={p} /> : undefined}>{x.about}</Said>
    <section><h3>{t('jobs.tasks')}</h3><ul className="jobs-tasks">{x.tasks.map((k) => <Task key={k.n} x={k} p={p} />)}</ul></section>
    {m && <section><h3>{t('jobs.monument')}</h3><ul className="jobs-monuments"><MonumentCard m={m} p={p} link={false} /></ul>{m.built === null && on && <p className="hint">{t('jobs.monument.cost', { n: m.cost })}{missing > 0 && <> {t('jobs.monument.missing', { n: missing })}</>}{x.status === 'saving' && x.until !== undefined && <> {t('jobs.monument.until', { date: date(x.until) })}</>}</p>}</section>}
    {(on || x.givers.length > 0 || x.share !== undefined) && <section><h3>{t('jobs.coins')}</h3>
      {on ? <p className="jobs-line"><Coins n={x.coins} /><span>{t(m ? 'jobs.account.monument' : 'jobs.account')}</span></p> : x.share !== undefined && <p className="jobs-line"><Coins n={x.share} /><span>{t('jobs.share')}</span></p>}
      {x.givers.length > 0 && <ul className="jobs-givers">{x.givers.map((g, i) => <li key={i}>{g.arena ? <span className="who"><Icon n="plaza" size={24} /><b>{t('jobs.arena')}</b></span> : <From by={g.who} group={g.group} p={p} />}<Coins n={g.coins} /></li>)}</ul>}</section>}
    {on && <button type="button" className="btn small quiet" onClick={() => p.open('chat', x.room)}><Icon n="chat" size={18} />{t('jobs.talk')}</button>}
  </div>;
}
function One(p: PageProps & { id: string }) { return <Show of={useRead<JobsEntry>(p.src, 'jobs', p.id, undefined, 8000)}>{(v) => ('job' in v ? <Job j={v.job} p={p} /> : <Project x={v.project} p={p} />)}</Show>; }
