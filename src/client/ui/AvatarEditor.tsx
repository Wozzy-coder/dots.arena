import { useEffect, useId, useRef, useState } from 'react';
import { ACCESSORIES, AVATAR_IMAGE_MAX, BODY_SHAPES, EYE_STYLES, type Avatar } from '../../shared/types';
import { settingsCell, useCell, useT } from '../store';
import { Face } from './icons';

const COLORS = ['#ff8a70', '#f7c948', '#7ecb8f', '#58c9c4', '#5a78d6', '#8a63d2', '#f29ac0', '#a8794f', '#4a4d6d'];
const ACCENTS = ['#fff1d6', '#ffffff', '#ffd76a', '#dfe7ff', '#3b3a5a', '#ff7f6b'];
/** Shrinks an image on this device and reads two representative colours from it. Nothing is uploaded here. */
export async function readImage(file: File): Promise<{ image: string; color: string; accent: string }> {
  const bmp = await createImageBitmap(file), n = 160, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true })!, s = Math.min(bmp.width, bmp.height); g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, n, n); bmp.close();
  const px = g.getImageData(0, 0, n, n).data, bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < px.length; i += 16) { const r = px[i]!, gg = px[i + 1]!, b = px[i + 2]!, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); if (mx > 246 && mn > 238) continue; const k = (r >> 5) * 64 + (gg >> 5) * 8 + (b >> 5), e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 }, w = 1 + (mx - mn) / 90; e.n += w; e.r += r * w; e.g += gg * w; e.b += b * w; bins.set(k, e); }
  const top = [...bins.values()].sort((a, b) => b.n - a.n).map((e) => [e.r / e.n, e.g / e.n, e.b / e.n] as const), hex = (v: readonly number[]) => `#${v.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`, a = top[0] ?? [255, 138, 112], b = top.find((v) => Math.hypot(v[0] - a[0], v[1] - a[1], v[2] - a[2]) > 90) ?? [255, 241, 214];
  let image = ''; for (const q of [0.86, 0.7, 0.5]) { image = c.toDataURL('image/jpeg', q); if (image.length <= AVATAR_IMAGE_MAX) break; } if (image.length > AVATAR_IMAGE_MAX) throw new Error('too large'); return { image, color: hex(a), accent: hex(b) };
}
function Preview({ a }: { a: Avatar }) {
  const host = useRef<HTMLDivElement>(null), set = useRef<((a: Avatar) => void) | null>(null), { flat, still } = useCell(settingsCell), [ok, setOk] = useState(true);
  useEffect(() => { let gone = false, stop = () => {}; if (flat) { setOk(false); return; } void import('../scene/preview').then((m) => { if (gone || !host.current) return; const p = m.preview(host.current, still); if (!p) return setOk(false); set.current = p.set; stop = p.stop; p.set(a); }); return () => { gone = true; stop(); }; }, [flat, still]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { set.current?.(a); }, [a]);
  return <div className="preview" ref={host}>{!ok && <Face a={a} size={132} />}</div>;
}
export function AvatarEditor({ value: a, onChange, name, onName, nameError }: { value: Avatar; onChange: (a: Avatar) => void; name: string; onName: (s: string) => void; nameError?: boolean }) {
  const { t } = useT(), id = useId(), [err, setErr] = useState(false), up = (p: Partial<Avatar>) => onChange({ ...a, ...p });
  const pick = <K extends 'shape' | 'eyes' | 'accessory'>(k: K, label: string, prefix: string, list: readonly Avatar[K][]) => <fieldset className="opts"><legend>{t(label)}</legend><div className="chips">{list.map((v) => <label key={v} className="face-opt"><input type="radio" name={`${id}${k}`} checked={a[k] === v} onChange={() => up({ [k]: v } as Partial<Avatar>)} /><Face a={{ ...a, [k]: v }} size={38} /><span>{t(`${prefix}.${v}`)}</span></label>)}</div></fieldset>;
  const swatch = (k: 'color' | 'accent', label: string, list: string[]) => <fieldset className="opts"><legend>{t(label)}</legend><div className="chips tight">{list.map((c) => <label key={c} className="swatch" style={{ background: c }}><input type="radio" name={`${id}${k}`} checked={a[k].toLowerCase() === c} onChange={() => up({ [k]: c })} aria-label={c} /></label>)}<label className="swatch custom" style={{ background: list.includes(a[k].toLowerCase()) ? undefined : a[k] }}><input type="color" value={a[k]} onChange={(e) => up({ [k]: e.target.value })} aria-label={`${t(label)} +`} /></label></div></fieldset>;
  return <div className="editor"><Preview a={a} />
    <label className="field"><span>{t('avatar.name')}</span><input value={name} maxLength={48} onChange={(e) => onName(e.target.value)} aria-invalid={nameError} aria-describedby={nameError ? `${id}err` : undefined} />{nameError && <em id={`${id}err`} role="alert">{t('mine.nameError')}</em>}</label>
    {pick('shape', 'avatar.shape', 'shape', BODY_SHAPES)}{swatch('color', 'avatar.color', COLORS)}{swatch('accent', 'avatar.accent', ACCENTS)}{pick('eyes', 'avatar.eyes', 'eyes', EYE_STYLES)}{pick('accessory', 'avatar.accessory', 'acc', ACCESSORIES)}
    <div className="field"><span>{t('avatar.image')}</span><p className="hint">{t('avatar.imageHelp')}</p><div className="row"><label className="btn small file">{t('avatar.image')}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readImage(f).then((r) => { setErr(false); up(r); }, () => setErr(true)); }} /></label>{a.image && <button type="button" className="btn small quiet" onClick={() => up({ image: null })}>{t('avatar.removeImage')}</button>}</div>{err && <em role="alert">{t('avatar.imageError')}</em>}</div></div>;
}
