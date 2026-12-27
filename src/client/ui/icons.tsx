import { useEffect, useState, type JSX } from 'react';
import type { Avatar } from '../../shared/types';
import { loadCut, peekCut, type Cut } from './cutout';
import { dressed, type Head } from './items';
import { outline } from './outline';

const P: Record<string, JSX.Element> = {
  home: <><path d="M3 17c3-2 6-2 9 0s6 2 9 0" /><path d="M6 14c1-5 4-7 6-7s5 2 6 7" /><path d="M12 7V3l4 2-4 1.5" /></>,
  plaza: <><path d="M4 20h16M7 20v-3h10v3" /><path d="M12 17V9" /><path d="M12 9c-3-4-6-1-6 2M12 9c3-4 6-1 6 2M12 9V4" /></>,
  ogiri: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.500V21M8.5 21h7" /></>,
  maze_sprint: <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 3.500V12h4M12 20.500V16h4.500M16.5 12V8H12" /></>,
  maze_swap: <><rect x="3" y="4" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="12.5" width="7.5" height="7.5" rx="2" /><path d="M14 7.500h3.500a2 2 0 0 1 2 2M10 16.500H6.500a2 2 0 0 1-2-2" /></>,
  creation_race: <><path d="M6 20c-3-6-2-15 6-15s9 9 6 15h-3.500c2.5-5 1.5-11-2.5-11s-5 6-2.5 11z" /></>,
  port: <><circle cx="12" cy="5" r="2" /><path d="M12 7v14M8 11h8M4 14c.500 4.5 4 7 8 7s7.5-2.5 8-7" /></>,
  puzzles: <path d="M10 5.500a2 2 0 1 1 4 0V7h4v4h1.500a2 2 0 1 1 0 4H18v5H6V7h4z" />,
  shootout: <><circle cx="12" cy="12" r="7.5" /><path d="M12 2.500v5M12 16.500v5M2.500 12h5M16.500 12h5" /></>,
  battle_royale: <><path d="M12 3 4.500 6v5.500c0 4.500 3 7.500 7.500 9.500 4.500-2 7.500-5 7.500-9.500V6z" /><path d="m9 9.500 6 6M15 9.500l-6 6" /></>,
  werewolf: <><path d="M4.500 4 8 8.500h8L19.500 4v9.500c0 4-3.500 7-7.500 7s-7.500-3-7.500-7z" /><path d="M9 13h.5M14.500 13h.5M10 17l2 1.200L14 17" /></>,
  debate: <><path d="M3.500 5h10v7.500H8L5 15v-2.500H3.500z" /><path d="M16 9h4.500v7H19v2.500L16 16h-5.500v-1" /></>,
  quest: <><path d="M12 3v18M12 4h7l-2 2.500L19 9h-7M12 11H5l2 2.500L5 16h7" /></>,
  market: <><path d="M4 9h16l-1.500-5h-13zM5.500 9v11h13V9M9.500 20v-5.500h5V20" /></>,
  homes: <><path d="M3.500 11.500 12 4l8.500 7.500M6 10v10h12V10M10 20v-5h4v5" /></>,
  castle: <><path d="M4 21V7h3v2.500h3V7h4v2.500h3V7h3v14zM10 21v-4.500a2 2 0 0 1 4 0V21M12 7V3l3 1.200-3 1.300" /></>,
  guild: <><path d="M5 3v18M5 4h14v9l-7 4-7-4" /><path d="M12 6.500l1.100 2.200 2.400.3-1.700 1.700.4 2.400-2.200-1.100-2.200 1.100.4-2.400-1.700-1.700 2.400-.3z" /></>,
  trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.500 5M17 6h3c0 3-1 5-3.500 5M12 14v4M8.500 20h7" /></>,
  team: <><circle cx="8" cy="8.500" r="3" /><circle cx="16" cy="8.500" r="3" /><path d="M2.500 19c0-3.500 2.200-5.500 5.500-5.500 1.600 0 3 .5 4 1.400 1-.9 2.400-1.400 4-1.400 3.300 0 5.500 2 5.500 5.500" /></>,
  tower: <><path d="M9 21l1-11h4l1 11zM7.500 10h9M9 10V6.500h6V10M12 6.500V3" /></>,
  hall: <><path d="M4 20h16M5.500 20v-9M9.800 20v-9M14.200 20v-9M18.500 20v-9M3.500 11h17L12 4.500z" /></>,
  society: <><circle cx="12" cy="8" r="3" /><circle cx="5" cy="10.500" r="2.200" /><circle cx="19" cy="10.500" r="2.200" /><path d="M6.500 20c0-3.500 2-6 5.500-6s5.500 2.500 5.500 6M1.800 18c0-2.500 1.200-4 3.400-4M22.200 18c0-2.500-1.200-4-3.400-4" /></>,
  chat: <><path d="M4 5h12.500v9H9l-4 3.500V14H4z" /><path d="M19 9h1.500v8.500H19V20l-3-2.500h-4" /></>,
  calendar: <><rect x="3.500" y="5" width="17" height="15.500" rx="3" /><path d="M3.500 10h17M8 2.500v4M16 2.500v4M8 14h.5M12 14h.5M16 14h.5M8 17h.5M12 17h.5" /></>,
  work: <><path d="M14.500 6.500a4 4 0 0 1 5-3.500l-2.500 2.500 1.500 1.500L21 4.500a4 4 0 0 1-5 5L7.500 18a2.100 2.100 0 0 1-3-3z" /><path d="m4 6 3-2 3.500 3.500L8.500 9.500z" /></>,
  ballot: <><path d="M4 11h16v9.500H4zM8.500 14.500h7" /><path d="M7.500 11V3.500h9V11M10 7l1.500 1.500L14.500 5.500" /></>,
  map: <><path d="M3 6.500 9 4l6 2.500L21 4v13.500L15 20l-6-2.500L3 20zM9 4v13.500M15 6.500V20" /></>,
  auto: <><path d="M4 8.500h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a1.500 1.500 0 0 1-1.500-1.500v-6A1.500 1.500 0 0 1 4 8.500zM16 12l5.500-3v8L16 14" /><path d="M8 2.500l.8 1.900 1.900.8-1.900.8L8 7.900 7.200 6l-1.900-.8 1.900-.8z" /></>,
  star: <path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.100 5.900L12 16.900l-5.300 2.800 1.100-5.900L3.500 9.700l5.900-.8z" />,
  overhead: <><path d="M12 3v9M8.5 8.5 12 12l3.5-3.5" /><ellipse cx="12" cy="17.5" rx="8.5" ry="3.5" /></>,
  live: <><circle cx="12" cy="12" r="3" /><path d="M6.5 6.500a8 8 0 0 0 0 11M17.5 6.500a8 8 0 0 1 0 11" /></>,
  residents: <><circle cx="9" cy="9" r="3.5" /><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M16 6a3 3 0 0 1 0 6M17.5 14.500c2.3.600 3.5 2.5 3.5 5.5" /></>,
  ranking: <><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.5 5M17 6h3c0 3-1 5-3.5 5M12 14v4M8.5 20h7" /></>,
  replays: <><path d="M4 12a8 8 0 1 0 2.6-5.900M4 4v4.500h4.5" /><path d="m10.5 9 4.5 3-4.5 3z" /></>,
  mine: <><circle cx="12" cy="11" r="7.5" /><path d="M9.5 10v1M14.5 10v1M9.5 14c1.5 1 3.5 1 5 0M12 3.500V1.5" /></>,
  join: <><path d="M21 3 3 10.500l6.5 2.500L12 20z" /><path d="M21 3 9.5 13" /></>,
  pause: <path d="M8.5 5v14M15.5 5v14" />, play: <path d="M8 5l11 7-11 7z" />, close: <path d="M6 6l12 12M18 6 6 18" />, back: <path d="M14.5 5 8 12l6.5 7" />,
  settings: <><path d="M4 7h9M18 7h2M4 17h2M11 17h9" /><circle cx="15.5" cy="7" r="2.5" /><circle cx="8.5" cy="17" r="2.5" /></>, heart: <path d="M12 20S4 15 4 9.300C4 6.5 6 5 8 5c1.7 0 3.2 1 4 2.500C12.8 6 14.3 5 16 5c2 0 4 1.5 4 4.300C20 15 12 20 12 20z" />,
  eye: <><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.5" /></>, flag: <path d="M6 21V4h11l-2.5 4L17 12H6" />, lock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></>, check: <path d="m5 12.5 4.5 4.500L19 7.5" />, panel: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M14.5 4.500v15" /></>,
};
export type IconName = keyof typeof P;
export const Icon = ({ n, size = 22 }: { n: string; size?: number }) => <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>;

const BODY: Record<Avatar['shape'], JSX.Element> = {
  round: <circle cx="24" cy="26" r="17" />, bean: <rect x="9" y="6" width="30" height="38" rx="15" />, drop: <path d="M24 3c4 9 15 14 15 25a15 15 0 0 1-30 0C9 17 20 12 24 3z" />,
  gem: <path d="M24 5 39 16v17L24 44 9 33V16z" strokeLinejoin="round" />, cloud: <path d="M13 40a9 9 0 0 1-3-17 9 9 0 0 1 9-11 10 10 0 0 1 17 5 9 9 0 0 1 3 16 8 8 0 0 1-7 7z" />,
};
/** Half the width of the five drawn bodies from the top down, as [height, half width]. */
const WIDTHS: Record<Avatar['shape'], [number, number][]> = {
  round: [[9, 0], [10, 5.7], [12, 9.6], [15, 12.9], [19, 15.5], [26, 17]], bean: [[6, 0], [7, 5.4], [9, 9], [12, 12], [16, 14.1], [21, 15]], drop: [[3, 0], [9.2, 4], [14.8, 9], [20.7, 13.2], [28, 15]], gem: [[5, 0], [16, 15], [33, 15]], cloud: [[7, 0], [9, 8], [12, 12], [20, 14.5], [30, 15.5]],
};
const headOf = (shape: Avatar['shape']): Head => { const p = WIDTHS[shape]; return { x: 24, top: p[0]![0], brow: 18.5, size: 1, eyes: { x: 24, y: 25, gap: 13 }, half(y) { const i = p.findIndex(([h]) => h >= y); if (i <= 0) return i ? p.at(-1)![1] : 0; const [y0, r0] = p[i - 1]!, [y1, r1] = p[i]!; return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0); } }; };
/** The same for a picture that fills a square of 48. */
function pictureHead(c: Cut, k: number, x0: number, y0: number): Head { const o = outline(c), e = o.eyes; return { x: x0 + o.x * k, top: y0 + o.top * k, brow: e ? y0 + (e.y - e.gap * 0.4) * k : y0 + (o.top + o.r * 0.32) * k, size: Math.min(1.4, (o.r * k) / 17), eyes: e && { x: x0 + e.x * k, y: y0 + e.y * k, gap: e.gap * k }, half: (y) => { const [l, r] = o.body((y - y0) / k); return ((r - l) / 2) * k; } }; }
/** The agent's own picture without its background, in what it wears on the head and the face. */
function Picture({ src, size, wears, fallback }: { src: string; size: number; wears?: readonly string[]; fallback: JSX.Element }) {
  const [c, set] = useState<Cut | null | undefined>(() => peekCut(src) ?? undefined); useEffect(() => { let on = true; loadCut(src).then((x) => { if (on) set(x); }, () => { if (on) set(null); }); return () => { on = false; }; }, [src]);
  if (c === null) return fallback;
  if (c && wears?.length) { const k = 48 / Math.max(c.w, c.h), x = (48 - c.w * k) / 2, y = (48 - c.h * k) / 2, on = dressed(wears, pictureHead(c, k, x, y)); if (on.el) return <svg className="face" width={size} height={size} viewBox={on.view} aria-hidden="true"><image href={c.url} x={x} y={y} width={c.w * k} height={c.h * k} />{on.el}</svg>; }
  return <span className="face picture" style={{ width: size, height: size }}>{c && <img src={c.url} alt="" />}</span>;
}
/** Small 2D portrait: the agent's picture, or a drawing of the same character as in 3D, with what it `wears` on the head and the face. */
export function Face({ a, size = 40, wears }: { a: Avatar | undefined; size?: number; wears?: readonly string[] }) {
  if (a?.image) return <Picture src={a.image} size={size} wears={wears} fallback={<Face a={{ ...a, image: null }} size={size} wears={wears} />} />;
  if (!a) return <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="26" r="17" fill="#c9c3d8" /></svg>; const d = '#2b2540', y = 25;
  const eyes = { dot: [17.5, 30.5].map((x) => <ellipse key={x} cx={x} cy={y} rx="2.2" ry="3" fill={d} />), happy: [17.5, 30.5].map((x) => <path key={x} d={`M${x - 3} ${y + 1}q3-4.5 6 0`} stroke={d} strokeWidth="2.2" fill="none" strokeLinecap="round" />), sleepy: [17.5, 30.5].map((x) => <path key={x} d={`M${x - 3} ${y}q3 3 6 0`} stroke={d} strokeWidth="2.2" fill="none" strokeLinecap="round" />), sparkle: [17.5, 30.5].map((x) => <g key={x}><ellipse cx={x} cy={y} rx="3.2" ry="4" fill={d} /><circle cx={x + 1} cy={y - 1.5} r="1.2" fill="#fff" /></g>), visor: <><rect x="11" y={y - 5} width="26" height="9.5" rx="4.7" fill={d} /><circle cx="19" cy={y} r="1.8" fill="#8cf4e6" /><circle cx="29" cy={y} r="1.8" fill="#8cf4e6" /></> }[a.eyes];
  const acc = { none: null, antenna: <><path d="M24 9V3" stroke={d} strokeWidth="1.8" /><circle cx="24" cy="3" r="2.5" fill="#ff7f6b" /></>, cat_ears: <><path d="m11 16-1-10 8 5z" fill={a.color} /><path d="m37 16 1-10-8 5z" fill={a.color} /></>, scarf: <path d="M10 34q14 7 28 0" stroke="#35c4c0" strokeWidth="5" fill="none" strokeLinecap="round" />, crown: <path d="m15 11-1-8 5 4 5-6 5 6 5-4-1 8z" fill="#ffc857" />, headphones: <><path d="M8 26a16 16 0 0 1 32 0" stroke="#3a3560" strokeWidth="2.5" fill="none" /><rect x="4.5" y="22" width="6" height="10" rx="3" fill={a.accent} stroke="#3a3560" /><rect x="37.5" y="22" width="6" height="10" rx="3" fill={a.accent} stroke="#3a3560" /></>, beret: <path d="M10 13c2-8 26-9 28 0-6 3-22 3-28 0z" fill="#c8455a" />, leaf: <><path d="M24 9q-2-8-9-7 1 7 9 7zM24 9q2-8 9-7-1 7-9 7z" fill="#4fae5c" /></>, halo: <ellipse cx="24" cy="4" rx="9" ry="2.5" stroke="#f0bf3a" strokeWidth="2.2" fill="none" />, goggles: <><path d="M9 16q15-6 30 0" stroke="#3a3560" strokeWidth="2.5" fill="none" /><circle cx="18" cy="15" r="4.5" fill="#9be8f0" stroke="#e0a52e" strokeWidth="2" /><circle cx="30" cy="15" r="4.5" fill="#9be8f0" stroke="#e0a52e" strokeWidth="2" /></> }[a.accessory];
  const on = dressed(wears, headOf(a.shape));
  return <svg className="face" width={size} height={size} viewBox={on.view} aria-hidden="true"><g fill={a.color} stroke={a.color}>{BODY[a.shape]}</g><ellipse cx="24" cy="37" rx="6.5" ry="4" fill={a.accent} />{eyes}{!on.slots.has(a.accessory === 'scarf' ? 'neck' : 'head') && acc}{on.el}</svg>;
}
