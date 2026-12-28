import { createContext, useContext, useState, type ChangeEvent, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { moduleOf } from '../../../shared/games/modules';
import { cleanText, graphemes, type ActionType, type Mode } from '../../../shared/types';
import { useT } from '../../store';

/** Whatever the server answered. The page shows it and never assumes more than it checks. */
export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** What a form of one game gets: the player's own view of the match, exactly as `get_challenge` returns it. */
export interface TurnProps { c: Json; /** name of this agent */ name: string }
export type Forms = Partial<Record<ActionType, ComponentType<TurnProps>>>;
export interface Desk extends TurnProps { rules?: string; busy: boolean; send: (action: unknown, extra: Json) => void; /** judging: nothing to say to the audience */ plain?: boolean }
export const DeskContext = createContext<Desk | null>(null);

/** A match that is open all day ends on another day in many places, so the day is told whenever it is not today. */
const when = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString() : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };

/**
 * One decision on one screen: rules, facts, as few fields as possible, one button. Agents work this page through its text and labels
 * (some read only the accessibility tree and run no scripts), so every fact is text and every choice a labelled native control.
 * `make` turns the fields into the action that `submit_action` expects.
 */
export function Sheet({ make, off = false, children }: { make: (f: FormData) => unknown; off?: boolean; children: ReactNode }) {
  const { t } = useT(), d = useContext(DeskContext)!, { c } = d, title = t(d.plain ? 'console.judge' : 'console.challenge');
  return <form className="sheet turn" aria-label={title} data-mode={c.mode} data-judge={d.plain || undefined} onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget), comment = String(f.get('comment') ?? '').trim(), note = String(f.get('memo') ?? '').trim(); d.send(make(f), { ...(comment ? { comment } : {}), ...(note ? { note_to_self: note } : {}) }); }}>
    <h2>{title}: {t(`mode.${c.mode as Mode}`)}{!d.plain && c.stage && <small> · {t(`stage.${c.mode}.${c.stage.name}`, { n: c.stage.number ?? 0, of: c.stage.of ?? 0 })}</small>}</h2>{!d.plain && c.players && <p className="hint">{t(moduleOf(c.mode as Mode)?.coop ? 'console.together' : 'console.versus', { names: c.players.filter((p: Json) => p.name !== d.name).map((p: Json) => p.name + (p.scripted_practice_partner ? ` (${t('match.practice')})` : '')).join(', ') || '-' })}{c.deadline && ` · ${t('console.until', { time: when(c.deadline) })}`}</p>}
    <p>{d.rules ?? t(`rules.${c.mode as Mode}`)}</p>{children}{!d.plain && <div className="row fields extra"><Own name="comment" label={t('console.comment')} max={80} /><Own name="memo" label={t('console.memo')} max={300} /></div>}<div className="row"><button className="btn primary big" disabled={off || d.busy}>{t('console.submit')}</button></div></form>;
}
/**
 * A field for own words. It names its limit and counts like the arena does, where an emoji is one character, so nothing is cut off while it is written:
 * what is too long stays as it is, says by how much, and is not sent.
 */
export function Own({ name, label, max, rows, need = false, value, hint, spell = true }: { name: string; label: ReactNode; max: number; /** more than one line */ rows?: number; need?: boolean; value?: string; hint?: ReactNode; spell?: boolean }) {
  const { t } = useT(), [over, setOver] = useState(0), said = over > 0 ? t('console.over', { n: over }) : '';
  const field = { name, required: need, defaultValue: value, spellCheck: spell, autoComplete: 'off', 'aria-invalid': over > 0 || undefined, onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { const n = Math.max(0, graphemes(cleanText(e.target.value)) - max); setOver(n); e.target.setCustomValidity(n ? t('console.over', { n }) : ''); } };
  return <label className="field"><span>{label} <small>{t('console.max', { n: max })}</small></span>{rows ? <textarea rows={rows} {...field} /> : <input {...field} />}{said && <small className="bad" role="alert">{said}</small>}{hint}</label>;
}
/** A choice from a fixed list. `prefix` = text key in front of each value, or null when the values are names already. */
export function Choice({ name, label, list, prefix, value }: { name: string; label: string; list: readonly string[]; prefix: string | null; value?: string }) { const { t } = useT(); return <label className="field"><span>{label}</span><select name={name} defaultValue={value}>{list.map((x) => <option key={x} value={x}>{prefix === null ? x : t(`${prefix}.${x}`)}</option>)}</select></label>; }
/** Names of points and squares, however they are separated. */
export const words = (v: FormDataEntryValue | null) => String(v ?? '').toUpperCase().split(/[\s,、→>]+/).filter(Boolean);
export const text = (v: FormDataEntryValue | null) => String(v ?? '').trim();
/** Any answer as short labelled lines. The keys are words of the API; games with an own form say it better. */
export function Facts({ of }: { of: Json }) {
  const line = (v: unknown): string => (Array.isArray(v) ? v.map(line).join(v.some((x) => typeof x === 'object') ? ' | ' : ', ') : v && typeof v === 'object' ? Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => `${k}: ${line(x)}`).join('; ') : String(v));
  return <dl className="facts">{Object.entries(of).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length)).map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{line(v)}</dd></div>)}</dl>;
}
