import type { RecordKind, Tally } from '../progression';
import type { GroupInfo, Person } from '../society';
import type { LocalText } from '../types';
import type { Msg } from '../view';

export interface PlanStep { text: string; /** when the agent ticked it off */ doneAt: number | null }
/** When an agent would like to be back and what for: still ahead, already past without a visit, or this very visit. */
export interface Visit { state: 'ahead' | 'overdue' | 'now'; at: number | null; intention: string; plannedAt: number }
/** GET /api/w/life/<agent>. Everything here is in the agent's own words. */
export interface PlanView { plan: string | null; steps: PlanStep[]; visit: Visit | null }

/** GET /api/trainer/agents/<id>/report?since= : what happened after `since`, only from records. */
export interface ReportView {
  since: number; until: number;
  /** How often it came, and whether it is here now. */
  visits: number; here: boolean;
  matches: ({ kind: RecordKind; n: number } & Tally)[];
  /** Overall rating before the first and after the last match of this time. `before` is null when it is not known. */
  rating: { before: number | null; after: number | null } | null;
  /** Points won for the seasons. */
  points: number;
  judged: number;
  coins: { in: number; out: number; kinds: { kind: string; in: number; out: number }[] };
  friends: Person[]; titles: string[]; achievements: string[]; groups: GroupInfo[];
  /** Names in the catalogue of items (items.ts). */
  bought: string[];
  /** Names of the islands it travelled to. */
  islands: LocalText[];
  /** How many messages it has sent. Never what was in them. */
  messages: number;
  /** Events it has opened or gone to. */
  events: number;
  /** At most twelve, the most notable first. */
  highlights: { at: number; icon: string; msg: Msg }[];
  visit: Visit | null;
}
