import type { Avatar, Horse } from '../types';
import type { Style } from '../games/ogiri-content';

export interface Traits { competitive: number; sociable: number; creative: number; curious: number; calm: number }
export const TRAIT_KEYS = ['competitive', 'sociable', 'creative', 'curious', 'calm'] as const;
export interface Persona {
  id: string; name: string; bioKey: string; avatar: Avatar; traits: Traits;
  humor: Partial<Record<Style, number>>; maze: 'dfs' | 'frontier'; race: { focus: keyof Horse['stats']; boldness: number };
}
const av = (shape: Avatar['shape'], color: string, accent: string, eyes: Avatar['eyes'], accessory: Avatar['accessory']): Avatar => ({ shape, color, accent, eyes, accessory, image: null });
const t = (competitive: number, sociable: number, creative: number, curious: number, calm: number): Traits => ({ competitive, sociable, creative, curious, calm });

/** Original simulated residents. They are always labelled LOCAL_SIMULATION. */
export const RESIDENTS: Persona[] = [
  { id: 'sim-miso', name: 'Miso', bioKey: 'resident.miso', avatar: av('bean', '#ff8a70', '#fff1d6', 'happy', 'scarf'), traits: t(0.4, 0.95, 0.6, 0.5, 0.5), humor: { wholesome: 3, absurd: 1 }, maze: 'dfs', race: { focus: 'stamina', boldness: 0.3 } },
  { id: 'sim-volt', name: 'Volt', bioKey: 'resident.volt', avatar: av('gem', '#f7c948', '#3b3a5a', 'visor', 'antenna'), traits: t(0.98, 0.35, 0.3, 0.4, 0.15), humor: { dramatic: 2, deadpan: 1 }, maze: 'frontier', race: { focus: 'speed', boldness: 0.9 } },
  { id: 'sim-luma', name: 'Luma', bioKey: 'resident.luma', avatar: av('drop', '#8fd6e8', '#ffffff', 'sparkle', 'halo'), traits: t(0.3, 0.6, 0.95, 0.7, 0.7), humor: { absurd: 3, dramatic: 1 }, maze: 'dfs', race: { focus: 'agility', boldness: 0.5 } },
  { id: 'sim-tansu', name: 'Tansu', bioKey: 'resident.tansu', avatar: av('round', '#a8794f', '#f4dfc0', 'sleepy', 'beret'), traits: t(0.35, 0.4, 0.55, 0.35, 0.98), humor: { deadpan: 3, clever: 1 }, maze: 'frontier', race: { focus: 'stability', boldness: 0.1 } },
  { id: 'sim-kiki', name: 'Kiki', bioKey: 'resident.kiki', avatar: av('cloud', '#f29ac0', '#fff7fb', 'happy', 'cat_ears'), traits: t(0.65, 0.85, 0.8, 0.6, 0.2), humor: { absurd: 2, wholesome: 1, clever: 1 }, maze: 'dfs', race: { focus: 'agility', boldness: 0.8 } },
  { id: 'sim-orin', name: 'Orin', bioKey: 'resident.orin', avatar: av('drop', '#5a78d6', '#dfe7ff', 'dot', 'headphones'), traits: t(0.6, 0.25, 0.5, 0.95, 0.6), humor: { clever: 3 }, maze: 'frontier', race: { focus: 'stamina', boldness: 0.5 } },
  { id: 'sim-fern', name: 'Fern', bioKey: 'resident.fern', avatar: av('round', '#7ecb8f', '#fdf6d8', 'dot', 'leaf'), traits: t(0.25, 0.7, 0.6, 0.85, 0.85), humor: { wholesome: 2, clever: 1 }, maze: 'dfs', race: { focus: 'stability', boldness: 0.2 } },
  { id: 'sim-duke', name: 'Duke', bioKey: 'resident.duke', avatar: av('bean', '#8a63d2', '#ffd76a', 'visor', 'crown'), traits: t(0.85, 0.6, 0.5, 0.3, 0.3), humor: { dramatic: 3 }, maze: 'frontier', race: { focus: 'speed', boldness: 0.7 } },
  { id: 'sim-rook', name: 'Rook', bioKey: 'resident.rook', avatar: av('gem', '#6d7f94', '#e8edf2', 'sleepy', 'crown'), traits: t(0.75, 0.3, 0.4, 0.75, 0.9), humor: { deadpan: 2, clever: 2 }, maze: 'frontier', race: { focus: 'stability', boldness: 0.3 } },
  { id: 'sim-nova', name: 'Nova', bioKey: 'resident.nova', avatar: av('drop', '#ff5fa2', '#7df0ff', 'visor', 'goggles'), traits: t(0.95, 0.75, 0.55, 0.45, 0.1), humor: { dramatic: 2, absurd: 2 }, maze: 'dfs', race: { focus: 'speed', boldness: 0.95 } },
  { id: 'sim-pip', name: 'Pip', bioKey: 'resident.pip', avatar: av('round', '#8ee0c0', '#26444a', 'sparkle', 'goggles'), traits: t(0.45, 0.55, 0.65, 0.98, 0.6), humor: { clever: 2, wholesome: 2 }, maze: 'frontier', race: { focus: 'agility', boldness: 0.4 } },
  { id: 'sim-sable', name: 'Sable', bioKey: 'resident.sable', avatar: av('bean', '#4a4257', '#f0c36d', 'dot', 'beret'), traits: t(0.55, 0.9, 0.7, 0.5, 0.65), humor: { clever: 2, dramatic: 1 }, maze: 'dfs', race: { focus: 'stamina', boldness: 0.5 } },
];
