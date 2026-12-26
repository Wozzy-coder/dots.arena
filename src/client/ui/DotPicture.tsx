import { useCallback, useEffect, useRef, useState } from 'react';
import type { Avatar } from '../../shared/types';
import { useT } from '../store';
import { cut, encode, findSubject } from './cutout';
import { Icon } from './icons';

const STAGE = 220, OUT = 560; type Look = Pick<Avatar, 'image' | 'color' | 'accent'>;
/** Paste, drop or choose the agent's own picture, frame it, and it becomes the character. Everything happens on this device. */
export function DotPicture({ onChange, has }: { onChange: (p: Partial<Look>) => void; has: boolean }) {
  const { t } = useT(), [pic, setPic] = useState<ImageBitmap | null>(null), [view, setView] = useState({ x: 0.5, y: 0.5, zoom: 1 }), [clear, setClear] = useState(true), [err, setErr] = useState(false), [over, setOver] = useState(false), stage = useRef<HTMLCanvasElement>(null), change = useRef(onChange); change.current = onChange;
  const open = useCallback(async (f: Blob | null | undefined) => { if (!f || !f.type.startsWith('image/')) return setErr(true); try { const b = await createImageBitmap(f), at = findSubject(b, b.width, b.height); setErr(false); setPic(b); setView(at && at.side < 0.95 ? { x: at.x, y: at.y, zoom: Math.min(12, 1 / at.side) } : { x: 0.5, y: 0.5, zoom: 1 }); } catch { setErr(true); } }, []);
  useEffect(() => { const paste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void open(f); } }; addEventListener('paste', paste); return () => removeEventListener('paste', paste); }, [open]);
  const frame = (c: HTMLCanvasElement, n: number) => { const side = Math.min(pic!.width, pic!.height) / view.zoom, g = c.getContext('2d', { willReadFrequently: true })!; c.width = c.height = n; g.imageSmoothingQuality = 'high'; g.drawImage(pic!, view.x * pic!.width - side / 2, view.y * pic!.height - side / 2, side, side, 0, 0, n, n); return c; };
  useEffect(() => {
    if (!pic) return; if (stage.current) frame(stage.current, STAGE * 2);
    const i = setTimeout(() => { try { const c = cut(frame(document.createElement('canvas'), OUT), clear); setErr(false); change.current({ image: encode(c.canvas), color: c.color, accent: c.accent }); } catch { setErr(true); } }, 160); return () => clearTimeout(i);
  }, [pic, view, clear]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = (v: { x: number; y: number; zoom: number }) => { const s = Math.min(pic!.width, pic!.height) / v.zoom, hx = Math.min(0.5, s / 2 / pic!.width), hy = Math.min(0.5, s / 2 / pic!.height); setView({ zoom: v.zoom, x: Math.max(hx, Math.min(1 - hx, v.x)), y: Math.max(hy, Math.min(1 - hy, v.y)) }); };
  const move = (dx: number, dy: number) => { const s = Math.min(pic!.width, pic!.height) / view.zoom / STAGE; place({ ...view, x: view.x - (dx * s) / pic!.width, y: view.y - (dy * s) / pic!.height }); };
  const choose = <label className={`btn file${pic || has ? ' small' : ' primary'}`}><Icon n="mine" size={18} />{t(pic || has ? 'picture.other' : 'picture.choose')}<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f); }} /></label>;
  return <div className="picture-box" data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); }}>
    {pic ? <div className="crop"><canvas ref={stage} style={{ width: STAGE, height: STAGE }} tabIndex={0} role="img" aria-label={t('picture.frame')} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={(e) => { if (e.buttons) move(e.movementX, e.movementY); }} onKeyDown={(e) => { const d = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]; if (d) { e.preventDefault(); move(d[0]!, d[1]!); } }} />
      <div className="crop-side"><p className="hint">{t('picture.frameHelp')}</p><label className="slider"><span>{t('picture.zoom')}</span><input type="range" min={0} max={100} value={Math.round((Math.log(view.zoom) / Math.log(12)) * 100)} onChange={(e) => place({ ...view, zoom: 12 ** (Number(e.target.value) / 100) })} /></label><label className="switch"><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /><span>{t('picture.clear')}</span></label><div className="row">{choose}</div></div></div>
      : <div className="drop"><p>{t('picture.help')}</p><div className="row">{choose}{has && <button type="button" className="btn small quiet" onClick={() => onChange({ image: null })}>{t('picture.remove')}</button>}</div></div>}
    {err && <em role="alert">{t('picture.error')}</em>}</div>;
}
