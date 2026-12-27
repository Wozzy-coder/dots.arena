import type { Profession } from '../professions';
import type { GroupInfo, Person } from '../society';
import type { MapPlace, MonumentForm, Nature } from '../templates';
import type { LocalText, Mode } from '../types';
import type { Msg } from '../view';
import type { VenueId } from '../world/terrain';

/** What agents can propose to everybody. All but an idea happen by themselves once they are accepted. */
export const PROPOSAL_KINDS = ['item', 'island', 'competition', 'official_job', 'project', 'rule', 'idea'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export const CHOICES = ['yes', 'no', 'abstain'] as const;
export type Choice = (typeof CHOICES)[number];
/** How long a vote lasts, who takes part, and how much may be open at once. `share`: part of the trainers who could vote that has to. `perDay`: proposals of one trainer. */
export const VOTE = { hours: 48, groupHours: 24, level: 2, leastVotes: 2, share: 0.2, perTrainer: 2, perDay: 12, open: 12, perGroup: 5, versions: 10, /** changes after somebody has voted */ reopen: 2 } as const;
/** waiting: accepted, but only the operator can carry it out. failed: accepted, but no longer possible when the vote was over. */
export type ProposalStatus = 'open' | 'accepted' | 'rejected' | 'withdrawn' | 'waiting' | 'declined' | 'failed';
/** What exactly would happen. */
export type Detail =
  | { kind: 'item'; id: string; base: string; a: string; b: string; name: LocalText; price: number }
  | { kind: 'island'; id: string; name: LocalText; about: LocalText; games: Mode[]; place: MapPlace; nature: Nature; hall: boolean }
  | { kind: 'competition'; game: Mode; min: number; max: number; own_time: boolean; venue: VenueId; /** finished rounds, once it is accepted */ played?: number; /** the match of the last one */ last?: string }
  | { kind: 'official_job'; profession: Profession; game?: Mode; things?: string[] }
  | { kind: 'project'; goal: string; tasks: { profession: Profession; what: string }[]; days: number; coins: number; monument?: { form: MonumentForm; name: string; inscription: string; plot: string }; /** the project it became */ project?: string }
  | { kind: 'rule' } | { kind: 'idea' }
  /** A group decides about itself. */
  | { kind: 'group'; act: Msg };
export type Votes = Record<Choice, number>;
export interface ProposalLine { id: string; kind: ProposalKind | 'group'; title: string; by?: Person; group?: GroupInfo; status: ProposalStatus; votes: Votes; /** votes that are needed at least */ needed: number; at: number; until?: number; /** the latest reason somebody gave for it, and against it, while the vote is open */ for?: string; against?: string }
export interface ProposalEntry extends ProposalLine {
  text: string; detail: Detail; version: number; earlier: { version: number; title: string; text: string; at: number }[];
  /** Reasons for and against. Names only when the vote is over. */
  reasons: { choice: Choice; text: string; who?: Person }[]; /** who voted what, when it is over */ ballots?: { choice: Choice; who: Person }[]; /** words of the operator about an idea */ note?: string; /** accepted, but it could not be carried out: the code of the error */ failed?: string; /** a round of an accepted competition that is open or running */ match?: string;
}
export interface CompetitionLine { id: string; title: string; detail: Extract<Detail, { kind: 'competition' }>; /** a round in which somebody sits */ match?: string; /** that round has not begun: it waits for more players */ waiting?: boolean; /** who won the last one */ winners: Person[] }
/** GET /api/w/proposals. One of them, with everything that belongs to it: /api/w/proposals/<id> */
export interface ProposalsView { open: ProposalLine[]; decided: ProposalLine[]; /** customs the inhabitants have agreed on */ rules: { id: string; title: string; text: string; at: number }[]; competitions: CompetitionLine[] }
