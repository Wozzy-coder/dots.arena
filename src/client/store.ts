import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { LOCALES, MODES, zAvatar, zText, type Locale } from '../shared/types';
import { RULES_VERSION, type MatchRecord } from '../shared/games/match';
import type { LocalSave } from '../shared/sim/simulation';
import { fullStats, type Stats } from '../shared/progression';
import { hasKey, LOCALE_LABEL, pickLocale, say, translate } from '../shared/i18n';
import type { Msg } from '../shared/view';
import type { Quality } from './scene/engine';

/** localStorage that never throws: private windows and blocked storage simply mean "not saved". */
export const disk = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string): boolean { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* unavailable */ } },
};
const cell = <T,>(v: T) => { const subs = new Set<() => void>(); return { get: () => v, set(n: T) { v = n; subs.forEach((f) => f()); }, sub(f: () => void) { subs.add(f); return () => { subs.delete(f); }; } }; };
type Cell<T> = ReturnType<typeof cell<T>>;
export const useCell = <T,>(c: Cell<T>) => useSyncExternalStore(c.sub, c.get);
export { cell }; export type { Cell };

// ---------- language ----------
const K_LOCALE = 'dots-arena:locale';
/** The language a link was written in (?lang=ja). Kept for this tab, because pages tidy up their address. */
function linked(): string | null { try { const l = new URLSearchParams(location.search).get('lang') ?? sessionStorage.getItem(K_LOCALE); if (l) sessionStorage.setItem(K_LOCALE, l); return l; } catch { return null; } }
// The switch on the page counts most, then the link, then the browser.
export const localeCell = cell<Locale>([disk.get(K_LOCALE), linked()].find((l): l is Locale => LOCALES.includes(l as Locale)) ?? pickLocale(navigator.languages ?? [navigator.language]));
export function setLocale(l: Locale) { disk.set(K_LOCALE, l); localeCell.set(l); }
export function useT() { const l = useCell(localeCell); return { l, t: (k: string, p?: Msg['params']) => translate(l, k, p), say: (m: Msg | string | null | undefined) => (m == null ? '' : typeof m === 'string' ? m : say(l, m)), date: (ms: number | string) => new Intl.DateTimeFormat(l, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms)) }; }
export { hasKey, LOCALE_LABEL };

// ---------- settings ----------
const K_SETTINGS = 'dots-arena:settings', zSettings = z.object({ quality: z.enum(['auto', 'low', 'medium', 'high']).catch('auto'), still: z.boolean().catch(false), labels: z.boolean().catch(true), flat: z.boolean().catch(false), persist: z.boolean().catch(false), auto: z.boolean().catch(true), /** what the device asked for when this was stored */ calm: z.boolean().optional().catch(undefined) });
export type Settings = z.infer<typeof zSettings> & { quality: Quality | 'auto' };
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const readSettings = (): Settings => { try { const raw = disk.get(K_SETTINGS); if (raw) { const s = zSettings.parse(JSON.parse(raw)); return s.calm === undefined || s.calm === reduce.matches ? s : { ...s, still: reduce.matches }; } } catch { /* damaged: use defaults */ } return { quality: 'auto', still: reduce.matches, labels: true, flat: false, persist: false, auto: !reduce.matches }; };
export const settingsCell = cell<Settings>(readSettings());
export function setSettings(p: Partial<Settings>) { const s = { ...settingsCell.get(), ...p }; disk.set(K_SETTINGS, JSON.stringify({ ...s, calm: reduce.matches })); settingsCell.set(s); }
reduce.addEventListener('change', () => settingsCell.set({ ...settingsCell.get(), still: reduce.matches }));

// ---------- agents the visitor wants to keep an eye on (only on this device) ----------
const K_FAV = 'dots-arena:favourites', readFav = (): string[] => { try { return z.array(z.string().max(80)).max(50).parse(JSON.parse(disk.get(K_FAV) ?? '[]')); } catch { return []; } };
export const favCell = cell<string[]>(readFav());
export const toggleFav = (id: string) => { const f = favCell.get(), n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id].slice(-50); disk.set(K_FAV, JSON.stringify(n)); favCell.set(n); };

// ---------- opt-in local save, versioned and validated ----------
const K_SAVE = 'dots-arena:local', n01 = z.number().min(0).max(1), count = z.number().min(0).max(1e9);
export const zPersona = z.object({ id: z.string().regex(/^mine-[a-z0-9-]{4,40}$/), name: zText(1, 24), bioKey: z.literal('resident.mine'), avatar: zAvatar, traits: z.object({ competitive: n01, sociable: n01, creative: n01, curious: n01, calm: n01 }), humor: z.partialRecord(z.enum(['absurd', 'deadpan', 'wholesome', 'clever', 'dramatic']), z.number()), maze: z.enum(['dfs', 'frontier']), race: z.object({ focus: z.enum(['speed', 'stamina', 'agility', 'stability']), boldness: n01 }) });
/** Written before some games existed? Then they are simply not in it. */
const zStats = z.looseObject({ xp: count, matches: count, wins: count, judged: count, ratings: z.partialRecord(z.enum(MODES), z.object({ r: z.number(), n: count })), metrics: z.record(z.string(), z.object({ sum: z.number(), n: z.number().min(1) })), achievements: z.array(z.object({ id: z.string(), t: z.number(), matchId: z.string() })) });
const zSave = z.object({ v: z.literal(1), stats: z.record(z.string(), zStats), replays: z.array(z.looseObject({ id: z.string(), mode: z.enum(MODES), rulesVersion: z.string(), inputs: z.array(z.unknown()) })).max(20), mine: zPersona.nullable(), left: z.boolean() });
export function loadLocal(): { save: LocalSave | null; damaged: boolean } {
  const raw = disk.get(K_SAVE); if (!raw) return { save: null, damaged: false };
  try { const s = zSave.parse(JSON.parse(raw)) as unknown as LocalSave; return { save: { ...s, stats: Object.fromEntries(Object.entries(s.stats).map(([k, v]) => [k, fullStats(v as Partial<Stats>)])), replays: s.replays.filter((r: MatchRecord) => r.rulesVersion === RULES_VERSION) }, damaged: false }; }
  catch { disk.del(K_SAVE); return { save: null, damaged: true }; }
}
export const saveLocal = (s: LocalSave) => disk.set(K_SAVE, JSON.stringify(s)) || disk.set(K_SAVE, JSON.stringify({ ...s, replays: [] }));
export const clearLocal = () => disk.del(K_SAVE);

// ---------- API ----------
export class ApiError extends Error { constructor(public code: string, public status: number, public details?: unknown) { super(code); } }
export async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response; try { r = await fetch(path, { method, credentials: 'same-origin', headers: { 'x-arena-locale': localeCell.get(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw new ApiError('network', 0); }
  if (r.status === 204) return undefined as T; const j = await r.json().catch(() => null) as { error?: { code: string; details?: unknown } } | null;
  if (!r.ok) throw new ApiError(j?.error?.code ?? (r.status === 502 || r.status === 404 ? 'network' : 'internal_error'), r.status, j?.error?.details); if (j === null) throw new ApiError('network', r.status); return j as T;
}
export const errorKey = (e: unknown) => { const c = e instanceof ApiError ? e.code : 'internal_error'; return hasKey(`error.${c}`) ? `error.${c}` : 'error.internal_error'; };
