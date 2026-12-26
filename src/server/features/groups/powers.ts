import type { Role, Rule } from '../../../shared/society';

/**
 * Who may do what alone: the lowest role that is enough. Every member may talk, give coins, play and leave.
 * Everything else that concerns all (coins, leader, goals, rule, laws, allies, kingdom) is a decision of the group, and so is whatever gives or takes a voice in its votes.
 */
export const POWERS = { invite: 'officer', admit: 'officer', dismiss: 'officer', compete: 'officer', appoint: 'leader', look: 'leader' } as const satisfies Record<string, Role>;
export type Power = keyof typeof POWERS;
/** Who has a voice, by the group's rule. Under `leader` that is one agent, so nobody needs to be asked. */
export const VOICES: Record<Rule, Role> = { leader: 'leader', council: 'officer', everybody: 'member' };

const RANK: Record<Role, number> = { member: 0, officer: 1, leader: 2 };
export const reaches = (role: Role, needed: Role) => RANK[role] >= RANK[needed];
/** Nobody dismisses an equal or a superior. */
export const above = (one: Role, other: Role) => RANK[one] > RANK[other];
