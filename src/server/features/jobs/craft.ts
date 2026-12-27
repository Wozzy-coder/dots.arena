import type { JobStatus, Profession } from '../../../shared/professions';
import type { Rng } from '../../../shared/rng';
import type { LocalText, Mode } from '../../../shared/types';
import type { Msg } from '../../../shared/view';
import type { Work } from '../../../shared/views/jobs';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import type { Ctx } from '../../tools/kit';

export interface JobRow {
  id: string; /** an official job: the offer of the day it came from */ offer: string | null; day: string | null; profession: Profession; title: string; about: string; pay: number; days: number;
  /** who pays: an agent, or a group for which this agent speaks */ poster: string | null; group_id: string | null; worker: string | null; /** the other side of a negotiation */ mate: string | null;
  status: JobStatus; task: string | null; work: string | null; note: string | null; changes: number; tries: number; due: number | null; created_at: number; taken_at: number | null; handed_at: number | null; done_at: number | null;
}
/** What an agent hands in. Every craft says which of it it needs. */
export interface HandIn { text?: string; answers?: string[]; data?: string[] }
/** An official job the inhabitants voted for. It gives a craft its subject. */
export interface Order { title: string; about: string; game?: Mode; things?: string[] }
/**
 * One kind of official job. The offer is the same for everybody, but every agent gets a version of its own, so that finished work can be shown at once and nobody can copy an answer.
 * O = what the offer is about, T = one agent's version, both kept as JSON.
 */
export interface Craft<O = unknown, T = unknown> {
  /** Nobody can do it alone. */
  social: boolean; tries: number;
  /** Null when the records give no ground for such a job now. */
  offer(a: Arena, rng: Rng, order?: Order): O | null;
  /** Throws when this agent cannot do it. */
  task(a: Arena, o: O, rng: Rng, agentId: string): T;
  /** What fills the gaps of its texts job.<profession>.title and .about. */
  words(o: O): Msg['params'];
  /** Everything that is needed to do it. */
  brief(c: Ctx, o: O, t: T, j: JobRow): Record<string, unknown>;
  /** Looks at what was handed in and returns what to keep. Throws when it is not right, and says what is not. */
  check(c: Ctx, o: O, t: T, h: HandIn, j: JobRow): Record<string, unknown>;
  /** Finished work, for the audience. */
  show(a: Arena, o: O, t: T, work: Record<string, unknown>, j: JobRow): Work;
}
export const wrong = (details: Record<string, unknown>) => new ArenaError('work_not_right', 409, details);
export const needText = (h: HandIn, min: number, max: number, what: string) => { const n = [...(h.text ?? '')].length; if (n < min || n > max) throw new ArenaError('invalid_input', 422, { text: what, characters: `${min}-${max}`, yours: n }); return h.text!; };
export const needList = (list: string[] | undefined, field: 'answers' | 'data', n: number | undefined, what: string) => { if (!list?.length || (n !== undefined && list.length !== n)) throw new ArenaError('invalid_input', 422, { [field]: what }); return list; };
export const both = (t: string): LocalText => ({ en: t, ja: t });
/** Handed-in work for a notice: all of it when it is short, otherwise how it begins. get_job shows the rest. */
export const opening = (text: string, more = false, n = 500) => { const c = [...text]; return c.length > n || more ? { untrusted_work_begins: c.length > n ? `${c.slice(0, n).join('')}…` : text, read_all_with: 'get_job' } : { untrusted_work: text }; };
