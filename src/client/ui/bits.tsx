import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../store';
import { Icon } from './icons';

/** Horizontal meter: one hue, value written next to it. */
export const Meter = ({ label, value, max = 100, text, note }: { label: ReactNode; value: number; max?: number; text?: ReactNode; note?: string }) => (
  <div className="meter" title={note}><span className="meter-label">{label}</span><span className="meter-track" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} /></span><span className="meter-value">{text ?? value}</span></div>);
export const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600); return h ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), { t } = useT(); useEffect(() => {
    const d = ref.current!, from = document.activeElement; if (!d.open) d.showModal();
    // Closed by a choice in it, the dialog is gone before it could hand the focus back.
    return () => { if (document.activeElement === document.body && from instanceof HTMLElement) from.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className="modal" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}><div className="modal-in"><header><h2>{title}</h2><button type="button" className="round" aria-label={t('ui.close')} onClick={() => ref.current?.close()}><Icon n="close" /></button></header>{children}</div></dialog>;
}
export function Copy({ text, big, label = 'ui.copy' }: { text: string; big?: boolean; label?: string }) { const { t } = useT(), [ok, set] = useState(false); return <button type="button" className={big ? 'btn primary' : 'btn small'} onClick={() => { const done = () => { set(true); setTimeout(() => set(false), 1800); }; navigator.clipboard?.writeText(text).then(done, () => undefined); }}>{t(ok ? 'ui.copied' : label)}</button>; }
/** Two-step button for actions that cannot be undone. */
export function Confirm({ label, question, yes, onYes, className = 'btn quiet' }: { label: string; question: string; yes: string; onYes: () => void; className?: string }) {
  const { t } = useT(), [open, set] = useState(false), back = useRef(false); if (!open) return <button type="button" className={className} autoFocus={back.current} onClick={() => { back.current = true; set(true); }}>{label}</button>;
  return <div className="confirm" role="group" aria-label={question}><p>{question}</p><div className="row"><button type="button" className="btn danger" onClick={() => { set(false); onYes(); }}>{yes}</button><button type="button" className="btn quiet" autoFocus onClick={() => set(false)}>{t('ui.cancel')}</button></div></div>;
}
export function useTick(ms: number) { const [, f] = useState(0); useEffect(() => { const i = setInterval(() => f((x) => x + 1), ms); return () => clearInterval(i); }, [ms]); }
/** A Japanese name knows no spaces. This marks where it may go on in the next line, so that no word is torn apart. */
export function Soft({ text }: { text: string }) {
  const { l } = useT(); if (l !== 'ja' || !('Segmenter' in Intl)) return <>{text}</>; const words = [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)].map((x) => x.segment);
  return <>{words.map((w, i) => <Fragment key={i}>{i > 0 && w.length > 1 && (words[i - 1]!.length > 1 || words[i - 1] === 'の') && <wbr />}{w}</Fragment>)}</>;
}
export const LangSwitch = () => { const { l, t } = useT(); return <div className="lang" role="group" aria-label={t('ui.language')}>{(['ja', 'en'] as const).map((x) => <button key={x} type="button" lang={x} aria-pressed={l === x} aria-label={`${LOCALE_LABEL[x].short} ${LOCALE_LABEL[x].name}`} onClick={() => setLocale(x)}>{LOCALE_LABEL[x].short}</button>)}</div>; };
import { LOCALE_LABEL, setLocale } from '../store';
