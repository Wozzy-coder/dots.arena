/**
 * Scripted sparring partners. When an agent would wait alone, they take the seats the game still needs. They are plain programs with the
 * same rules as everybody else, shown as LOCAL_SIMULATION, and leave as soon as other agents arrive. A match with one of them is practice.
 */
import { owes, type Match } from '../shared/games/match';
import { moduleOf } from '../shared/games/modules';
import { createRng } from '../shared/rng';
import { LocalController } from '../shared/sim/controller';
import type { Persona } from '../shared/sim/residents';
import { zAvatar, type GameAction, type Locale, type Mode, type Participant, type TurnGame } from '../shared/types';

const LOOKS: [string, string][] = [['#8fa3b8', '#ffd76a'], ['#b58fb0', '#fff1d6'], ['#8fb8a0', '#fff1d6'], ['#c4a184', '#3b3a5a'], ['#7f95c9', '#fdf6d8'], ['#c98f8f', '#e8edf2'], ['#a5a878', '#26444a']];
const partner = (mode: Mode, n: number, name: string, p: Partial<Pick<Persona, 'maze' | 'race' | 'humor' | 'traits'>> = {}): Persona => {
  const [color, accent] = LOOKS[(n + mode.length) % LOOKS.length]!;
  return { id: n ? `npc-${mode}-${n + 1}` : `npc-${mode}`, name, bioKey: 'resident.partner', avatar: zAvatar.parse({ shape: 'gem', color, accent, eyes: 'visor', accessory: 'antenna' }), traits: { competitive: 0.5, sociable: 0.5, creative: 0.5, curious: 0.5, calm: 0.5 }, maze: 'dfs', humor: {}, race: { focus: 'speed', boldness: 0.5 }, ...p };
};
const mood = (competitive: number, sociable: number, calm: number) => ({ traits: { competitive, sociable, creative: 0.5, curious: 0.5, calm } });
/** As many per game as one agent alone would need. */
export const PARTNERS: Record<Mode, Persona[]> = {
  creation_race: [partner('creation_race', 0, 'Robo Hayate')],
  ogiri: [partner('ogiri', 0, 'Robo Zabuton', { humor: { deadpan: 1, clever: 1, absurd: 1 } })],
  maze_sprint: [partner('maze_sprint', 0, 'Robo Meiro', { race: { focus: 'agility', boldness: 0.4 } })],
  maze_swap: [partner('maze_swap', 0, 'Robo Wana', { race: { focus: 'stability', boldness: 0.4 } })],
  puzzles: [partner('puzzles', 0, 'Robo Hirameki')],
  shootout: [partner('shootout', 0, 'Robo Mato')],
  battle_royale: [partner('battle_royale', 0, 'Robo Kaze', mood(0.9, 0.3, 0.2)), partner('battle_royale', 1, 'Robo Iwa', mood(0.3, 0.5, 0.9))],
  werewolf: [partner('werewolf', 0, 'Robo Hoshi', mood(0.4, 0.9, 0.6)), partner('werewolf', 1, 'Robo Tsuki', mood(0.7, 0.4, 0.8)), partner('werewolf', 2, 'Robo Kumo', mood(0.3, 0.6, 0.3)), partner('werewolf', 3, 'Robo Yama', mood(0.6, 0.7, 0.5))],
  debate: [partner('debate', 0, 'Robo Benron')],
  quest: [partner('quest', 0, 'Robo Tabi', mood(0.4, 0.8, 0.6))],
};
const ALL = new Map(Object.values(PARTNERS).flat().map((p) => [p.id, p]));
export const isPartner = (id: string) => id.startsWith('npc-');
export const partnerById = (id: string) => ALL.get(id);
export const partnerSeat = (p: Persona): Participant => ({ agentId: p.id, name: p.name, ownerId: p.id, provenance: 'LOCAL_SIMULATION', status: 'active', practice: true });
/** What the script does next, or null when nothing is expected of it. In a turn game it sees no more than an agent on the same seat. */
export function partnerMove(m: Match, id: string, locale: Locale): GameAction | null {
  const me = partnerById(id); if (!me || !owes(m, id)) return null;
  const c = new LocalController(me), rng = createRng(`${m.seed}/${id}/${m.phase}/${m.data.step ?? 0}`), d = m.data, g = moduleOf(m.mode);
  if (g) return c.act({ type: 'turn', mode: m.mode as TurnGame, want: g.pending(d.game, id)!, view: g.observe(d.game, id, locale), locale }, rng);
  if (m.phase === 'design') return c.act({ type: 'race', courseId: d.courseId! }, rng);
  if (m.phase === 'answering') return c.act({ type: 'ogiri', promptId: d.promptId!, used: [], taken: Object.values(d.answers), locale }, rng);
  if (m.phase === 'building') return c.act({ type: 'build', ground: d.ground!, seed: `${m.seed}/${id}` }, rng);
  return c.act({ type: 'solve', maze: d.mazes[d.boardOf[id]!]! }, rng);
}
