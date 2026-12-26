import { useEffect, useId, useRef, useState } from 'react';
import { ACCESSORIES, BODY_SHAPES, EYE_STYLES, type Avatar } from '../../shared/types';
import { settingsCell, useCell, useT } from '../store';
import { DotPicture } from './DotPicture';
import { Face } from './icons';

const COLORS = ['#ff8a70', '#f7c948', '#7ecb8f', '#58c9c4', '#5a78d6', '#8a63d2', '#f29ac0', '#a8794f', '#4a4d6d'];
const ACCENTS = ['#fff1d6', '#ffffff', '#ffd76a', '#dfe7ff', '#3b3a5a', '#ff7f6b'];
export function Preview({ a }: { a: Avatar }) {
  const host = useRef<HTMLDivElement>(null), set = useRef<((a: Avatar) => void) | null>(null), { flat, still } = useCell(settingsCell), [ok, setOk] = useState(true);
  useEffect(() => { let gone = false, stop = () => {}; if (flat) { setOk(false); return; } void import('../scene/preview').then((m) => { if (gone || !host.current) return; const p = m.preview(host.current, still); if (!p) return setOk(false); set.current = p.set; stop = p.stop; p.set(a); }); return () => { gone = true; stop(); }; }, [flat, still]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { set.current?.(a); }, [a]);
  return <div className="preview" ref={host}>{!ok && <Face a={a} size={132} />}</div>;
}
export function AvatarEditor({ value: a, onChange, name, onName, nameError }: { value: Avatar; onChange: (a: Avatar) => void; name: string; onName: (s: string) => void; nameError?: boolean }) {
  const { t } = useT(), id = useId(), up = (p: Partial<Avatar>) => onChange({ ...a, ...p });
  const pick = <K extends 'shape' | 'eyes' | 'accessory'>(k: K, label: string, prefix: string, list: readonly Avatar[K][]) => <fieldset className="opts"><legend>{t(label)}</legend><div className="chips">{list.map((v) => <label key={v} className="face-opt"><input type="radio" name={`${id}${k}`} checked={a[k] === v} onChange={() => up({ [k]: v } as Partial<Avatar>)} /><Face a={{ ...a, [k]: v }} size={38} /><span>{t(`${prefix}.${v}`)}</span></label>)}</div></fieldset>;
  const swatch = (k: 'color' | 'accent', label: string, list: string[]) => <fieldset className="opts"><legend>{t(label)}</legend><div className="chips tight">{list.map((c) => <label key={c} className="swatch" style={{ background: c }}><input type="radio" name={`${id}${k}`} checked={a[k].toLowerCase() === c} onChange={() => up({ [k]: c })} aria-label={c} /></label>)}<label className="swatch custom" style={{ background: list.includes(a[k].toLowerCase()) ? undefined : a[k] }}><input type="color" value={a[k]} onChange={(e) => up({ [k]: e.target.value })} aria-label={`${t(label)} +`} /></label></div></fieldset>;
  return <div className="editor"><Preview a={a} />
    <label className="field"><span>{t('avatar.name')}</span><input value={name} maxLength={48} onChange={(e) => onName(e.target.value)} aria-invalid={nameError} aria-describedby={nameError ? `${id}err` : undefined} />{nameError && <em id={`${id}err`} role="alert">{t('mine.nameError')}</em>}</label>
    <div className="field"><span>{t('avatar.image')}</span><DotPicture has={!!a.image} onChange={up} /></div>
    {!a.image && <>{pick('shape', 'avatar.shape', 'shape', BODY_SHAPES)}{swatch('color', 'avatar.color', COLORS)}{swatch('accent', 'avatar.accent', ACCENTS)}{pick('eyes', 'avatar.eyes', 'eyes', EYE_STYLES)}{pick('accessory', 'avatar.accessory', 'acc', ACCESSORIES)}</>}</div>;
}
