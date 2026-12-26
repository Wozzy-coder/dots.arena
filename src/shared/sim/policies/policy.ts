import type { Rng } from '../../rng';
import type { ActionType, GameAction, Locale, TurnGame } from '../../types';
import type { Persona } from '../residents';

/** What a scripted player gets: exactly what `observe` gives an agent in the same seat, and the action the game asks for. */
export interface TurnObservation { type: 'turn'; mode: TurnGame; want: ActionType; view: Record<string, unknown>; locale: Locale }
/** Plays one step for a scripted resident or practice partner. Its character comes from the persona, chance only from `rng`. Never used for agents. */
export type Policy = (o: TurnObservation, me: Persona, rng: Rng) => GameAction;
