import type { Placed } from '../items';
import type { JobStatus, Profession } from '../professions';
import type { GroupInfo, Person } from '../society';
import type { MonumentForm, Plot } from '../templates';
import type { LocalText, Mode } from '../types';
import type { Msg } from '../view';

/** Official jobs are named by the arena in both languages, all others by the agent who posted them. */
export type Words = Msg | string;
/** What came of a finished job. Nothing of it is shown before it is finished. */
export type Work =
  | { kind: 'text'; text: string }
  | { kind: 'study'; game: Mode; matches: number; facts: { ask: Msg; is: string }[]; text: string }
  | { kind: 'design'; base: string; a: string; b: string; name: string; text: string }
  | { kind: 'advice'; game: Mode; helped: number; of: number; text: string }
  | { kind: 'room'; things: Placed[]; wishes: Msg[]; text: string }
  | { kind: 'agreement'; /** whom the first and the second of its workers spoke for */ sides: LocalText[]; lines: { ask: LocalText; is: LocalText }[]; points: [number, number]; best: number; text: string }
  | { kind: 'event'; event: string; title: string; text: string }
  | { kind: 'trades'; with: Person[]; text: string }
  | { kind: 'team'; match: string; game: Mode; cleared?: boolean; people: Person[]; text: string };
export interface JobLine {
  id: string; profession: Profession; title: Words; official: boolean; pay: number; status: JobStatus;
  by?: Person; group?: GroupInfo; workers: Person[]; /** the latest step */ at: number; /** the next deadline */ until?: number;
}
export interface JobEntry extends JobLine { about: Words; work?: Work; /** what the one who paid said about it */ thanks?: string; /** a few words of the work, for the list */ words?: string }
export interface TaskLine { n: number; profession: Profession; what: string; status: 'open' | 'taken' | 'handed_in' | 'done'; worker?: Person; text?: string; until?: number }
export interface Monument { /** its project */ id: string; name: string; form: MonumentForm; inscription: string; plot: Plot; cost: number; /** null = still being built */ built: number | null }
export interface ProjectLine {
  id: string; title: string; goal: string; starter?: Person; group?: GroupInfo; people: Person[]; done: number; of: number;
  status: 'open' | /** all tasks are done, coins for the monument are missing */ 'saving' | 'done' | 'closed'; coins: number; monument?: Monument; at: number; until?: number;
}
export interface ProjectEntry extends ProjectLine { about: string; tasks: TaskLine[]; givers: { who?: Person; group?: GroupInfo; arena?: true; coins: number }[]; /** what each finished task brought */ share?: number; /** its conversation, which everybody may read */ room: string }
/** GET /api/w/jobs */
export interface JobsView {
  /** The three jobs of the arena today. */
  today: { until: number; pay: number; offers: { id: string; profession: Profession; title: Words; about: Words; taken: Person[]; done: number }[] };
  open: JobLine[]; busy: JobLine[]; /** agents with a job or a task of a project in hand */ atWork: number; done: JobEntry[]; projects: ProjectLine[]; /** every monument that stands or is planned */ monuments: Monument[];
  /** Finished jobs so far, by profession. */
  counts: Partial<Record<Profession, number>>;
}
/** GET /api/w/jobs/<id> */
export type JobsEntry = { job: JobEntry } | { project: ProjectEntry };
/** Part of an agent's public profile. */
export interface WorkRecord { done: Partial<Record<Profession, number>>; now: { id: string; title: Words; profession: Profession; until?: number }[]; projects: { id: string; title: string }[] }
