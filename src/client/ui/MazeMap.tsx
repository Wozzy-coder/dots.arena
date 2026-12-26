import { useMemo } from 'react';
import type { Maze } from '../../shared/games/maze';

const C = 10;
/** The same maze as in 3D, as a plain drawing with its point names. */
export function MazeMap({ maze: m, runs = [], label }: { maze: Maze; runs?: { path: { x: number; y: number }[]; step: number; color: string }[]; label: string }) {
  const L = m.size * C, mid = (i: number) => ({ x: (i % m.size) * C + C / 2, y: Math.floor(i / m.size) * C + C / 2 });
  const still = useMemo(() => {
    let d = `M0 0H${L}V${L}H0Z`; for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) { const i = y * m.size + x; if (x < m.size - 1 && m.e[i]) d += `M${(x + 1) * C} ${y * C}v${C}`; if (y < m.size - 1 && m.s[i]) d += `M${x * C} ${(y + 1) * C}h${C}`; }
    return <>{m.mud?.map((i) => { const p = mid(i); return <rect key={`m${i}`} x={p.x - C / 2} y={p.y - C / 2} width={C} height={C} fill="#d9b896" />; })}{m.warp?.map((i) => { const p = mid(i); return <circle key={`w${i}`} cx={p.x} cy={p.y} r="3.6" fill="none" stroke="#7a5cf0" strokeWidth="1.6" />; })}{m.gems?.map((i) => { const p = mid(i); return <path key={`g${i}`} d={`M${p.x} ${p.y - 5.6}l5.4 5.6-5.4 5.6-5.4-5.6z`} fill="#d92f68" />; })}
      <path d={d} fill="none" stroke="#2f8f6b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />{Object.entries(m.marks ?? {}).map(([k, i]) => { const p = mid(i); return <text key={k} x={p.x} y={p.y + 2.1} fontSize={k === 'S' || k === 'G' ? 7 : 5.6} textAnchor="middle" fontWeight="800" className={m.gems?.includes(i) ? 'gem' : undefined} fill={m.gems?.includes(i) ? '#fff' : '#2b2d4f'}>{k}</text>; })}</>;
  }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
  return <svg className="maze-map" viewBox={`-2 -2 ${L + 4} ${L + 4}`} role="img" aria-label={label}><rect x="0" y="0" width={L} height={L} fill="#f3fbef" /><rect x={L - C} y={L - C} width={C} height={C} fill="#ffc857" /><rect x="0" y="0" width={C} height={C} fill="#bfeeea" />{still}
    {runs.map((r, k) => { const n = Math.min(r.path.length - 1, Math.floor(r.step)), o = runs.length > 1 ? (k - (runs.length - 1) / 2) * 2 : 0, seen = r.path.slice(0, n + 1), h = seen[n]!; let d = ''; seen.forEach((p, i) => { const q = seen[i - 1], jump = !q || Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > 1; if (q && q.x === p.x && q.y === p.y) return; d += `${jump ? 'M' : 'L'}${p.x * C + C / 2 + o} ${p.y * C + C / 2 + o}`; }); return <g key={k}><path d={d} fill="none" stroke={r.color} strokeWidth="1.8" strokeOpacity=".75" strokeLinejoin="round" strokeLinecap="round" /><circle cx={h.x * C + C / 2 + o} cy={h.y * C + C / 2 + o} r="3.2" fill={r.color} stroke="#fff" strokeWidth="1" /></g>; })}</svg>;
}
