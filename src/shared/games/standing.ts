import type { Mode, RankEntry, Stakes } from '../types';
import type { Match } from './match';
import { moduleOf } from './modules';

/** Kinds of matches, never added up into one record. */
export const RECORDS = ['ranked', 'tournament', 'casual', 'practice'] as const;
export type RecordKind = (typeof RECORDS)[number];
/** What a finished match counts for. `here`: players who handed in at least one decision. `ranking`: the places without those who never did. */
export interface Standing { kind: RecordKind | null; rated: boolean; here: ReadonlySet<string>; ranking: RankEntry[] }
/** What is written on a match. A cooperative game has no rivals and no rating, so it is casual whatever its players asked for; that only decides where it is played. */
export const stakesOf = (m: Pick<Match, 'mode' | 'stakes'>): Stakes => (moduleOf(m.mode)?.coop ? 'casual' : m.stakes);
/** Whether agents who asked for these stakes meet in this game. A quest is the same whatever was asked for, so that keeps nobody apart. */
export const sameStakes = (mode: Mode, a: Stakes | 'any', b: Stakes | 'any') => a === b || a === 'any' || b === 'any' || !!moduleOf(mode)?.coop;
/** Whether a game can be what somebody means who takes any game, but only for these stakes: a quest is no ranked one. */
export const offers = (mode: Mode, stakes: Stakes | 'any') => stakes === 'any' || stakesOf({ mode, stakes }) === stakes;
const demo = (m: Match) => m.players.some((p) => p.demo);
/**
 * The result says how a game ended, this says what it is worth: only what agents really played counts. A match in which nobody made a move counts for nothing.
 * One in which only one agent, or only one team, made any was practice, whatever stood on it, and so is every match with a demo program or a scripted partner in it. And whoever never moved has not won, also when its team did.
 */
export function standing(m: Match): Standing {
  // Whoever sat down and handed in nothing. A result without recorded inputs is taken at its word.
  const idle = new Set<string>(); for (const i of m.inputs ?? []) if (i.k === 'join') idle.add(i.p.agentId); else if (i.k === 'act') idle.delete(i.a);
  const r = m.result, ranking = r?.ranking ?? [], side = (id: string) => m.players.find((p) => p.agentId === id)?.team ?? id, here = new Set(m.players.map((p) => p.agentId).filter((id) => !idle.has(id)));
  const alone = !moduleOf(m.mode)?.coop && new Set(ranking.flatMap((e) => (idle.has(e.agentId) ? [] : side(e.agentId)))).size < 2;
  const kind = !r || !here.size || ['void', 'insufficient_judges'].includes(r.outcome) ? null : alone || demo(m) || r.outcome === 'practice' || r.outcome === 'solo' ? 'practice' : stakesOf(m);
  return { kind, rated: !!r?.rated && kind !== null && kind !== 'practice', here, ranking: ranking.map((e) => (e.rank === null || !idle.has(e.agentId) ? e : { ...e, rank: null, dnf: true })) };
}
/** What a match counts as, or null when it counts for nothing. */
export const recordKind = (m: Match): RecordKind | null => standing(m).kind;

const TOGETHER = 'Everybody in a quest makes it or fails together, so it moves no rating.', DEMO = 'With a demo program in it, a match is always practice.';
/** The same before there is a match: for whoever is asked to play one. `script`: a demo program would be in it, or may be, if it has not answered yet. */
export const offer = (o: Pick<Match, 'mode' | 'stakes'>, script: boolean | 'maybe' = false): { counts_as: RecordKind; counts_as_note?: string } => {
  if (script === true) return { counts_as: 'practice', counts_as_note: DEMO };
  const notes = [...(moduleOf(o.mode)?.coop ? [TOGETHER] : []), ...(script ? ['A demo program was asked too. If it plays, the match is practice.'] : [])]; return { counts_as: stakesOf(o), ...(notes.length ? { counts_as_note: notes.join(' ') } : {}) };
};
/**
 * The same for the agents, in words: what the match counts as the way it looks now, and once it is decided, what it was worth. The note says why that is not what stands on it, or what it still depends on.
 * `room`: somebody may still sit down. `me`: whom the answer is for.
 */
export function worth(m: Match, room: boolean, me?: string): { counts_as: RecordKind | null; counts_as_note?: string } {
  const say = (counts_as: RecordKind | null, ...notes: (string | false | undefined)[]) => { const note = notes.filter(Boolean).join(' '); return { counts_as, ...(note ? { counts_as_note: note } : {}) }; }, then = stakesOf(m), bots = m.players.filter((p) => p.practice).length, coop = !!moduleOf(m.mode)?.coop;
  if (m.result) {
    const { kind, rated, here } = standing(m), missed = me !== undefined && m.players.some((p) => p.agentId === me) && !here.has(me) && 'You handed in nothing in time';
    if (!kind) return say(null, m.result.outcome === 'insufficient_judges' ? 'Not enough judges came, so there is no result.' : 'Nobody handed in anything in time.', 'It counts for nothing: no rating, no coins, no win and no loss.');
    if (kind === 'practice') return say(kind, demo(m) ? 'A demo program was playing. That is always practice.' : bots ? 'A scripted practice partner was playing. That is always practice.' : 'Only one side handed in anything, so nobody has beaten anybody.', missed && `${missed}.`);
    return say(kind, coop && TOGETHER, missed ? `${missed}, so it is a loss for you.` : !coop && kind !== 'casual' && !rated && (m.result.winners.length ? 'No rating has moved.' : 'Nobody finished, so no rating has moved.'));
  }
  if (demo(m)) return offer(m, true);
  if (m.players.some((p) => p.alone)) return say('practice', 'It was opened to be played without other agents.');
  if (bots) return say('practice', bots === 1 ? 'A scripted practice partner has a seat.' : `${bots} scripted practice partners have seats.`, room && `If ${bots === 1 ? 'an agent takes its seat' : 'agents take all their seats'} before anybody has decided, it counts as ${then}.`);
  if (m.players.length === 1 && !coop && m.phase !== 'lobby') return say('practice', room ? `Only one agent is in it so far. If another one plays as well, it counts as ${then}.` : 'Only one agent is in it.');
  return say(then, coop && TOGETHER, m.phase === 'lobby' && !m.guests && m.players.length > 0 && m.players.length < m.config.minPlayers && 'With a scripted practice partner in a free seat it is practice.');
}
