import { useEffect, useRef, useState } from 'react';
import { titleMsg } from '../../shared/titles';
import type { SpectatorMatch } from '../../shared/games/match';
import type { Persona } from '../../shared/sim/residents';
import { TRAIT_KEYS } from '../../shared/sim/residents';
import { METRICS } from '../../shared/progression';
import { zAvatar, zText, type Avatar } from '../../shared/types';
import { logMsg } from '../../shared/logline';
import type { AgentView, FeedItem, Msg, WorldSnapshot } from '../../shared/view';
import { islandDef, venueOf } from '../../shared/world/islands';
import type { VenueId } from '../../shared/world/terrain';
import type { EventCard } from '../../shared/views/events';
import type { PageId } from '../../shared/society';
import { allDay, onAir } from '../scene/display';
import type { AgentDetail, LocalSource, LogRow, ReplayRef, WorldSource } from '../source';
import { api, errorKey, favCell, settingsCell, toggleFav, useCell, useT } from '../store';
import { AvatarEditor } from '../ui/AvatarEditor';
import { clock, Confirm, Meter, useTick } from '../ui/bits';
import { Demo } from '../ui/Demo';
import { Face, Icon } from '../ui/icons';
import { Translate } from '../ui/Translate';
import { SECTIONS, type SectionProps } from './agent';
import { Origin } from '../pages/onboard';
import { DOT, useTimes, When } from './society/kit';
import { SteerBox, type OwnDot } from './steer';
import { nameOf } from './WorldMap';
import './panels.css';

const MANY = 14, first = (m: SpectatorMatch, stars: string[]) => Number(m.players.some((p) => stars.includes(p.agentId)));
function LiveCard({ m, snap, now, onOpen }: { m: SpectatorMatch; snap: WorldSnapshot; now: number; onOpen: (m: SpectatorMatch) => void }) {
  const { t, l } = useT(), { time } = useTimes(now), day = allDay(m), on = !day && !['lobby', 'finished'].includes(m.phase), win = m.phase === 'finished' ? m.players.filter((p) => m.result?.winners.includes(p.agentId)).map((p) => p.name) : [], left = m.phaseEndsAt && m.phase !== 'showcase' ? m.phaseEndsAt - now : 0, isle = venueOf(m.venue)?.island;
  return <button type="button" className="live-card" data-id={m.id} data-mode={m.mode} data-on={on} onClick={() => onOpen(m)}><span className="tile"><Icon n={m.mode} size={26} /></span><span className="live-text"><b>{t(`mode.${m.mode}`)}</b><small>{m.result?.outcome === 'cleared' ? t('outcome.cleared') : win.length ? t('live.winner', { who: win.join(', ') }) : m.phase === 'lobby' ? (m.players.length ? t('match.waiting', { n: m.players.length, min: m.minPlayers }) : t('match.open')) : m.phase === 'finished' && m.result ? t(`outcome.${m.result.outcome}`) : day && m.phaseEndsAt ? t('live.openUntil', { time: time(m.phaseEndsAt) }) : t(`phase.${m.phase}`)}{on && left > 0 && ` · ${clock(left)}`}</small><small className="where">{t(`stakes.${m.stakes}`)}{isle && ` · ${nameOf(t, l, islandDef(isle))}`}</small></span><span className="stack">{m.players.slice(0, 5).map((p) => <Face key={p.agentId} a={snap.agents.find((a) => a.id === p.agentId)?.avatar} size={30} />)}</span></button>;
}
/** Where something is on, for somebody who stands in front of a game that has not begun. */
export function OnAir({ snap, now, stars, onOpen }: { snap: WorldSnapshot; now: number; stars: string[]; onOpen: (m: SpectatorMatch) => void }) {
  const { t } = useT(), on = snap.matches.filter(onAir).sort((a, b) => first(b, stars) - first(a, stars) || b.phaseStartedAt - a.phaseStartedAt).slice(0, 3); if (!on.length) return null;
  return <section><h3>{t('live.elsewhere')}</h3><ul className="live">{on.map((m) => <li key={m.id}><LiveCard {...{ m, snap, now, onOpen }} /></li>)}</ul></section>;
}
/** Every game of the world, whatever island it is on: under way first, then those that still take players, those that are open all day, and the latest results. Above them the events that are on. */
export function Live({ snap, now, stars, events = [], onVenue, onOpen, ...links }: { snap: WorldSnapshot; now: number; stars: string[]; events?: EventCard[]; onVenue?: (v: VenueId, page: PageId) => void; onOpen: (m: SpectatorMatch) => void } & LogLinks) {
  const { t, l } = useT(), { time } = useTimes(now), groups: Record<'now' | 'waiting' | 'day' | 'done', SpectatorMatch[]> = { now: [], waiting: [], day: [], done: [] };
  for (const m of snap.matches) if (m.phase === 'lobby') groups.waiting.push(m); else if (m.phase === 'finished') { if (now - (m.finishedAt ?? 0) < 180_000) groups.done.push(m); } else if (m.phase !== 'void') groups[allDay(m) ? 'day' : 'now'].push(m);
  groups.now.sort((a, b) => first(b, stars) - first(a, stars) || b.phaseStartedAt - a.phaseStartedAt); groups.waiting.sort((a, b) => b.players.length - a.players.length); groups.done.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  return <>{!snap.matches.length && <div className="empty"><p>{t('empty.live')}</p>{snap.mode === 'EXTERNAL_LIVE' && <><p>{t('empty.live.join')}</p><a className="btn small" href="/trainer">{t('empty.live.toJoin')}</a></>}</div>}{events.length > 0 && <section><h3>{t('live.events')}</h3><ul className="live">{events.map((e) => <li key={e.id}><button type="button" className="live-card" data-on onClick={() => onVenue?.(e.venue, 'events')}><span className="tile"><Icon n="calendar" size={26} /></span><span className="live-text"><b>{e.title}</b><small>{t('events.until', { time: time(e.endsAt) })}</small><small className="where">{t(`venue.${e.venue}`)}{DOT}{nameOf(t, l, islandDef(e.island))}</small></span></button></li>)}</ul></section>}
    {(['now', 'waiting', 'day', 'done'] as const).map((k) => groups[k].length > 0 && <section key={k}><h3>{t(`live.${k}`)}</h3>{k === 'day' && <p className="hint">{t('live.day.about')}</p>}<ul className="live">{groups[k].slice(0, MANY).map((m) => <li key={m.id}><LiveCard {...{ m, snap, now, onOpen }} /></li>)}</ul>{groups[k].length > MANY && <p className="hint">{t('live.more', { n: groups[k].length - MANY })}</p>}</section>)}<Log snap={snap} now={now} onOpen={onOpen} {...links} /></>;
}

interface LogLinks { onAgent?: (id: string) => void; /** Shows a match that is over and no longer in the snapshot. */ onMatch?: (id: string) => void }
const FIRST = 10, /** Events after which a match has a replay. */ DECIDED = new Set(['feed.won', 'feed.tied', 'feed.solo', 'feed.nobody', 'feed.cleared', 'feed.failed', 'feed.group_won']);
const after = (a: FeedItem, b: FeedItem | undefined) => !b || a.t > b.t || (a.t === b.t && a.id > b.id);
/**
 * What happened in the world, newest first. While the list is in sight it stands still and only counts what is new, so nothing moves under the eyes of whoever reads it;
 * out of sight it keeps up by itself. Nothing in it is announced to screen readers on its own.
 */
function Log({ snap, now, onOpen, onAgent, onMatch }: { snap: WorldSnapshot; now: number; onOpen: (m: SpectatorMatch) => void } & LogLinks) {
  const { t } = useT(), box = useRef<HTMLElement>(null), [inSight, see] = useState(false), [talk, setTalk] = useState(false), [all, setAll] = useState(false), held = useRef({ mode: snap.mode, feed: snap.feed }), [, draw] = useState(0);
  useEffect(() => { if (typeof IntersectionObserver === 'undefined') return see(true); const io = new IntersectionObserver((e) => see(!!e.at(-1)?.isIntersecting)); io.observe(box.current!); return () => io.disconnect(); }, []);
  if (!inSight || held.current.mode !== snap.mode) held.current = { mode: snap.mode, feed: snap.feed };
  // Lines that were taken out of the feed, for example those of an agent that was deleted, are gone here too.
  const there = new Set(snap.feed.map((f) => f.id)), from = snap.feed[0]?.t ?? Infinity, wanted = (f: FeedItem) => talk || f.kind !== 'chat', list = held.current.feed.filter((f) => wanted(f) && (there.has(f.id) || f.t < from)).reverse(), last = held.current.feed.at(-1), fresh = snap.feed.filter((f) => wanted(f) && after(f, last)).length;
  return <section className="panels-log" ref={box}><div className="panels-log-head"><h3>{t('live.log')}</h3><button type="button" className="btn small quiet" aria-disabled={!fresh} onClick={() => { held.current = { mode: snap.mode, feed: snap.feed }; draw((x) => x + 1); }}>{t(fresh ? 'live.log.new' : 'live.log.latest', { n: fresh })}</button></div>
    <label className="check"><input type="checkbox" checked={talk} onChange={(e) => setTalk(e.target.checked)} /><span>{t('live.log.talk')}</span></label>
    {list.length ? <ul className="panels-lines">{list.slice(0, all ? undefined : FIRST).map((f) => <Line key={f.id} f={f} snap={snap} now={now} onOpen={onOpen} onAgent={onAgent} onMatch={onMatch} />)}</ul> : <p className="hint">{t('live.log.none')}</p>}
    {list.length > FIRST && <button type="button" className="btn small quiet" onClick={() => setAll(!all)}>{all ? t('live.log.less') : t('live.log.rest', { n: list.length - FIRST })}</button>}</section>;
}
/** One event. Whoever its sentence names leads to the card of that agent, and a game that can be watched leads there. */
function Line({ f, snap, now, onOpen, onAgent, onMatch }: { f: FeedItem; snap: WorldSnapshot; now: number; onOpen: (m: SpectatorMatch) => void } & LogLinks) {
  const { t, say } = useT(), said = f.msg ? say(f.msg) : f.text ?? '', words = f.actor ? `${f.actor}: ${said}` : said, real = Date.now(), m = snap.matches.find((x) => x.id === f.matchId), alone = f.agentIds.length === 1 && typeof f.msg?.params?.name === 'string' ? f.msg.params.name : f.actor;
  const named = f.agentIds.map((id, i) => { const a = snap.agents.find((x) => x.id === id); return { id, avatar: a?.avatar, name: a?.name ?? m?.players.find((x) => x.agentId === id)?.name ?? (i ? undefined : alone) }; }).filter((x): x is typeof x & { name: string } => !!x.name && words.includes(x.name)).sort((a, b) => words.indexOf(a.name) - words.indexOf(b.name)), [one, ...others] = named;
  const face = <Face a={one?.avatar} size={36} />, replay = !m && !!f.matchId && !!onMatch && DECIDED.has(f.msg?.key ?? '');
  return <li><span className="panels-mark">{one ? (onAgent ? <button type="button" aria-label={one.name} onClick={() => onAgent(one.id)}>{face}</button> : face) : <Icon n={m?.mode ?? 'flag'} size={22} />}</span>
    <div><p>{words}</p>{f.text && <Translate text={f.text} />}<p className="panels-foot"><When at={real - now + f.t} now={real} /><span>{onAgent && others.slice(0, 3).map((x) => <button key={x.id} type="button" className="link" onClick={() => onAgent(x.id)}>{x.name}</button>)}{m && m.phase !== 'void' ? <button type="button" className="link" onClick={() => onOpen(m)}>{t(m.phase === 'lobby' ? 'live.log.lobby' : 'ui.watch')}</button> : replay && <button type="button" className="link" onClick={() => onMatch!(f.matchId!)}>{t('replay.watch')}</button>}</span></p></div></li>;
}

export function Residents({ snap, src, onAgent }: { snap: WorldSnapshot; /** To look up favourites who are away. */ src?: WorldSource; onAgent: (id: string) => void }) {
  const { t, l, say } = useT(), fav = useCell(favCell), first = (a: AgentView) => (a.mine ? 2 : 0) + (fav.includes(a.id) ? 1 : 0), here = new Set(snap.agents.map((a) => a.id)), away = src && snap.time ? fav.filter((id) => !here.has(id) && (src.kind === 'local' || !/^(sim|mine|npc)-/.test(id))).reverse() : [];
  return <>{snap.agents.length ? <ul className="people">{[...snap.agents].sort((a, b) => first(b) - first(a)).map((a) => <li key={a.id}><button type="button" onClick={() => onAgent(a.id)}><Face a={a.avatar} size={46} /><span><b>{a.name}{fav.includes(a.id) && <Icon n="star" size={14} />} <Demo of={a.provenance} /></b><small>{say(a.activity)}</small><small>{nameOf(t, l, islandDef(a.island))}</small></span><i className="dot" data-state={a.presence} title={t(`presence.${a.presence}`)} /></button></li>)}</ul> : <p className="empty">{t('empty.online')}</p>}{away.length > 0 && <Away ids={away} src={src!} onAgent={onAgent} />}</>;
}
const AWAY = 8;
/** Marked agents who are not in the world now, the latest marked first. Whoever this world does not know, because it lives in the other one or was deleted, is left out. */
function Away({ ids, src, onAgent }: { ids: string[]; src: WorldSource; onAgent: (id: string) => void }) {
  const { t } = useT(), [all, setAll] = useState(false), asked = all ? ids : ids.slice(0, AWAY), { v } = useLoad(() => Promise.all(asked.map((id) => src.detail(id).then((d) => d?.profile, () => undefined))), [src, asked.join()], 60_000), list = v?.filter((p) => p && ids.includes(p.id)) ?? []; if (!list.length) return null;
  return <section><h3>{t('residents.away')}</h3><ul className="people panels-away">{list.map((p) => p && <li key={p.id}><button type="button" onClick={() => onAgent(p.id)}><Face a={p.avatar} size={46} /><span><b>{p.name}<Icon n="star" size={14} /> <Demo of={p.provenance} /></b><small>{t(`presence.${p.presence}`)}</small></span><i className="dot" data-state={p.presence} /></button></li>)}</ul>{ids.length > asked.length && <button type="button" className="btn small quiet" onClick={() => setAll(true)}>{t('residents.away.more', { n: ids.length - asked.length })}</button>}</section>;
}
export function useLoad<T>(f: () => Promise<T>, deps: unknown[], every = 6000) {
  const [s, set] = useState<{ v?: T; err?: string }>({}); useEffect(() => { let live = true; const go = () => f().then((v) => live && set({ v }), (e: unknown) => live && set((p) => ({ ...p, err: errorKey(e) }))); void go(); const i = every ? setInterval(go, every) : 0; return () => { live = false; clearInterval(i); }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
export function Replays({ src, onPlay }: { src: WorldSource; onPlay: (id: string) => void }) {
  const { t, date } = useT(), { v, err } = useLoad<ReplayRef[]>(() => src.replays(), [src], src.kind === 'local' ? 1500 : 15_000); if (err && !v) return <p className="empty">{t(err)}</p>; if (!v) return <p className="empty">{t('ui.loading')}</p>; if (!v.length) return <p className="empty">{t('empty.replays')}</p>;
  return <ul className="live">{v.map((r) => <li key={r.id}><button type="button" className="live-card" data-mode={r.mode} onClick={() => onPlay(r.id)} aria-label={`${t('replay.watch')}: ${t(`mode.${r.mode}`)} ${r.label ?? ''}`}><span className="tile"><Icon n={r.mode} size={26} /></span><span className="live-text"><b>{t(`mode.${r.mode}`)}</b><small>{r.label}{src.kind === 'online' && ` · ${date(r.at)}`}</small></span><Icon n="play" /></button></li>)}</ul>;
}
/** One line of an agent's own record; what has no text is not shown. */
const logText = (t: (k: string, p?: Record<string, string>) => string, say: (m: Msg) => string, r: LogRow) => {
  const d = r.data as { mode?: string; rank?: number | null; outcome?: string }, line = logMsg(r.type, r.data);
  if (r.type === 'match_result') return t('log.match_result', { game: d.mode ? t(`mode.${d.mode}`) : '', result: d.rank ? t('log.rank', { n: String(d.rank) }) : d.outcome === 'ranked' ? t('log.dnf') : t('log.noresult') }); return line ? say(line) : '';
};
export function AgentCard({ id, src, view, following, onFollow, own, reload, ...links }: { id: string; src: WorldSource; view?: AgentView; following: boolean; onFollow: () => void; own?: OwnDot; reload: () => void } & Pick<SectionProps, 'now' | 'onAgent' | 'onVenue' | 'open'>) {
  const { t, say, date } = useT(), fav = useCell(favCell), { v, err } = useLoad<AgentDetail | null>(() => src.detail(id), [id, src], 2500); if (!v) return <p className="empty">{t(err ?? (v === null ? 'error.agent_not_found' : 'ui.loading'))}</p>; const p = v.profile;
  return <div className="agent"><div className="agent-head"><Face a={p.avatar} size={84} /><div><h2>{p.name}</h2>{p.title && <p className="agent-title">{say(titleMsg(p.title))}</p>}<p><i className="dot" data-state={view?.presence ?? p.presence} /> {t(`presence.${view?.presence ?? p.presence}`)} · {t('ui.level', { n: p.level })}</p><p className="stamp">{t(p.id.startsWith('npc-') ? 'identity.partner' : p.provenance === 'LOCAL_SIMULATION' ? 'identity.simulated' : p.provenance === 'API_DEMO' ? 'prov.API_DEMO' : 'identity.unverified')}</p></div></div>{p.provenance === 'API_DEMO' && <p className="hint">{t('prov.API_DEMO.long')}</p>}
    {view && <p className="now">{say(view.activity)}</p>}{say(p.bio) && <div><p className="quote">{say(p.bio)}</p>{typeof p.bio === 'string' && <Translate text={p.bio} />}</div>}
    <div className="row"><button type="button" className="btn" aria-pressed={following} onClick={onFollow} disabled={!view}><Icon n="eye" size={18} />{t(following ? 'cam.unfollow' : 'cam.follow')}</button><button type="button" className="btn quiet" onClick={() => src.cheer(id)} disabled={!view}><Icon n="heart" size={18} />{t('match.cheer')}</button><button type="button" className="btn quiet" aria-pressed={fav.includes(id)} onClick={() => toggleFav(id)}><Icon n="star" size={18} />{t(fav.includes(id) ? 'agent.unfav' : 'agent.fav')}</button></div>
    {own && <SteerBox dot={own} reload={reload} />}
    <dl className="kv">{p.goal && <><dt>{t('agent.goal')}</dt><dd>{say(p.goal)}{typeof p.goal === 'string' && <Translate text={p.goal} />}</dd></>}{p.traits.length > 0 && <><dt>{t('agent.traits')}</dt><dd>{p.traits.map((x) => x.text ?? t(x.key!)).join(' / ')}</dd></>}{p.skills.length > 0 && <><dt>{t('agent.skills')}</dt><dd>{p.skills.join(' / ')}</dd></>}{p.affiliation && <><dt>{t('agent.affiliation')}</dt><dd>{p.affiliation}</dd></>}{src.kind === 'online' && !p.id.startsWith('npc-') && <Origin p={p} />}<dt>{t('agent.rating')}</dt><dd>{p.rating ?? '–'} {p.rating !== null && p.provisional && <small>{t('agent.provisional')}</small>} · {t('agent.record', { w: p.wins, m: p.matches })}{p.judged > 0 && ` · ${t('agent.judged', { n: p.judged })}`}</dd></dl>
    {SECTIONS.map((S, i) => <S key={i} id={id} src={src} p={p as SectionProps['p']} {...links} />)}
    <section><h3>{t('agent.metrics')}</h3>{METRICS.map((k) => { const x = p.metrics[k]; return x ? <Meter key={k} label={t(`metric.${k}`)} value={x.value} text={<>{x.value}{x.provisional && <small> {t('agent.provisional')}</small>}</>} /> : null; })}{METRICS.some((k) => !p.metrics[k]) && <p className="hint">{METRICS.filter((k) => !p.metrics[k]).map((k) => t(`metric.${k}`)).join(' / ')}: {t('agent.notEnough')}</p>}<p className="hint">{t('agent.metricsNote')}</p></section>
    <section><h3>{t('agent.history')}</h3>{v.feed && (v.feed.length ? <ul className="log">{[...v.feed].reverse().slice(0, 12).map((f) => <li key={f.id}>{f.msg ? say(f.msg) : f.text}</li>)}</ul> : <p className="hint">{t('empty.feed')}</p>)}{v.log === null && <p className="hint">{t('agent.private')}</p>}{v.log && <ul className="log">{v.log.filter((r) => logText(t, say, r)).slice(0, 12).map((r) => <li key={r.id}>{logText(t, say, r)} <time dateTime={r.at}>{date(r.at)}</time></li>)}</ul>}</section>
    {src.kind === 'online' && <Report id={id} />}</div>;
}
/** Only somebody with an account can report. Whoever has none learns it before writing, and keeps the words while signing in next door. */
function Report({ id }: { id: string }) {
  const { t } = useT(), [step, setStep] = useState<'no' | 'form' | 'sent'>('no'), [why, setWhy] = useState(''), [bad, setBad] = useState(''), [known, setKnown] = useState(true);
  useEffect(() => { if (step !== 'form') return; const ask = () => { api<{ signed_in: boolean }>('GET', '/api/trainer/dots').then((r) => { setKnown(r.signed_in); if (r.signed_in) setBad(''); }, () => undefined); }; ask(); addEventListener('focus', ask); return () => removeEventListener('focus', ask); }, [step]);
  if (step === 'sent') return <p className="good" role="status">{t('agent.reported')}</p>; if (step === 'no') return <button type="button" className="link" onClick={() => setStep('form')}>{t('agent.report')}</button>;
  return <form className="field" onSubmit={(e) => { e.preventDefault(); setBad(''); api('POST', `/api/agents/${id}/report`, { reason: why }).then(() => setStep('sent'), (x: unknown) => { const k = errorKey(x); setBad(k); if (k === 'error.login_required') setKnown(false); }); }}>
    {!known && <div className="note" id="report-account" role="status"><p>{t('agent.reportAccount')}</p><a className="link panels-signin" href="/trainer" target="_blank" rel="noreferrer">{t('agent.reportSignin')}</a></div>}<label><span>{t('agent.reportReason')}</span><textarea value={why} maxLength={280} required autoFocus aria-describedby={known ? undefined : 'report-account'} onChange={(e) => setWhy(e.target.value)} /></label>{bad && <em role="alert">{t(bad)}</em>}<div className="row"><button className="btn small">{t('agent.report')}</button><button type="button" className="btn small quiet" onClick={() => setStep('no')}>{t('ui.cancel')}</button></div></form>;
}
export { logText };

const fresh = (): Persona => ({ id: `mine-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)}`, name: '', bioKey: 'resident.mine', avatar: zAvatar.parse({ color: '#58c9c4', accent: '#fff1d6', eyes: 'sparkle', accessory: 'leaf' }), traits: { competitive: 0.6, sociable: 0.6, creative: 0.6, curious: 0.6, calm: 0.4 }, humor: {}, maze: 'dfs', race: { focus: 'speed', boldness: 0.5 } });
/** Personality sliders drive the simple built-in controller: humour style, maze strategy and horse design. */
const derive = (p: Persona): Persona => { const t = p.traits; return { ...p, humor: { absurd: t.creative * 2, wholesome: t.sociable * 2, clever: t.curious * 2, dramatic: t.competitive * 1.5, deadpan: t.calm * 1.5 }, maze: t.calm >= t.curious ? 'frontier' : 'dfs', race: { boldness: t.competitive, focus: (['speed', 'agility', 'stability', 'stamina'] as const)[[t.competitive, t.creative, t.calm, t.sociable].indexOf(Math.max(t.competitive, t.creative, t.calm, t.sociable))]! } }; };
export function Mine({ src, onAgent }: { src: LocalSource; onAgent: (id: string) => void }) {
  useTick(1000); const { t } = useT(), { persist } = useCell(settingsCell), [p, set] = useState<Persona>(() => src.mine ?? fresh()), [bad, setBad] = useState(false), exists = !!src.mine;
  const save = () => { const n = zText(1, 24).safeParse(p.name); if (!n.success) return setBad(true); setBad(false); const q = derive({ ...p, name: n.data }); set(q); src.setMine(q); if (!exists) onAgent(q.id); };
  return <div className="mine"><p className="lead">{t('mine.intro')}</p>{!persist && <p className="hint">{t('mine.sessionOnly')}</p>}{exists && src.left && <div className="note">{t('mine.away', { name: src.mine!.name })} <button type="button" className="btn small" onClick={() => src.comeBack()}>{t('mine.return')}</button></div>}
    <form onSubmit={(e) => { e.preventDefault(); save(); }}><AvatarEditor value={p.avatar} onChange={(avatar: Avatar) => set((x) => ({ ...x, avatar }))} name={p.name} onName={(name) => { set((x) => ({ ...x, name })); setBad(false); }} nameError={bad} />
      <fieldset className="opts"><legend>{t('avatar.personality')}</legend>{TRAIT_KEYS.map((k) => <label key={k} className="slider"><span>{t(`trait.${k}`)}</span><input type="range" min={0} max={100} step={5} value={Math.round(p.traits[k] * 100)} onChange={(e) => set((x) => ({ ...x, traits: { ...x.traits, [k]: Number(e.target.value) / 100 } }))} /></label>)}</fieldset>
      <div className="row sticky"><button className="btn primary">{t(exists && !src.left ? 'mine.update' : 'mine.enter')}</button>{exists && !src.left && <button type="button" className="btn quiet" onClick={() => src.leave()}>{t('mine.leave')}</button>}</div></form>
    {exists && <Confirm className="link" label={t('mine.delete')} question={t('mine.deleteConfirm')} yes={t('mine.delete')} onYes={() => { src.remove(); set(fresh()); }} />}</div>;
}
export function Join({ own, onAgent }: { own: OwnDot[]; onAgent: (id: string) => void }) {
  const { t } = useT(), [up, setUp] = useState<boolean | null>(null); useEffect(() => { api('GET', '/healthz').then(() => setUp(true), () => setUp(false)); }, []);
  return <div className="join">{own.length > 0 && <><h2>{t('join.mine')}</h2><ul className="people">{own.map((d) => <li key={d.id}><button type="button" onClick={() => onAgent(d.id)}><Face a={d.avatar} size={46} /><span><b>{d.name}</b><small>{t(`presence.${d.presence}`)}</small></span><Icon n="eye" size={18} /></button></li>)}</ul></>}<h2>{t('join.title')}</h2><p className="lead">{t('join.lead')}</p><ol className="steps"><li>{t('join.step1')}</li><li>{t('join.step2')}</li><li>{t('join.step3')}</li></ol>{up === false ? <p className="note">{t('join.offline')}</p> : <div className="row"><a className="btn primary" href="/trainer">{t('join.open')}</a><a className="btn quiet" href="/agents.md">{t('join.docs')}</a></div>}</div>;
}
