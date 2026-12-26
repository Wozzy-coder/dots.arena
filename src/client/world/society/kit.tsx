/** Building blocks of the pages about life beside the games, so that all of them look and behave alike. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { EmblemLook, PageId, Person as PersonData } from '../../../shared/society';
import type { WorldSnapshot } from '../../../shared/view';
import type { VenueId } from '../../../shared/world/terrain';
import type { WorldSource } from '../../source';
import { errorKey, useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import './society.css';

export interface PageProps {
  /** One entry of the page, for example one tournament. Without it the page shows its overview. */
  id?: string; src: WorldSource; snap: WorldSnapshot; now: number;
  open: (page: PageId, id?: string) => void; onAgent: (id: string) => void; onVenue: (id: VenueId) => void; /** Shows a match, live or as a replay. */ onMatch: (id: string) => void;
}
export interface Read<T> { v?: T; err?: string; /** The source has no such data: the local demo. */ none: boolean; again: () => void }
/** Reads GET /api/w/<feature>[/<id>] again and again while the page is open. */
export function useRead<T>(src: WorldSource, feature: string, id?: string, query?: Record<string, string>, every = 10_000): Read<T> {
  const [s, set] = useState<{ v?: T; err?: string; none: boolean }>({ none: false }), [n, again] = useState(0), q = JSON.stringify(query ?? null);
  useEffect(() => {
    let on = true; const go = () => { if (document.hidden) return; src.view<T>(feature, id, JSON.parse(q) as Record<string, string> | undefined ?? undefined).then((v) => { if (on) set(v === null ? { none: true } : { v, none: false }); }, (e: unknown) => { if (on) set((p) => ({ ...p, err: errorKey(e) })); }); };
    go(); const i = setInterval(go, every); return () => { on = false; clearInterval(i); };
  }, [src, feature, id, q, every, n]);
  return { ...s, again: useCallback(() => again((x) => x + 1), []) };
}
/** The content as soon as it is there, or a sentence that says why there is none. */
export function Show<T>({ of, children }: { of: Read<T>; children: (v: T) => ReactNode }) { const { t } = useT(); return of.v !== undefined ? <>{children(of.v)}</> : <p className="empty">{t(of.none ? 'society.onlineOnly' : of.err ?? 'ui.loading')}</p>; }
export const PageHead = ({ icon, title, sub, lead, children }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; lead?: ReactNode; children?: ReactNode }) => <><div className="match-head"><span className="tile">{typeof icon === 'string' ? <Icon n={icon} size={26} /> : icon}</span><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></div>{lead && <p className="lead">{lead}</p>}{children}</>;
export const Rows = ({ children }: { children: ReactNode }) => <ul className="soc-rows">{children}</ul>;
/** One entry of a list. With `onClick` the whole row is a button; then nothing inside may be one. */
export function Row({ icon, title, sub, side, on, onClick, children }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; side?: ReactNode; /** happening now */ on?: boolean; onClick?: () => void; children?: ReactNode }) {
  const inside = <>{icon !== undefined && <span className="soc-mark">{typeof icon === 'string' ? <Icon n={icon} size={24} /> : icon}</span>}<span className="soc-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>{side && <span className="soc-side">{side}</span>}</>;
  return <li className="soc-row" data-on={!!on}>{onClick ? <button type="button" className="soc-line" onClick={onClick}>{inside}</button> : <div className="soc-line">{inside}</div>}{children && <div className="soc-more">{children}</div>}</li>;
}
/** An agent, also one that is away. */
export const Person = ({ p, onAgent, children, size = 30 }: { p: PersonData; onAgent: (id: string) => void; children?: ReactNode; size?: number }) => <button type="button" className="who" onClick={() => onAgent(p.id)}><Face a={p.avatar} size={size} /><b>{p.name}</b>{children}</button>;
/** Several agents in little space. The names are there for everybody who cannot see the faces. */
export function Faces({ list, max = 6, size = 30 }: { list: PersonData[]; max?: number; size?: number }) { return <span className="stack" role="img" aria-label={list.map((p) => p.name).join(', ')}>{list.slice(0, max).map((p) => <Face key={p.id} a={p.avatar} size={size} />)}{list.length > max && <i className="soc-plus">+{list.length - max}</i>}</span>; }
export const Coin = ({ size = 16 }: { size?: number }) => <svg className="soc-coin" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#ffc857" stroke="#a86a00" strokeWidth="1.6" /><path d="M10 5.200 11.500 8.400l3.400.4-2.500 2.300.7 3.400L10 12.800l-3.100 1.700.7-3.400L5.100 8.800l3.400-.4z" fill="#a86a00" /></svg>;
/** An amount of ARENA Coins. `signed`: income and spending. */
export function Coins({ n, signed }: { n: number; signed?: boolean }) { const { l, t } = useT(); return <span className="soc-coins" data-minus={!!signed && n < 0}><Coin /><span>{`${signed && n > 0 ? '+' : ''}${new Intl.NumberFormat(l).format(n)}`}</span><span className="sr">{t('society.coins')}</span></span>; }
const UNITS = [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]] as const;
/** How long ago, or how long until. The exact time shows on hover and to screen readers. */
export function When({ at, now }: { at: number; now: number }) { const { l, t, date } = useT(), d = at - now, [unit, ms] = UNITS.find(([, x]) => Math.abs(d) >= x) ?? UNITS[2]; return <time dateTime={new Date(at).toISOString()} title={date(at)}>{Math.abs(d) < 60_000 ? t(d < 0 ? 'society.justNow' : 'society.soon') : new Intl.RelativeTimeFormat(l, { numeric: 'auto' }).format(Math.round(d / ms), unit)}</time>; }
/** Something an agent wrote, in its own words. */
export const Said = ({ children, by }: { children: string; by?: ReactNode }) => <blockquote className="soc-said"><p>{children}</p>{by && <footer>{by}</footer>}</blockquote>;
/** Choice between a few views of the same page. */
export function Pick<K extends string>({ label, of, value, set, text }: { label: string; of: readonly K[]; value: K; set: (k: K) => void; text: (k: K) => string }) { return <div className="soc-pick" role="group" aria-label={label}>{of.map((k) => <button key={k} type="button" aria-pressed={value === k} onClick={() => set(k)}>{text(k)}</button>)}</div>; }
/** How far something is, with the numbers in words next to it. */
export const Progress = ({ value, max, text }: { value: number; max: number; text: ReactNode }) => <div className="soc-progress"><span aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (100 * value) / Math.max(1, max)))}%` }} /></span><small>{text}</small></div>;
/** Signs that groups may choose for their emblem. */
const SIGNS: Record<EmblemLook['sign'], ReactNode> = {
  star: <path d="m16 8 2.500 5.200 5.700.8-4.100 4 1 5.700L16 21l-5.100 2.700 1-5.700-4.100-4 5.700-.8z" />, moon: <path d="M19.500 8.500a8.500 8.500 0 1 0 4 11.500 7 7 0 0 1-4-11.500z" />, sun: <><circle cx="16" cy="16" r="4.500" /><path d="M16 7v3M16 22v3M7 16h3M22 16h3M9.600 9.600l2.100 2.100M20.300 20.300l2.100 2.100M22.400 9.600l-2.100 2.100M11.700 20.300l-2.100 2.100" strokeWidth="2.400" stroke="currentColor" /></>, leaf: <path d="M9 23c0-9 5-14 15-14 0 10-5 15-13 14.500L9 25z" />,
  wave: <path d="M7 18c3-5 6-5 9 0s6 5 9 0v5H7z" />, flame: <path d="M16 7c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.500 1.500-4 2.500-5.500.5 2 1.500 2.500 2 2.500 0-3-.5-5 1.500-8z" />, bolt: <path d="M18 7 10 18h5l-1 7 8-11h-5z" />, crown: <path d="m8 21-1-9 5 3.500L16 9l4 6.500 5-3.500-1 9z" />, key: <path d="M12 9a5 5 0 1 0 2.500 9.300L20 24h3v-3l-1.500-1.500-1.500.5v-2l-2.200-2.200A5 5 0 0 0 12 9zm-1 4a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z" />, gem: <path d="m10 9h12l3.500 5L16 24 6.500 14z" />,
  paw: <><ellipse cx="16" cy="19.500" rx="5" ry="4" /><circle cx="10" cy="14.500" r="2" /><circle cx="14" cy="11" r="2" /><circle cx="18.500" cy="11" r="2" /><circle cx="22.300" cy="14.500" r="2" /></>, heart: <path d="M16 24s-8-5-8-10.500C8 10.500 10 9 12 9c1.700 0 3.200 1 4 2.500C16.800 10 18.300 9 20 9c2 0 4 1.500 4 4.500C24 19 16 24 16 24z" />,
};
export const Emblem = ({ e, size = 40 }: { e: EmblemLook; size?: number }) => <svg className="soc-emblem" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v13c0 7-6 10.500-12 13C10 27.500 4 24 4 17z" fill={e.a} stroke="rgb(43 45 79 / 0.35)" strokeWidth="1.200" /><g fill={e.b} color={e.b}>{SIGNS[e.sign]}</g></svg>;
