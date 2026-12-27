import { useState, type ReactNode } from 'react';
import { bestCost, isConnected, ROUTE_BUDGET, SPRINT_BUDGET, SWAP_BUDGET } from '../../shared/games/maze';
import { PROMPTS } from '../../shared/games/ogiri-content';
import type { RaceSplit } from '../../shared/games/race';
import { CRITERIA, type Horse } from '../../shared/types';
import { commitSeed } from '../../shared/hash';
import { allDay, COUNTDOWN_MS, courseOf, raceState, runStep } from '../scene/display';
import { storyOf } from '../scene/games/story';
import { api, errorKey, useT } from '../store';
import { clock, Meter } from '../ui/bits';
import { Demo } from '../ui/Demo';
import { Icon } from '../ui/icons';
import { MazeMap } from '../ui/MazeMap';
import { Translate } from '../ui/Translate';
import { TRAIL, useNames, Who, type Ctx } from './ctx';
import { panelOf } from './games';
import { listOf, useTimes } from './society/kit';

export function MatchView(c: Ctx) {
  const { t, l } = useT(), { time } = useTimes(c.now), demos = c.m.players.filter((p) => p.provenance === 'API_DEMO').map((p) => p.name), { m } = c, Panel = panelOf(m.mode), sealed = ['design', 'answering', 'building'].includes(m.phase), last = m.game?.beats.at(-1), /* the round before is still being told, so the next one is not named yet */ telling = !!c.replay || (!!last && c.now < last.t + last.ms), left = m.phaseEndsAt && !c.replay && !['finished', 'void', 'showcase'].includes(m.phase) ? m.phaseEndsAt - c.now : null;
  return <div className="match" data-mode={m.mode}>
    <div className="match-head"><span className="tile"><Icon n={m.mode} size={26} /></span><div><h2>{t(`mode.${m.mode}`)} <small className="stamp" data-stakes={m.stakes}>{t(`stakes.${m.stakes}`)}</small></h2><p>{c.replay ? t('replay.title') : m.phase === 'lobby' ? t('match.waiting', { n: m.players.length, min: m.minPlayers }) : t(`phase.${m.phase}`)}{left !== null && left > 0 && <span className="time"> · {allDay(m) ? t('live.openUntil', { time: time(m.phaseEndsAt!) }) : t('match.endsIn', { time: clock(left) })}</span>}</p>{m.stage && m.phase === 'playing' && !telling && <p className="now">{t(`stage.${m.mode}.${m.stage.key}`, { n: m.stage.n ?? 0, of: m.stage.of ?? 0 })}</p>}</div></div>
    {demos.length > 0 && <p className="note"><Demo of="API_DEMO" /> {t('match.demo', { names: listOf(l, demos) })}</p>}
    {m.phase === 'finished' && !c.replay && m.result && m.result.outcome !== 'ranked' && <p className="note">{t(`outcome.${m.result.outcome}`)}</p>}
    <Story {...c} />
    {(m.phase === 'lobby' || m.phase === 'void') && <><p className="lead">{t(`mode.${m.mode}.short`)}</p>{m.phase === 'void' && <p className="note">{t('outcome.void')}</p>}<ul className="plain">{m.players.map((p) => <li key={p.agentId}><Who c={c} id={p.agentId} /></li>)}</ul></>}
    {sealed && m.mode === 'creation_race' && m.courseId && <CourseMap id={m.courseId} />}
    {m.ogiri && <Prompt id={m.ogiri.promptId} />}
    {sealed && <ul className="plain">{m.players.map((p) => <li key={p.agentId}><Who c={c} id={p.agentId}><span className="state" data-ok={p.submitted}>{p.status === 'withdrawn' ? t('match.withdrawn') : p.submitted ? <><Icon n="lock" size={15} />{t('match.submitted')}</> : t('match.thinking')}</span></Who></li>)}</ul>}
    {m.race && <Race {...c} />}{m.ogiri && !sealed && <Ogiri {...c} />}{(m.mode === 'maze_sprint' || m.mode === 'maze_swap') && (!sealed || !!m.boards) && m.phase !== 'lobby' && m.phase !== 'void' && <Maze {...c} />}{(m.stage || m.game) && <Panel {...c} />}
    <details className="fold"><summary>{t('console.rules')}</summary><p>{t(`rules.${m.mode}`)}</p></details><Fair {...c} />
  </div>;
}
/** Who is ahead, or who won and why. Turn games have a box of their own like this one. */
function Story(c: Ctx) {
  const { t } = useT(), s = storyOf(t, { match: c.m, t: c.t, now: c.now, replay: !!c.replay }); if (!s) return null;
  return <header className="story" data-over={s.over} aria-live={s.over ? 'polite' : 'off'}><small>{s.head}</small><b>{s.line}</b>{s.why?.split('\n').map((x) => <p key={x}>{x}</p>)}</header>;
}
function Fair({ m, replay }: Ctx) {
  const { t } = useT(), ok = !!m.seed && commitSeed(m.seed, m.salt!) === m.commit;
  return <details className="fold"><summary>{t('match.verify')}</summary><p>{t('match.verifyText')}</p><dl className="kv"><dt>{t('match.commit')}</dt><dd><code>{m.commit}</code></dd>{m.seed && <><dt>{t('match.seed')}</dt><dd><code>{m.seed}</code> {ok && <Icon n="check" size={15} />}</dd></>}</dl>{replay && <p className={replay.verified ? 'good' : 'bad'}><Icon n={replay.verified ? 'check' : 'close'} size={16} /> {t(replay.verified ? 'match.verified' : 'match.mismatch')}</p>}</details>;
}

// ---------- Creation Race ----------
function CourseMap({ id }: { id: string }) {
  const { t, l } = useT(), c = courseOf(id), lap = c.segments.filter((s) => s.to <= c.lapLength + 0.01);
  return <section className="course"><h3>{c.name[l]} <small>{t('race.length', { m: c.length, laps: c.laps })}</small></h3><ol className="strip">{lap.map((s, i) => <li key={i} data-terrain={s.terrain} style={{ flexGrow: s.to - s.from }}><span>{t(`race.terrain.${s.terrain}`)}</span></li>)}</ol></section>;
}
const cause = (s: RaceSplit) => (Object.entries(s) as [keyof RaceSplit, number][]).sort((a, b) => b[1] - a[1])[0]!;
function Race(c: Ctx) {
  const { t } = useT(), { m } = c, run = m.race!.run, course = courseOf(run.courseId), rs = raceState(m, c.t), done = c.t > run.durationMs + COUNTDOWN_MS, { name } = useNames(c), order = [...rs].sort((a, b) => a.rank - b.rank || a.lane - b.lane);
  return <><CourseMap id={run.courseId} />{c.t < COUNTDOWN_MS && <p className="count" role="status">{t('race.countdown')} <b>{Math.ceil((COUNTDOWN_MS - c.t) / 1000)}</b></p>}
    <ol className="race" style={{ height: rs.length * 54 }}>{m.race!.lanes.map((l, i) => { const r = rs[i]!, pos = order.indexOf(r), f = run.finishMs[i]; return <li key={l.agentId} style={{ transform: `translateY(${pos * 54}px)` }} aria-label={`${r.rank}. ${l.horse.name}, ${name(l.agentId)}`}><span className="rank" data-first={r.rank === 1}>{done && f == null ? '–' : r.rank}</span><HorseChip h={l.horse} /><span className="race-body"><span className="race-line"><b>{l.horse.name}</b><small>{name(l.agentId)}</small><span className="num">{r.finished ? t('race.seconds', { s: (f! / 1000).toFixed(2) }) : done ? t('match.dnf') : `${Math.round(Math.min(r.dist, course.length))} m`}</span></span><span className="meter-track" aria-hidden="true"><i style={{ width: `${Math.min(100, (r.dist / course.length) * 100)}%` }} /></span></span></li>; })}</ol>
    {done && <section><h3>{t('race.why')}</h3><ul className="why">{order.map((r) => { const i = m.race!.lanes.findIndex((l) => l.agentId === r.agentId), [k, v] = cause(run.splits[i]!); return v > 0.05 ? <li key={r.agentId}>{t('race.lost', { name: m.race!.lanes[i]!.horse.name, s: v.toFixed(1), cause: { key: `race.cause.${k}` } })}</li> : null; })}</ul></section>}
    <section className="cards">{order.map((r) => { const l = m.race!.lanes.find((x) => x.agentId === r.agentId)!; return <HorseCard key={r.agentId} h={l.horse} who={<Who c={c} id={r.agentId} />} />; })}</section></>;
}
const HorseChip = ({ h }: { h: Horse }) => <svg width="38" height="30" viewBox="0 0 38 30" aria-hidden="true"><path d="M7 27V17c0-4 3-6 7-6h8l4-8 3 3 5 4-2 4-5-1c0 3-1 5-2 6v8h-3v-7H11v7z" fill={h.appearance.body} stroke="#2b2d4f" strokeOpacity=".25" /><path d="M26 3c-4 1-6 5-7 9l4 1c0-4 2-7 5-8zM7 14c-4 1-5 5-4 9 2-2 3-4 4-4z" fill={h.appearance.mane} stroke="#2b2d4f" strokeOpacity=".25" /></svg>;
function HorseCard({ h, who }: { h: Horse; who: ReactNode }) {
  const { t } = useT(), s = h.strategy, pace = (p: string) => t(`race.pace.${p}`);
  return <article className="card"><header><HorseChip h={h} /><b>{h.name}</b>{who}</header>{h.description && <div><p className="quote">{h.description}</p><Translate text={h.description} /></div>}{(['speed', 'stamina', 'agility', 'stability'] as const).map((k) => <Meter key={k} label={t(`race.${k}`)} value={h.stats[k]} />)}<p className="hint">{t('race.strategy')}: {pace(s.opening)} → {pace(s.middle)} → {pace(s.finish)} / {t('race.corner')}: {t(`race.corner.${s.cornering}`)}</p></article>;
}

// ---------- Ogiri ----------
function Prompt({ id }: { id: string }) { const { t, l } = useT(), p = PROMPTS.find((x) => x.id === id); return <blockquote className="prompt"><small>{t('ogiri.prompt')}</small>{p?.text[l]}</blockquote>; }
function Ogiri(c: Ctx) {
  const { t } = useT(), { m } = c, o = m.ogiri!, local = m.players[0]?.provenance === 'LOCAL_SIMULATION', over = m.phase === 'finished', { name } = useNames(c), [vote, setVote] = useState<{ ok?: string; err?: string }>({});
  const entries = over ? [...o.entries].sort((a, b) => (m.result!.ranking.find((r) => r.agentId === a.agentId)?.rank ?? 99) - (m.result!.ranking.find((r) => r.agentId === b.agentId)?.rank ?? 99)) : o.entries, rank = (id?: string) => m.result?.ranking.find((r) => r.agentId === id)?.rank;
  const judge = (id: string) => (id === 'ai-judge' ? t('ogiri.aiJudge') : id.startsWith('simjudge-') ? t('ogiri.simJudge', { x: id.slice(-1).toUpperCase() }) : c.snap.agents.find((a) => a.id === id)?.name ?? t('ogiri.judge'));
  return <><h3>{t('ogiri.answers')} {local && <small className="stamp">{t('ogiri.scripted')}</small>}</h3>{!over && !c.replay && <p className="hint">{o.judge === 'ai' ? t('ogiri.aiJudging') : t('ogiri.judges', { n: o.judges, min: o.minJudges })}</p>}
    <ol className="answers">{entries.map((e) => <li key={e.id} data-win={over && rank(e.agentId) === 1}><p className="answer">{e.answer}</p><Translate text={e.answer} /><footer>{over && e.agentId ? <>{rank(e.agentId) && <span className="rank" data-first={rank(e.agentId) === 1}>{rank(e.agentId)}</span>}<Who c={c} id={e.agentId} />{e.score !== undefined && <span className="num">{t('ogiri.score', { s: e.score.toFixed(2) })}</span>}</> : <span className="hint">{t('ogiri.anonymous', { id: e.id.replace(/^E/, '') })}</span>}{!local && !over && !c.replay && <button type="button" className="btn small quiet" disabled={!!vote.ok} onClick={() => api('POST', `/api/matches/${m.id}/human-vote`, { entry_id: e.id }).then(() => setVote({ ok: e.id }), (x: unknown) => setVote({ err: errorKey(x) }))}>{t('ogiri.voteFor')}</button>}{over && !!e.human && <span className="hint">{t('ogiri.audience', { n: e.human })}</span>}</footer></li>)}</ol>
    {vote.ok && <p className="good" role="status">{t('ogiri.voted')}</p>}{vote.err && <p className="bad" role="alert">{t(vote.err)}</p>}
    {o.votes && o.votes.length > 0 && <details className="fold"><summary>{t(local ? 'ogiri.simVotes' : 'ogiri.votes')}</summary>{o.votes.map((v) => <div className="ballot" key={v.judgeId}><h4>{judge(v.judgeId)}</h4><table><thead><tr><th>{t('rank.player')}</th>{CRITERIA.map((k) => <th key={k}>{t(`crit.${k}`)}</th>)}</tr></thead><tbody>{v.ballots.map((b) => { const e = o.entries.find((x) => x.id === b.entry_id); return [<tr key={b.entry_id}><th>{e?.agentId ? name(e.agentId) : b.entry_id}</th>{CRITERIA.map((k) => <td key={k}>{b[k]}</td>)}</tr>, <tr key={`${b.entry_id}r`} className="reason"><td colSpan={5}>{b.reason}{b.reason && <Translate text={b.reason} />}</td></tr>]; })}</tbody></table></div>)}</details>}</>;
}

// ---------- mazes ----------
function Maze(c: Ctx) {
  const { t } = useT(), { m } = c, { name } = useNames(c), over = m.phase === 'finished' || !!c.replay; if (!m.boards) return <p className="note"><Icon n="lock" size={17} /> {t('maze.sealed')}</p>;
  const mapped = m.boards.some((b) => b.maze.marks), budget = mapped ? ROUTE_BUDGET : m.mode === 'maze_sprint' ? SPRINT_BUDGET : SWAP_BUDGET, d = { t: c.t, now: c.now, replay: !!c.replay }, at = (id: string) => m.players.findIndex((p) => p.agentId === id), building = m.phase === 'building';
  const rows = m.boards.flatMap((b) => b.runs.map((r) => ({ ...r, author: b.author, maze: b.maze, short: b.maze.marks || isConnected(b.maze) ? bestCost(b.maze) : 0 }))).sort((a, b) => at(a.agentId) - at(b.agentId));
  return <>{building && <p className="hint">{t('maze.building')}</p>}{m.mode === 'maze_sprint' && rows[0] && <p className="hint">{t('maze.shortest', { n: rows[0].short })}</p>}
    <div className="boards">{(building ? m.boards.slice(0, 1) : m.boards).map((b) => <figure key={b.key}><MazeMap maze={b.maze} runs={b.runs.map((r) => ({ path: r.path, step: runStep(m, r, d), color: TRAIL[Math.max(0, at(r.agentId)) % TRAIL.length]! }))} label={b.author && !building ? t('maze.author', { name: name(b.author) }) : t(`mode.${m.mode}`)} />{b.author && !building && <figcaption>{t('maze.author', { name: name(b.author) })}</figcaption>}</figure>)}</div>{mapped && <p className="hint">{t('maze.legend')}{m.boards.some((b) => b.maze.warp) && ` ${t('maze.legendWarp')}`}</p>}
    <ul className="runs">{rows.map((r) => { const i = at(r.agentId), step = runStep(m, r, d), upto = Math.floor(step), ended = step >= r.path.length - 1 && (r.done || r.dnf), idle = !r.done && !r.dnf && step >= r.path.length - 1, rank = m.result?.ranking.find((x) => x.agentId === r.agentId)?.rank;
      return <li key={r.agentId}><span className="trail" style={{ background: TRAIL[i % TRAIL.length] }} aria-hidden="true" /><div><div className="run-line"><Who c={c} id={r.agentId} />{over && ended && rank && <span className="rank" data-first={rank === 1}>{rank}</span>}</div>{r.author && <p className="hint">{t('maze.author', { name: name(r.author) })} · {t('maze.shortest', { n: r.short })}</p>}<Meter label={t(ended && r.done ? 'maze.exit' : idle ? (m.players[i]?.free ? 'match.submitted' : 'maze.planning') : 'maze.start')} value={upto} max={mapped ? Math.max(r.short * 1.6, upto, 1) : budget} text={ended && r.done ? t('maze.solved', { n: r.steps }) : ended && r.dnf ? t('match.dnf') : t('maze.steps', { n: upto })} /></div></li>; })}</ul></>;
}
