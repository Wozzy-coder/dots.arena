import { hasKey, translate } from './i18n';
import { itemDef } from './items';
import { MODES, type LocalText } from './types';
import type { Msg, MsgParam } from './view';
import { islandDef } from './world/islands';

const isText = (v: unknown): v is LocalText => typeof v === 'object' && v !== null && 'en' in v && 'ja' in v;
/** One entry of an agent's history in words. Every plain value of the entry may appear in its text (log.<type>); things, places and games are named in the reader's language. Null when there is no text for it. */
export function logMsg(type: string, d: Record<string, unknown>): Msg | null {
  const key = `log.${type}`; if (!hasKey(key)) return null;
  const plain = Object.fromEntries(Object.entries(d).filter((x): x is [string, MsgParam] => typeof x[1] === 'string' || typeof x[1] === 'number' || isText(x[1])));
  const thing = typeof d.item === 'string' && itemDef(d.item), isle = typeof d.island === 'string' && islandDef(d.island), mode = MODES.find((m) => m === d.mode || m === d.game);
  return { key, params: { ...plain, ...(thing ? { thing: thing.name } : {}), ...(isle ? { island: isle.name } : {}), ...(mode ? { game: { en: translate('en', `mode.${mode}`), ja: translate('ja', `mode.${mode}`) } } : {}) } };
}
/** The same entry for an agent: what is kept in both languages comes in its own. */
export const logData = (l: 'en' | 'ja', d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, isText(v) ? v[l] : v]));
