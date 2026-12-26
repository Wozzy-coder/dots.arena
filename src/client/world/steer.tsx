import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MODES, type Avatar, type Presence } from '../../shared/types';
import { islandDef, islandIds, venueIds } from '../../shared/world/islands';
import { EMOTES } from '../../shared/world/world';
import { api, errorKey, useT } from '../store';
import { Face, Icon } from '../ui/icons';
import { nameOf } from './WorldMap';

export interface Note { text: string; received: boolean; at: number }
export interface OwnDot { id: string; name: string; avatar: Avatar; status: 'active' | 'paused' | 'stopped'; presence: Presence; notes: Note[] }
export interface Own { signedIn: boolean; dots: OwnDot[]; reload: () => void }
/** The signed-in trainer's own agents, refreshed while the page is visible. */
export function useOwn(on: boolean): Own {
  const [s, set] = useState<{ signed_in: boolean; dots: OwnDot[] }>({ signed_in: false, dots: [] }), load = useCallback(() => { void api<{ signed_in: boolean; dots: OwnDot[] }>('GET', '/api/trainer/dots').then(set, () => undefined); }, []);
  useEffect(() => { if (!on) return; load(); const i = setInterval(() => { if (document.visibilityState === 'visible') load(); }, s.signed_in ? 10_000 : 120_000); return () => clearInterval(i); }, [on, load, s.signed_in]);
  return { signedIn: on && s.signed_in, dots: on ? s.dots : [], reload: load };
}
type Steer = { note: string } | { go: string } | { emote: string } | { game: string };
function useSteer(id: string, reload: () => void) {
  const [state, set] = useState<{ ok?: 'note' | 'now'; err?: string; busy?: boolean }>({}), timer = useRef(0);
  const send = (x: Steer) => { set({ busy: true }); return api('POST', `/api/trainer/agents/${id}/${'note' in x ? 'note' : 'steer'}`, x).then(() => { set({ ok: 'note' in x || 'game' in x ? 'note' : 'now' }); clearTimeout(timer.current); timer.current = window.setTimeout(() => set({}), 5000); reload(); return true; }, (e: unknown) => { set({ err: errorKey(e) }); return false; }); };
  return { state, send };
}
export function Receipts({ notes }: { notes: Note[] }) {
  const { t } = useT(); if (!notes.length) return null;
  return <ul className="receipts">{notes.slice(0, 3).map((n) => <li key={n.at} data-ok={n.received}><Icon n={n.received ? 'check' : 'join'} size={15} /><span>{n.text}</span><small>{t(n.received ? 'steer.received' : 'steer.pending')}</small></li>)}</ul>;
}
/** Everything a trainer can tell the Dot. Walking and gestures happen at once; words and game wishes are handed to the Dot, which decides. */
export function SteerBox({ dot, reload }: { dot: Pick<OwnDot, 'id' | 'name' | 'presence' | 'notes'>; reload: () => void }) {
  const { t, l } = useT(), { state, send } = useSteer(dot.id, reload), [text, setText] = useState(''), [isle, setIsle] = useState(islandIds()[0]!), here = !['offline', 'paused'].includes(dot.presence), playing = dot.presence === 'in_match';
  const chips = (label: string, list: readonly string[], prefix: string, make: (v: string) => Steer, off: boolean) => <fieldset className="opts"><legend>{t(label)}</legend><div className="chips">{list.map((v) => <button key={v} type="button" className="chip" disabled={off || state.busy} onClick={() => void send(make(v))}>{t(`${prefix}.${v}`)}</button>)}</div></fieldset>;
  return <section className="steer" aria-label={t('steer.title', { name: dot.name })}><h3>{t('steer.title', { name: dot.name })}</h3>
    <form className="say" onSubmit={(e: FormEvent) => { e.preventDefault(); if (text.trim()) void send({ note: text.trim() }).then((ok) => { if (ok) setText(''); }); }}><input name="note" value={text} maxLength={280} placeholder={t('steer.placeholder')} aria-label={t('steer.placeholder')} autoComplete="off" onChange={(e) => setText(e.target.value)} /><button className="btn small" disabled={!text.trim() || state.busy}>{t('trainer.send')}</button></form>
    <div aria-live="polite">{state.ok && <p className="good">{t(state.ok === 'now' ? 'steer.done' : here ? 'steer.sent' : 'steer.sentAway')}</p>}{state.err && <p className="bad">{t(state.err)}</p>}</div><Receipts notes={dot.notes} />
    {chips('steer.game', MODES, 'mode', (v) => ({ game: v }), false)}<label className="field"><span>{t('steer.island')}</span><select value={isle} onChange={(e) => setIsle(e.target.value)}>{islandIds().map((id) => <option key={id} value={id}>{nameOf(t, l, islandDef(id))}</option>)}</select></label>{chips('steer.go', venueIds(isle), 'venue', (v) => ({ go: v }), !here || playing)}{chips('steer.emote', EMOTES, 'emote', (v) => ({ emote: v }), !here)}
    <p className="hint">{t(here ? (playing ? 'steer.playing' : 'steer.help') : 'steer.away')}</p></section>;
}
/** One line on the arena screen itself. */
export function CommandBar({ dots, reload, onOpen }: { dots: OwnDot[]; reload: () => void; onOpen: (id: string) => void }) {
  const { t } = useT(), [pick, setPick] = useState(''), dot = dots.find((d) => d.id === pick) ?? dots.find((d) => d.presence !== 'offline') ?? dots[0]!, { state, send } = useSteer(dot.id, reload), [text, setText] = useState(''), last = dot.notes[0];
  return <form className="command" aria-label={t('steer.title', { name: dot.name })} onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send({ note: text.trim() }).then((ok) => { if (ok) setText(''); }); }}>
    <button type="button" className="command-face" aria-label={dot.name} onClick={() => onOpen(dot.id)}><Face a={dot.avatar} size={40} /></button>{dots.length > 1 && <select aria-label={t('steer.which')} value={dot.id} onChange={(e) => setPick(e.target.value)}>{dots.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
    <input name="command" value={text} maxLength={280} placeholder={t('steer.to', { name: dot.name })} aria-label={t('steer.to', { name: dot.name })} autoComplete="off" onChange={(e) => setText(e.target.value)} /><button className="btn small primary" disabled={!text.trim() || state.busy}>{t('trainer.send')}</button>
    {(state.err || state.ok || (last && !last.received)) && <p role="status" data-bad={!!state.err}>{t(state.err ?? (last?.received ? 'steer.read' : dot.presence === 'offline' ? 'steer.sentAway' : 'steer.sent'))}</p>}</form>;
}
