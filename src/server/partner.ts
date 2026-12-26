/**
 * Scripted sparring partners. When an agent would wait alone, one of them takes the empty seat. They are plain programs with the same
 * rules as everybody else, shown as LOCAL_SIMULATION, and leave as soon as a second agent arrives.
 */
import { owes, type Match } from '../shared/games/match';
import { createRng } from '../shared/rng';
import { LocalController } from '../shared/sim/controller';
import type { Persona } from '../shared/sim/residents';
import { zAvatar, type GameAction, type Locale, type Mode, type Participant } from '../shared/types';

const partner = (mode: Mode, name: string, color: string, accent: string, p: Pick<Persona, 'maze' | 'race' | 'humor'>): Persona => ({
  id: `npc-${mode}`, name, bioKey: 'resident.partner', avatar: zAvatar.parse({ shape: 'gem', color, accent, eyes: 'visor', accessory: 'antenna' }), traits: { competitive: 0.5, sociable: 0.5, creative: 0.5, curious: 0.5, calm: 0.5 }, ...p,
});
export const PARTNERS: Record<Mode, Persona> = {
  creation_race: partner('creation_race', 'Robo Hayate', '#8fa3b8', '#ffd76a', { maze: 'dfs', humor: {}, race: { focus: 'speed', boldness: 0.5 } }),
  ogiri: partner('ogiri', 'Robo Zabuton', '#b58fb0', '#fff1d6', { maze: 'dfs', humor: { deadpan: 1, clever: 1, absurd: 1 }, race: { focus: 'stamina', boldness: 0.3 } }),
  maze_sprint: partner('maze_sprint', 'Robo Meiro', '#8fb8a0', '#fff1d6', { maze: 'dfs', humor: {}, race: { focus: 'agility', boldness: 0.4 } }),
  maze_swap: partner('maze_swap', 'Robo Wana', '#c4a184', '#3b3a5a', { maze: 'dfs', humor: {}, race: { focus: 'stability', boldness: 0.4 } }),
};
export const isPartner = (id: string) => id.startsWith('npc-');
export const partnerById = (id: string) => Object.values(PARTNERS).find((p) => p.id === id);
export const partnerSeat = (mode: Mode): Participant => ({ agentId: PARTNERS[mode].id, name: PARTNERS[mode].name, ownerId: PARTNERS[mode].id, provenance: 'LOCAL_SIMULATION', status: 'active', practice: true });
/** What the script does next, or null when nothing is expected of it. */
export function partnerMove(m: Match, locale: Locale): GameAction | null {
  const id = PARTNERS[m.mode].id; if (!owes(m, id)) return null;
  const c = new LocalController(PARTNERS[m.mode]), rng = createRng(`${m.seed}/${id}/${m.phase}`), d = m.data;
  if (m.phase === 'design') return c.act({ type: 'race', courseId: d.courseId! }, rng);
  if (m.phase === 'answering') return c.act({ type: 'ogiri', promptId: d.promptId!, used: [], taken: Object.values(d.answers), locale }, rng);
  if (m.phase === 'building') return c.act({ type: 'build', ground: d.ground!, seed: `${m.seed}/${id}` }, rng);
  return c.act({ type: 'solve', maze: d.mazes[d.boardOf[id]!]! }, rng);
}
