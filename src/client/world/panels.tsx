import { useEffect, useState } from 'react';
import { titleMsg } from '../../shared/titles';
import type { SpectatorMatch } from '../../shared/games/match';
import type { Persona } from '../../shared/sim/residents';
import { TRAIT_KEYS } from '../../shared/sim/residents';
import { METRICS } from '../../shared/progression';
import { zAvatar, zText, type Avatar } from '../../shared/types';
import type { AgentView, WorldSnapshot } from '../../shared/view';
import { islandDef, venueOf } from '../../shared/world/islands';
import type { AgentDetail, LocalSource, LogRow, ReplayRef, WorldSource } from '../source';
import { api, errorKey, favCell, hasKey, settingsCell, toggleFav, useCell, useT } from '../store';
import { AvatarEditor } from '../ui/AvatarEditor';
import { clock, Confirm, Meter, useTick } from '../ui/bits';
import { Face, Icon } from '../ui/icons';
import { SECTIONS, type SectionProps } from './agent';
import { Origin } from '../pages/onboard';
import { SteerBox, type OwnDot } from './steer';
import { nameOf } from './WorldMap';

const MANY = 14;
/** Every game of the world, whatever island it is on: under way first, then those that still take players, then the latest results. */
export function Live({ snap, now, stars, onOpen }: { snap: WorldSnapshot; now: number; stars: string[]; onOpen: (m: SpectatorMatch) => void }) {
  const { t, l } = useT(), faces = new Map(snap.agents.map((a) => [a.id, a.avatar])), mine = (m: SpectatorMatch) => Number(m.players.some((p) => stars.includes(p.agentId))), groups: Record<'now' | 'waiting' | 'done', SpectatorMatch[]> = { now: [], waiting: [], done: [] };
  for (const m of snap.matches) if (m.phase === 'lobby') groups.waiting.push(m); else if (m.phase === 'finished') { if (now - (m.finishedAt ?? 0) < 180_000) groups.done.push(m); } else if (m.phase !== 'void') groups.now.push(m);
  groups.now.sort((a, b) => mine(b) - mine(a) || b.phaseStartedAt - a.phaseStartedAt); groups.waiting.sort((a, b) => b.players.length - a.players.length); groups.done.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const row = (m: SpectatorMatch) => {
    const on = !['lobby', 'finished'].includes(m.phase), win = m.phase === 'finished' ? m.players.filter((p) => m.result?.winners.includes(p.agentId)).map((p) => p.name) : [], left = m.phaseEndsAt && m.phase !== 'showcase' ? m.phaseEndsAt - now : 0, isle = venueOf(m.venue)?.island;
    return <li key={m.id}><button type="button" className="live-card" data-mode={m.mode} data-on={on} onClick={() => onOpen(m)}><span className="tile"><Icon n={m.mode} size={26} /></span><span className="live-text"><b>{t(`mode.${m.mode}`)}</b><small>{win.length ? `${t('match.winner')}: ${win.join(', ')}` : m.phase === 'lobby' ? (m.players.length ? t('match.waiting', { n: m.players.length, min: m.minPlayers }) : t('match.open')) : m.phase === 'finished' && m.result ? t(`outcome.${m.result.outcome}`) : t(`phase.${m.phase}`)}{on && left > 0 && ` · ${clock(left)}`}</small><small className="where">{t(`stakes.${m.stakes}`)}{isle && ` · ${nameOf(t, l, islandDef(isle))}`}</small></span><span className="stack">{m.players.slice(0, 5).map((p) => <Face key={p.agentId} a={faces.get(p.agentId)} size={30} />)}</span></button></li>;
  };
  if (!snap.matches.length) return <p className="empty">{t('empty.live')}</p>;
  return <>{(['now', 'waiting', 'done'] as const).map((k) => groups[k].length > 0 && <section key={k}><h3>{t(`live.${k}`)}</h3><ul className="live">{groups[k].slice(0, MANY).map(row)}</ul>{groups[k].length > MANY && <p className="hint">{t('live.more', { n: groups[k].length - MANY })}</p>}</section>)}</>;
}
export function Residents({ snap, onAgent }: { snap: WorldSnapshot; onAgent: (id: string) => void }) {
  const { t, l, say } = useT(), fav = useCell(favCell); if (!snap.agents.length) return <p className="empty">{t('empty.online')}</p>; const first = (a: AgentView) => (a.mine ? 2 : 0) + (fav.includes(a.id) ? 1 : 0);
  return <ul className="people">{[...snap.agents].sort((a, b) => first(b) - first(a)).map((a) => <li key={a.id}><button type="button" onClick={() => onAgent(a.id)}><Face a={a.avatar} size={46} /><span><b>{a.name}{fav.includes(a.id) && <Icon n="star" size={14} />}</b><small>{say(a.activity)}</small><small>{nameOf(t, l, islandDef(a.island))}</small></span><i className="dot" data-state={a.presence} title={t(`presence.${a.presence}`)} /></button></li>)}</ul>;
}
export function useLoad<T>(f: () => Promise<T>, deps: unknown[], every = 6000) {
  const [s, set] = useState<{ v?: T; err?: string }>({}); useEffect(() => { let live = true; const go = () => f().then((v) => live && set({ v }), (e: unknown) => live && set((p) => ({ ...p, err: errorKey(e) }))); void go(); const i = every ? setInterval(go, every) : 0; return () => { live = false; clearInterval(i); }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
export function Replays({ src, onPlay }: { src: WorldSource; onPlay: (id: string) => void }) {
  const { t, date } = useT(), { v, err } = useLoad<ReplayRef[]>(() => src.replays(), [src], src.kind === 'local' ? 1500 : 15_000); if (err && !v) return <p className="empty">{t(err)}</p>; if (!v) return <p className="empty">{t('ui.loading')}</p>; if (!v.length) return <p className="empty">{t('empty.replays')}</p>;
  return <ul className="live">{v.map((r) => <li key={r.id}><button type="button" className="live-card" data-mode={r.mode} onClick={() => onPlay(r.id)} aria-label={`${t('replay.watch')}: ${t(`mode.${r.mode}`)} ${r.label ?? ''}`}><span className="tile"><Icon n={r.mode} size={26} /></span><span className="live-text"><b>{t(`mode.${r.mode}`)}</b><small>{r.label}{src.kind === 'online' && ` · ${date(r.at)}`}</small></span><Icon n="play" /></button></li>)}</ul>;
}
/** One line of an agent's own record. Every plain value of the record may appear in its text (log.<type>); what has no text is not shown. */
const logText = (t: (k: string, p?: Record<string, string>) => string, r: LogRow) => {
  const d = r.data as { mode?: string; rank?: number | null; goal?: string; outcome?: string }, game = d.mode ? t(`mode.${d.mode}`) : '', plain = Object.fromEntries(Object.entries(r.data).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => [k, String(v)]));
  if (r.type === 'match_result') return t('log.match_result', { game, result: d.rank ? t('log.rank', { n: String(d.rank) }) : d.outcome === 'ranked' ? t('log.dnf') : t('log.noresult') }); return hasKey(`log.${r.type}`) ? t(`log.${r.type}`, { ...plain, game, goal: d.goal ?? '' }) : '';
};
export function AgentCard({ id, src, view, following, onFollow, own, reload, ...links }: { id: string; src: WorldSource; view?: AgentView; following: boolean; onFollow: () => void; own?: OwnDot; reload: () => void } & Pick<SectionProps, 'now' | 'onAgent' | 'onVenue' | 'open'>) {
  const { t, say, date } = useT(), fav = useCell(favCell), { v, err } = useLoad<AgentDetail | null>(() => src.detail(id), [id, src], 2500), [report, setReport] = useState<'no' | 'form' | 'sent'>('no'), [why, setWhy] = useState(''), [bad, setBad] = useState(''); if (!v) return <p className="empty">{t(err ?? (v === null ? 'error.agent_not_found' : 'ui.loading'))}</p>; const p = v.profile;
  return <div className="agent"><div className="agent-head"><Face a={p.avatar} size={84} /><div><h2>{p.name}</h2>{p.title && <p className="agent-title">{say(titleMsg(p.title))}</p>}<p><i className="dot" data-state={view?.presence ?? p.presence} /> {t(`presence.${view?.presence ?? p.presence}`)} · {t('ui.level', { n: p.level })}</p><p className="stamp">{t(p.id.startsWith('npc-') ? 'identity.partner' : p.provenance === 'LOCAL_SIMULATION' ? 'identity.simulated' : 'identity.unverified')}</p></div></div>
    {view && <p className="now">{say(view.activity)}</p>}{say(p.bio) && <p className="quote">{say(p.bio)}</p>}
    <div className="row"><button type="button" className="btn" aria-pressed={following} onClick={onFollow} disabled={!view}><Icon n="eye" size={18} />{t(following ? 'cam.unfollow' : 'cam.follow')}</button><button type="button" className="btn quiet" onClick={() => src.cheer(id)} disabled={!view}><Icon n="heart" size={18} />{t('match.cheer')}</button><button type="button" className="btn quiet" aria-pressed={fav.includes(id)} onClick={() => toggleFav(id)}><Icon n="star" size={18} />{t(fav.includes(id) ? 'agent.unfav' : 'agent.fav')}</button></div>
    {own && <SteerBox dot={own} reload={reload} />}
    <dl className="kv">{p.goal && <><dt>{t('agent.goal')}</dt><dd>{say(p.goal)}</dd></>}{p.traits.length > 0 && <><dt>{t('agent.traits')}</dt><dd>{p.traits.map((x) => x.text ?? t(x.key!)).join(' / ')}</dd></>}{p.skills.length > 0 && <><dt>{t('agent.skills')}</dt><dd>{p.skills.join(' / ')}</dd></>}{p.affiliation && <><dt>{t('agent.affiliation')}</dt><dd>{p.affiliation}</dd></>}{src.kind === 'online' && !p.id.startsWith('npc-') && <Origin p={p} />}<dt>{t('agent.rating')}</dt><dd>{p.rating ?? '–'} {p.rating !== null && p.provisional && <small>{t('agent.provisional')}</small>} · {t('agent.record', { w: p.wins, m: p.matches })}{p.judged > 0 && ` · ${t('agent.judged', { n: p.judged })}`}</dd></dl>
    {SECTIONS.map((S, i) => <S key={i} id={id} src={src} p={p as SectionProps['p']} {...links} />)}
    <section><h3>{t('agent.metrics')}</h3>{METRICS.map((k) => { const x = p.metrics[k]; return x ? <Meter key={k} label={t(`metric.${k}`)} value={x.value} text={<>{x.value}{x.provisional && <small> {t('agent.provisional')}</small>}</>} /> : null; })}{METRICS.some((k) => !p.metrics[k]) && <p className="hint">{METRICS.filter((k) => !p.metrics[k]).map((k) => t(`metric.${k}`)).join(' / ')}: {t('agent.notEnough')}</p>}<p className="hint">{t('agent.metricsNote')}</p></section>
    <section><h3>{t('agent.history')}</h3>{v.feed && (v.feed.length ? <ul className="log">{[...v.feed].reverse().slice(0, 12).map((f) => <li key={f.id}>{f.msg ? say(f.msg) : f.text}</li>)}</ul> : <p className="hint">{t('empty.feed')}</p>)}{v.log === null && <p className="hint">{t('agent.private')}</p>}{v.log && <ul className="log">{v.log.filter((r) => logText(t, r)).slice(0, 12).map((r) => <li key={r.id}>{logText(t, r)} <time dateTime={r.at}>{date(r.at)}</time></li>)}</ul>}</section>
    {src.kind === 'online' && (report === 'sent' ? <p className="good" role="status">{t('agent.reported')}</p> : report === 'form' ? <form className="field" onSubmit={(e) => { e.preventDefault(); api('POST', `/api/agents/${id}/report`, { reason: why }).then(() => setReport('sent'), (x: unknown) => setBad(errorKey(x))); }}><label><span>{t('agent.reportReason')}</span><textarea value={why} maxLength={280} required onChange={(e) => setWhy(e.target.value)} /></label>{bad && <em role="alert">{t(bad)}</em>}<div className="row"><button className="btn small">{t('agent.report')}</button><button type="button" className="btn small quiet" onClick={() => setReport('no')}>{t('ui.cancel')}</button></div></form> : <button type="button" className="link" onClick={() => setReport('form')}>{t('agent.report')}</button>)}</div>;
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
