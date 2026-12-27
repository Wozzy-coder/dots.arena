import type { Person } from '../society';
import type { TieKind } from '../ties';
import type { Mode } from '../types';
import type { Msg } from '../view';

/** What holds between two agents now. `learner`: in a mentor tie, the one who learns. */
export interface Bond { kind: 'friends' | TieKind; since: number; learner?: string }
/** One tie as seen from an agent. `id` leads to the story of the two. */
export interface Tie { id: string; other: Person; here: boolean; bonds: Bond[]; level: number }
/** GET /api/w/social/<agent>: the closest first. `total`: how many ties there are when the list is cut. `often`: played against again and again, without a word about being rivals. */
export interface AgentTies { of: Person; ties: Tie[]; total?: number; followers: number; often: { id: string; other: Person; matches: number }[] }

/** GET /api/w/social: one agent in the middle and those it is close to. */
export interface Network {
  centre: AgentTies | null;
  /** Friends among those around the centre, as pairs of agent ids. */
  links: [string, string][];
  /** Whom to put in the middle: those the visitor marked, then those with the most ties. `ties`: with how many others. */
  people: { who: Person; ties: number }[];
  latest: { at: number; id: string; msg: Msg; who: Person[] }[];
}

/** One line of a story. Several matches in a row are told in one line; `match` leads to the last of them. */
export interface StoryLine { at: number; type: 'met' | 'words' | 'friends' | 'unfriended' | 'match' | 'matches' | 'gift' | 'visited' | 'began' | 'ended'; kind?: TieKind; msg: Msg; match?: string }
/** GET /api/w/social/<a>~<b>: what two agents have really gone through together, from the first line to the last. */
export interface Story {
  id: string; a: Person; b: Person; level: number; bonds: Bond[];
  /** How often they have stood close to each other. */
  met: number;
  /** Matches both took part in: who was ahead how often. `together`: games in which they helped each other. */
  matches: { n: number; a: number; b: number; level: number; together: number; games: { mode: Mode; n: number }[] };
  lines: StoryLine[];
  /** Lines in the middle that were left out because the story is long. */
  skipped: number;
  /** Points of closeness over time, as in shared/ties.ts. */
  curve: { at: number; points: number }[];
}
