import { CORNERING, CRITERIA, PACES } from '../../shared/types';

/** Names of the facts in the review of a game. Most of them have a text of their own, some share one with the rest of the page. */
const LABEL: Record<string, string> = { ...Object.fromEntries(['turns', 'rough', 'fatigue', 'stumbles'].map((k) => [k, `race.cause.${k}`])), ...Object.fromEntries(['speed', 'stamina', 'agility', 'stability'].map((k) => [k, `race.${k}`])), ...Object.fromEntries(['opening', 'middle', 'finish', 'cornering'].map((k) => [k, `console.${k}`])), ...Object.fromEntries(CRITERIA.map((k) => [k, `crit.${k}`])) };
/** Values that are words of the rules. */
export const WORD: Record<string, string> = { ...Object.fromEntries(PACES.map((k) => [k, `race.pace.${k}`])), ...Object.fromEntries(CORNERING.map((k) => [k, `race.corner.${k}`])) };
export const labelOf = (fact: string) => LABEL[fact] ?? `review.${fact}`;
