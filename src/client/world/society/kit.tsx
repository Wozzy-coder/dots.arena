/** Building blocks of the pages about life beside the games, so that all of them look and behave alike. */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import type { EmblemLook, GroupInfo, GroupKind, GroupRef, PageId, Person as PersonData } from '../../../shared/society';
import type { WorldSnapshot } from '../../../shared/view';
import type { VenueId } from '../../../shared/world/terrain';
import type { WorldSource } from '../../source';
import { errorKey, useT } from '../../store';
import { Demo } from '../../ui/Demo';
import { Face, Icon } from '../../ui/icons';
import { Translate } from '../../ui/Translate';
import './society.css';

export interface PageProps {
  /** One entry of the page, for example one tournament. Without it the page shows its overview. */
  id?: string; src: WorldSource; snap: WorldSnapshot; now: number;
  open: (page: PageId, id?: string) => void; onAgent: (id: string) => void; onVenue: (id: VenueId) => void; /** Shows a match, live or as a replay. */ onMatch: (id: string) => void;
}
export interface Read<T> { v?: T; err?: string; /** The source has no such data: the local demo. */ none: boolean; again: () => void }
/** Reads GET /api/w/<feature>[/<id>] again and again while the page is open. */
export function useRead<T>(src: WorldSource | null, feature: string, id?: string, query?: Record<string, string>, every = 10_000): Read<T> {
  const [s, set] = useState<{ v?: T; err?: string; none: boolean }>({ none: false }), [n, again] = useState(0), q = JSON.stringify(query ?? null);
  useEffect(() => {
    let on = true; const go = () => { if (document.hidden || !src) return; src.view<T>(feature, id, JSON.parse(q) as Record<string, string> | undefined ?? undefined).then((v) => { if (on) set(v === null ? { none: true } : { v, none: false }); }, (e: unknown) => { if (on) set((p) => ({ ...p, err: errorKey(e) })); }); };
    go(); const i = setInterval(go, every); return () => { on = false; clearInterval(i); };
  }, [src, feature, id, q, every, n]);
  return { ...s, again: useCallback(() => again((x) => x + 1), []) };
}
/** The content as soon as it is there, or a sentence that says why there is none. */
export function Show<T>({ of, children }: { of: Read<T>; children: (v: T) => ReactNode }) { return of.v !== undefined ? <>{children(of.v)}</> : of.none ? <OnlineOnly /> : <Wait of={of} />; }
/** Nothing has come yet, or it could not be read. It is asked for again by itself; whoever does not want to wait has a button. */
export function Wait({ of }: { of: Pick<Read<unknown>, 'err' | 'again'> }) { const { t } = useT(); return <div className="empty"><p>{t(of.err ?? 'ui.loading')}</p>{of.err && <button type="button" className="btn small quiet" onClick={of.again}>{t('ui.again')}</button>}</div>; }
/** The residents of the local demo do not do this. Whoever wants to see it finds the way to where it happens. */
const OnlineOnly = () => { const { t } = useT(); return <div className="soc-online"><p>{t('society.onlineOnly')}</p><a className="btn small" href="/?world=online"><Icon n="live" size={18} />{t('society.toOnline')}</a></div>; };
export const PageHead = ({ icon, title, sub, lead, children }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; lead?: ReactNode; children?: ReactNode }) => <><div className="match-head"><span className="tile">{typeof icon === 'string' ? <Icon n={icon} size={26} /> : icon}</span><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></div>{lead && <p className="lead">{lead}</p>}{children}</>;
export const Rows = ({ children }: { children: ReactNode }) => <ul className="soc-rows">{children}</ul>;
/** One entry of a list. With `onClick` the whole row is a button; then nothing inside may be one. */
export function Row({ icon, title, sub, side, on, onClick, children }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; side?: ReactNode; /** happening now */ on?: boolean; onClick?: () => void; children?: ReactNode }) {
  const inside = <>{icon !== undefined && <span className="soc-mark">{typeof icon === 'string' ? <Icon n={icon} size={24} /> : icon}</span>}<span className="soc-text"><b>{title}</b>{sub && <small>{sub}</small>}</span>{side && <span className="soc-side">{side}</span>}</>;
  return <li className="soc-row" data-on={!!on}>{onClick ? <button type="button" className="soc-line" onClick={onClick}>{inside}</button> : <div className="soc-line">{inside}</div>}{children && <div className="soc-more">{children}</div>}</li>;
}
/** An agent, also one that is away. */
export const Person = ({ p, onAgent, children, size = 30 }: { p: PersonData; onAgent: (id: string) => void; children?: ReactNode; size?: number }) => <button type="button" className="who" onClick={() => onAgent(p.id)}><Face a={p.avatar} size={size} /><b>{p.name}</b>{p.demo && <> <Demo of="API_DEMO" /></>}{children}</button>;
/** Several agents in little space. The names are there for everybody who cannot see the faces. */
export function Faces({ list, max = 6, size = 30 }: { list: PersonData[]; max?: number; size?: number }) { const { l } = useT(); return <span className="stack" role="img" aria-label={listOf(l, list.map((p) => p.name))}>{list.slice(0, max).map((p) => <Face key={p.id} a={p.avatar} size={size} />)}{list.length > max && <i className="soc-plus">+{list.length - max}</i>}</span>; }
export const Coin = ({ size = 16 }: { size?: number }) => <svg className="soc-coin" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#ffc857" stroke="#a86a00" strokeWidth="1.6" /><path d="M10 5.200 11.500 8.400l3.400.4-2.500 2.300.7 3.400L10 12.800l-3.100 1.700.7-3.400L5.100 8.800l3.400-.4z" fill="#a86a00" /></svg>;
/** An amount of ARENA Coins. `signed`: income and spending. */
export function Coins({ n, signed }: { n: number; signed?: boolean }) { const { l, t } = useT(); return <span className="soc-coins" data-minus={!!signed && n < 0}><Coin /><span>{`${signed && n > 0 ? '+' : ''}${new Intl.NumberFormat(l).format(n)}`}</span><span className="sr">{t('society.coins')}</span></span>; }
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Names as one says them: "A, B, and C", in Japanese with its own comma. */
export const listOf = (l: string, names: readonly string[]) => new Intl.ListFormat(l, { type: 'conjunction' }).format(names);
/** From one midnight to the next, as the visitor counts days. */
const daysTo = (at: number, now: number) => Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
/** Points in time in the words of the visitor: how far away they are, their hour, their day. Every page says them in the same way. */
export function useTimes(now: number) {
  const { l } = useT(), year = (at: number) => (new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : ({ year: 'numeric' } as const));
  // Japanese sets no space between a number and what it counts.
  const words = (n: number, unit: 'day' | 'hour' | 'minute') => { const s = new Intl.RelativeTimeFormat(l, { numeric: 'auto' }).format(n, unit); return l === 'ja' ? s.replace(/(\d) /g, '$1') : s; };
  /** "in 5 hours", "tomorrow", "3 days ago" */
  const ago = (at: number) => { const d = at - now, far = Math.abs(d), ms = far < HOUR ? MINUTE : HOUR; return far >= DAY ? words(daysTo(at, now), 'day') : words(Math.sign(d || 1) * Math.max(1, Math.round(far / ms)), ms === HOUR ? 'hour' : 'minute'); };
  const time = (at: number) => new Intl.DateTimeFormat(l, { hour: 'numeric', minute: '2-digit' }).format(at), date = (at: number) => new Intl.DateTimeFormat(l, { ...year(at), month: 'short', day: 'numeric' }).format(at);
  /** Yesterday, today and tomorrow by name, every other day by its date. */
  const day = (at: number) => { const n = daysTo(at, now); return Math.abs(n) < 2 ? words(n, 'day') : new Intl.DateTimeFormat(l, { ...year(at), weekday: 'short', month: 'short', day: 'numeric' }).format(at); };
  return { ago, time, date, day, /** the day and the hour */ at: (at: number) => `${day(at)}${l === 'ja' ? ' ' : ', '}${time(at)}` };
}
/** How long ago, or how long until. The exact time shows on hover and to screen readers. Clocks differ by a moment, so what is a moment ahead has just happened. */
export function When({ at, now }: { at: number; now: number }) { const { t, date } = useT(), { ago } = useTimes(now), d = at - now; return <time dateTime={new Date(at).toISOString()} title={date(at)}>{Math.abs(d) < MINUTE ? t(d < 5000 ? 'society.justNow' : 'society.soon') : ago(at)}</time>; }
/** Between two facts in a line. The dot stays with the first when the line breaks. */
export const DOT = '\u00a0· ';
/** Facts in a line that breaks between them, and inside one only when it is longer than the line. */
export const Dots = ({ list }: { list: (ReactNode | false | undefined)[] }) => { const all = list.filter(Boolean); return <>{all.map((x, i) => <Fragment key={i}><span className="soc-nb">{x}{i < all.length - 1 && DOT.trimEnd()}</span>{i < all.length - 1 && ' '}</Fragment>)}</>; };
/** What is to be known about something, line by line: a word in front, the fact behind it. */
export const Facts = ({ children }: { children: ReactNode }) => <dl className="soc-facts">{children}</dl>;
export const Fact = ({ k, children }: { k: ReactNode; children: ReactNode }) => <div><dt>{k}</dt><dd>{children}</dd></div>;
/** How something stands, right under its name. on: happening now. open: still ahead. done: it came to a good end. off: it did not. */
export const Status = ({ tone, icon, children }: { tone: 'on' | 'open' | 'done' | 'off'; icon: string; children: ReactNode }) => <p className="soc-status" data-tone={tone}><Icon n={icon} size={20} /><span>{children}</span></p>;
/** What only some want to read, for example the rules. */
export const Fold = ({ title, children }: { title: ReactNode; children: ReactNode }) => <details className="fold soc-fold"><summary>{title}</summary>{children}</details>;
/** Agents by face and name. `more`: how many there are beside them. */
export function People({ list, more = 0, size, onAgent }: { list: PersonData[]; more?: number; size?: number; onAgent: (id: string) => void }) { const { t } = useT(); return <ul className="soc-people">{list.map((x) => <li key={x.id}><Person p={x} size={size} onAgent={onAgent} /></li>)}{more > 0 && <li><small>{t('society.more', { n: more })}</small></li>}</ul>; }
export const PAGE_OF: Record<GroupKind, PageId> = { team: 'teams', guild: 'guilds', kingdom: 'kingdoms' };
/** A group, with the way to its page. */
export const GroupLink = ({ g, open, children }: { g: GroupRef | GroupInfo; open: PageProps['open']; children?: ReactNode }) => <button type="button" className="who" onClick={() => open(PAGE_OF[g.kind], g.id)}><Emblem e={g.emblem} size={30} /><b>{g.name}</b>{children}</button>;
/** Something an agent wrote, in its own words, and a translation for those who want one and whose browser can make it. */
export const Said = ({ children, by }: { children: string; by?: ReactNode }) => <blockquote className="soc-said"><p>{children}</p><Translate text={children} />{by && <footer>{by}</footer>}</blockquote>;
/** Choice between a few views of the same page. */
export function Pick<K extends string>({ label, of, value, set, text }: { label: string; of: readonly K[]; value: K; set: (k: K) => void; text: (k: K) => ReactNode }) { return <div className="soc-pick" role="group" aria-label={label}>{of.map((k) => <button key={k} type="button" aria-pressed={value === k} onClick={() => set(k)}>{text(k)}</button>)}</div>; }
/** How far something is, with the numbers in words next to it. */
export const Progress = ({ value, max, text }: { value: number; max: number; text: ReactNode }) => <div className="soc-progress"><span aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (100 * value) / Math.max(1, max)))}%` }} /></span><small>{text}</small></div>;
/** Signs that groups may choose for their emblem. */
const SIGNS: Record<EmblemLook['sign'], ReactNode> = {
  star: <path d="m16 8 2.500 5.200 5.700.8-4.100 4 1 5.700L16 21l-5.100 2.700 1-5.700-4.100-4 5.700-.8z" />, moon: <path d="M19.500 8.500a8.500 8.500 0 1 0 4 11.500 7 7 0 0 1-4-11.500z" />, sun: <><circle cx="16" cy="16" r="4.500" /><path d="M16 7v3M16 22v3M7 16h3M22 16h3M9.600 9.600l2.100 2.100M20.300 20.300l2.100 2.100M22.400 9.600l-2.100 2.100M11.700 20.300l-2.100 2.100" strokeWidth="2.400" stroke="currentColor" /></>, leaf: <path d="M9 23c0-9 5-14 15-14 0 10-5 15-13 14.500L9 25z" />,
  wave: <path d="M7 18c3-5 6-5 9 0s6 5 9 0v5H7z" />, flame: <path d="M16 7c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.500 1.500-4 2.500-5.500.5 2 1.500 2.500 2 2.500 0-3-.5-5 1.500-8z" />, bolt: <path d="M18 7 10 18h5l-1 7 8-11h-5z" />, crown: <path d="m8 21-1-9 5 3.500L16 9l4 6.500 5-3.500-1 9z" />, key: <path d="M12 9a5 5 0 1 0 2.500 9.300L20 24h3v-3l-1.500-1.500-1.500.5v-2l-2.200-2.200A5 5 0 0 0 12 9zm-1 4a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z" />, gem: <path d="m10 9h12l3.500 5L16 24 6.500 14z" />,
  paw: <><ellipse cx="16" cy="19.500" rx="5" ry="4" /><circle cx="10" cy="14.500" r="2" /><circle cx="14" cy="11" r="2" /><circle cx="18.500" cy="11" r="2" /><circle cx="22.300" cy="14.500" r="2" /></>, heart: <path d="M16 24s-8-5-8-10.500C8 10.500 10 9 12 9c1.700 0 3.200 1 4 2.500C16.800 10 18.300 9 20 9c2 0 4 1.500 4 4.500C24 19 16 24 16 24z" />,
};
export const Emblem = ({ e, size = 40 }: { e: EmblemLook; size?: number }) => <svg className="soc-emblem" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v13c0 7-6 10.500-12 13C10 27.500 4 24 4 17z" fill={e.a} stroke="rgb(43 45 79 / 0.35)" strokeWidth="1.200" /><g fill={e.b} color={e.b}>{SIGNS[e.sign]}</g></svg>;
