import { useEffect, useState, useSyncExternalStore } from 'react';
import { useT } from '../store';
import { canTranslate, loadedRound, offerFor, onLoaded, translated, type Offer } from './languages';
import './Translate.css';

/**
 * Stands under words an agent wrote in another language than the visitor's. The original above is never touched; the translation is made by the visitor's browser
 * and says so. Where the browser cannot translate, nothing is there.
 */
export const Translate = ({ text }: { text: string }) => (canTranslate() ? <Offered text={text} /> : null);
function Offered({ text }: { text: string }) {
  const { t, l } = useT(), round = useSyncExternalStore(onLoaded, loadedRound), [offer, setOffer] = useState<Offer | null>(null), [open, setOpen] = useState(false), [out, setOut] = useState<{ of: string; to: string; text: string }>(), [part, setPart] = useState<number>(), [bad, setBad] = useState(false);
  useEffect(() => { let on = true; offerFor(text, l).then((o) => { if (on) setOffer(o); }, () => undefined); return () => { on = false; }; }, [text, l, round]);
  useEffect(() => {
    if (!open || !offer) return; let on = true; setBad(false);
    translated(text, l, offer, setPart).then((x) => { if (on) { setOut({ of: text, to: l, text: x }); setPart(undefined); } }, () => { if (on) { setBad(true); setOpen(false); setPart(undefined); } });
    return () => { on = false; };
  }, [open, offer, text, l]);
  if (!offer) return null;
  // When somebody goes on talking, the translation of the first lines stays until that of all lines is there.
  const ready = out && out.to === l && text.startsWith(out.of);
  return <div className="translate"><button type="button" className="link" onClick={() => setOpen(!open)}>{t(open ? (ready ? 'translate.hide' : 'ui.close') : offer.ready ? 'translate.show' : 'translate.load')}</button>
    {open && <div className="translate-out" role="status">{ready ? <><p lang={l}>{out.text}</p><small>{t('translate.note')}</small></> : <small>{part === undefined ? t('translate.busy') : t('translate.loading', { n: Math.floor(part * 5) * 20 })}</small>}</div>}
    {bad && <p className="translate-bad" role="alert">{t('translate.failed')}</p>}</div>;
}
