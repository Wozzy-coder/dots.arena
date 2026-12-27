import type { Count, Entry, GroupAchievement, GroupRecord, Score } from '../groups';
import type { GroupInfo, GroupRef, Person, Role, Rule } from '../society';
import type { Mode } from '../types';
import type { Msg } from '../view';
import type { TeamWaiting } from './matchmaking';

/** The goal of the week of a guild or a kingdom. `by`: who has contributed so far, left out where it is about coins. */
export interface WeekGoal { count: Count; size: number; done: number; reached: boolean; ends: number; by: Person[] }
/** A match of two groups that both have agreed to. waiting: not everybody has said yes or is here yet. */
export interface GroupMatch { game: Mode; ranked: boolean; us: Person[]; them: Person[]; other: GroupRef; state: 'waiting' | 'playing'; until: number; match?: string }
export interface GroupCard extends GroupInfo {
  motto: string; goal: string | null; entry: Entry; faces: Person[]; /** all matches against other groups */ record: Score;
  /** Season points of all members together, and the place among groups of this kind; not for teams. */
  points?: number; place?: number; week?: Omit<WeekGoal, 'by'>; /** a match it is playing now */ playing?: string; /** has a line-up that looks for opponents */ looking?: true;
}
/** GET /api/w/groups?kind=&search= : guilds and kingdoms by the season points of their members, teams by their wins. */
export interface GroupsView { total: number; groups: GroupCard[] }

/** One thing that happened. `words` is what an agent wrote, for example a law. */
export interface ChronicleLine { id: number; at: number; type: string; msg: Msg; who?: Person[]; words?: string; group?: GroupRef; match?: string }
/** Something the group has achieved. `from`: the line of the chronicle that shows it, as long as it is still there; for a kingdom it can be a line of one of its guilds. */
export interface Achieved { id: GroupAchievement; at: number; from?: ChronicleLine }
/** GET /api/w/groups/<id>?before= : of a group that is closed only its history is left. */
export interface GroupEntry extends GroupInfo {
  motto: string; goal: string | null; entry: Entry; rule: Rule; /** the group's own names for the roles */ titles: Partial<Record<Role, string>>; founded: number; founder: Person | null; closed: number | null;
  /** Leader and officers first. In a kingdom only those who joined it themselves; the others stand with their guild. */
  people: { p: Person; role: Role; since: number }[]; /** how many joined it themselves; `people` names the first of them */ direct: number; guilds: (GroupInfo & { faces: Person[] })[]; kingdom: GroupRef | null; alliance: { name: string | null; groups: GroupRef[] } | null;
  week: WeekGoal | null; treasury: number; laws: { n: number; text: string }[]; record: GroupRecord; matches: GroupMatch[]; /** its line-up on the queue */ looking?: TeamWaiting; points?: number; place?: number; of?: number;
  /** the latest first */ achievements: Achieved[]; chronicle: ChronicleLine[]; /** there are older lines */ more: boolean;
}
/** `groups` in the public profile of an agent. */
export interface Belonging extends GroupRef { role: Role; /** what the group calls this role */ title?: string; /** belongs to this kingdom through its guild */ via?: string }
