import { RULES, type Role, type Scene, type Side, type WerewolfShow } from '../../../shared/games/werewolf';
import { cell } from '../../store';
import { beatOf, type Display } from '../display';

/** In a replay the audience may watch with the secret roles and nights, or guess along. */
export const revealCell = cell(true);
/** The four roles: colours that differ in brightness as well, and a sign of its own for each (paths in a square of 24). */
export const ROLES: Record<Role, { color: string; pale: string; light: string; sign: string }> = {
  wolf: { color: '#7a3350', pale: '#f8e0e6', light: '#f4a6bb', sign: 'M3.500 2.800 8.700 7a9.500 9.500 0 0 1 6.600 0l5.200-4.200.6 9.400c0 3.900-3.400 5.600-5.400 7.100L12 22l-3.700-2.700c-2-1.500-5.400-3.200-5.400-7.100zM7.300 12.200l3.200 2.300.3-1.500zM16.700 12.200l-3.200 2.300-.3-1.500zM10.300 17.300h3.400L12 19.200z' },
  stargazer: { color: '#2b4f9e', pale: '#dfe8fb', light: '#a9c6ff', sign: 'M12 1.800l2.900 6.700 7.300.7-5.500 4.800 1.600 7.100-6.300-3.700-6.300 3.700 1.600-7.100-5.500-4.800 7.300-.7z' },
  lantern_keeper: { color: '#96610a', pale: '#ffefc9', light: '#ffd675', sign: 'M10.200 2h3.600v1.800h1.900v2.400H8.300V3.800h1.900zM7.200 7.700h9.600l1.500 10.500H5.700zM5 19.600h14V22H5zM12 9.600c1.700 1.900 2.500 3 2.500 4.300a2.500 2.500 0 0 1-5 0c0-1.300.8-2.400 2.500-4.300z' },
  villager: { color: '#4d6b3a', pale: '#e8f1da', light: '#c4dda0', sign: 'M12 2.300 22.300 11.500h-2.900V21.500h-5.200v-6.300H9.800v6.300H4.600V11.500H1.700z' },
};
export interface Gone { day: number; how: 'chased' | 'voted' | 'left' }
/** What the audience sees at this moment, for the picture and the panel alike. Nothing in it runs ahead of the broadcast. */
export interface Moment {
  game: WerewolfShow; /** the scene that is on; null = everybody is thinking */ scene: Scene | null; /** its number, and how far it is, 0..1 */ i: number; k: number;
  /** Scenes that are over. */ past: Scene[]; /** Dark: the night is being decided or shown. */ night: boolean; /** Night 2 comes before day 2. */ day: number;
  gone: Map<string, Gone>; /** roles the audience knows by now */ roles: Map<string, Role>;
  /** Wolves nobody has found yet, everybody who is still here, and how many of the others may still go before the wolves have won. */ hidden: number; here: number; margin: number; /** Votes still to come, the one that is on included. */ votes: number; /** The next vote is the last chance to stop them. */ must: boolean;
  /** Secrets are open: the game is over, or a replay is watched that way. */ open: boolean; winner: Side | null;
}
/** Somebody leaves in this part of a scene, and the role is turned over in that one. */
export const LEAVES = 0.3, TURNS = 0.52;
export function momentOf(d: Pick<Display, 'match' | 't' | 'now' | 'replay'>, reveal = revealCell.get()): Moment | null {
  const { match: m } = d, game = m.game as WerewolfShow | undefined; if (!game?.beats || !('wolves' in game)) return null;
  const on = beatOf(d), i = on?.i ?? -1, all = game.beats, last = i >= 0 ? all[i]! : null, ended = last?.kind === 'end', scene = last && (d.replay || on!.k < 1 || ended) ? last : null, k = scene ? on!.k : 1, past = all.slice(0, scene ? i : i + 1);
  const gone = new Map<string, Gone>(), roles = new Map<string, Role>(), leaves = (s: Scene, at: number) => { if (!('gone' in s) || !s.gone || at < LEAVES) return; gone.set(s.gone, { day: s.day, how: s.kind === 'dawn' ? 'chased' : s.kind === 'left' ? 'left' : 'voted' }); if (at >= TURNS) roles.set(s.gone, s.role!); }; past.forEach((s) => leaves(s, 1)); if (scene) leaves(scene, k);
  const open = !!game.roles && (ended || (d.replay && reveal)); if (open) for (const [id, r] of Object.entries(game.roles!)) roles.set(id, r);
  const votes = ended ? 0 : game.days - (scene?.day ?? game.day) + Number(scene?.kind !== 'verdict'), n = m.players.length, here = n - gone.size, hidden = game.wolves - [...gone.keys()].filter((id) => roles.get(id) === 'wolf').length;
  return { game, scene, i, k, past, gone, roles, open, here, hidden, day: scene?.day ?? game.day, night: scene ? scene.kind === 'night' || (scene.kind === 'dawn' && k < 0.12) : game.part === 'night', margin: Math.max(0, Math.min(here - 2 * hidden, n <= RULES.small ? here - 3 : n)), votes, must: !ended && scene?.kind !== 'verdict' && hidden >= votes, winner: ended ? last.winner : null };
}
export type VoteScene = Extract<Scene, { kind: 'vote' }>;
/** When a vote is on its way, and when it lands, as shares of the scene. */
export const flight = (i: number, n: number, k: number) => Math.max(0, Math.min(1, (k - 0.06 - (0.42 * i) / Math.max(1, n)) / 0.34));
/** The votes that have landed, by whom they are for, most first. Nobody = null. */
export function tally(s: VoteScene, k = 1) {
  const all = new Map<string | null, string[]>(); s.votes.forEach((v, i) => { if (flight(i, s.votes.length, k) >= 1) all.set(v.target, [...(all.get(v.target) ?? []), v.by]); });
  return [...all].map(([target, by]) => ({ target, by })).sort((a, b) => b.by.length - a.by.length || Number(!a.target) - Number(!b.target));
}
/** Why the game ended, told from the scenes. */
export function whyOf(m: Moment): string {
  const before = m.past.at(-1); if (m.winner === 'village') return before?.kind === 'left' ? 'werewolf.why.gone' : 'werewolf.why.found';
  return m.here <= 2 * m.hidden ? 'werewolf.why.many' : m.hidden > m.game.days - m.day && before?.kind === 'verdict' ? (m.hidden > 1 ? 'werewolf.why.days' : 'werewolf.why.time') : 'werewolf.why.few';
}
