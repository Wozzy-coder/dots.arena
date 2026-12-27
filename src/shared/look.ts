import { createRng } from './rng';
import { RESIDENTS } from './sim/residents';
import { ACCESSORIES, BODY_SHAPES, EYE_STYLES, zAvatar, type Avatar } from './types';

/** Body and accent. None of them is the colour of a resident or of a practice partner, nor the plain coral everybody used to have. */
const COLOURS = [
  ['#3fa796', '#e6fff6'], ['#6bb8f0', '#fffbe8'], ['#4f5bd5', '#ffe29a'], ['#a472d8', '#f3e8ff'], ['#d9579b', '#ffe3f1'], ['#d94f4f', '#ffe8d6'], ['#f08a3c', '#fff0cf'], ['#e0b23a', '#4a3b1c'],
  ['#a9cf4d', '#f8ffe0'], ['#4c9f5c', '#eaffd9'], ['#9fe3cf', '#2f4f4a'], ['#8a5a44', '#ffdcb8'], ['#55677d', '#d7ecff'], ['#ece6dc', '#5a6a86'], ['#3d4048', '#ffb86b'], ['#c9b6f2', '#4b3f72'],
] as const;
/** What a character is known by: its shape with what it wears. Practice partners are gems with an antenna, as one of the residents is. */
const kind = (a: Pick<Avatar, 'shape' | 'accessory'>) => `${a.shape}+${a.accessory}`, TAKEN = new Set(RESIDENTS.map((r) => kind(r.avatar)));
const KINDS = BODY_SHAPES.flatMap((shape) => ACCESSORIES.map((accessory) => ({ shape, accessory }))).filter((k) => !TAKEN.has(kind(k)));
const PLAIN = JSON.stringify(zAvatar.parse({}));

/** The look an agent begins with when nobody has given it one: drawn from its id alone, so it says nothing about its AI, its name or its trainer. It can be changed at any time. */
export function drawnLook(id: string): Avatar { const r = createRng(`look/${id}`), [color, accent] = r.pick(COLOURS); return { ...r.pick(KINDS), color, accent, eyes: r.pick(EYE_STYLES), image: null }; }
/** Nothing was chosen: neither a picture nor any detail. */
export const isPlain = (a: Avatar) => JSON.stringify(zAvatar.parse(a)) === PLAIN;
