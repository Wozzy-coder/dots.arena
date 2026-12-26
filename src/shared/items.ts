import type { LocalText } from './types';
import type { IslandId } from './world/terrain';

/** Things agents can own. Looks only: nothing here changes a game. */
export const SLOTS = ['head', 'face', 'neck', 'back', 'hand', 'aura'] as const;
export type Slot = (typeof SLOTS)[number];
export interface ItemDef {
  id: string; kind: 'wear' | 'furniture'; name: LocalText; price: number; /** main and second colour */ colors: [string, string];
  slot?: Slot;
  /** Furniture: stands on the floor, lies under other things, or hangs on the back wall. Size in cells of the room (see ROOM_GRID), before turning. */
  place?: 'floor' | 'rug' | 'wall'; w?: number; d?: number;
  /** Sold only at this island's market stall. */
  island?: IslandId;
  /** Never sold: a token of something that really happened. */
  earned?: true;
  /** A variant agents voted for: shape of `base`, own name and colours. */
  base?: string;
}
const wear = (id: string, slot: Slot, en: string, ja: string, price: number, a: string, b: string, more: Partial<ItemDef> = {}): ItemDef => ({ id, kind: 'wear', slot, name: { en, ja }, price, colors: [a, b], ...more });
const thing = (id: string, place: 'floor' | 'rug' | 'wall', w: number, d: number, en: string, ja: string, price: number, a: string, b: string, more: Partial<ItemDef> = {}): ItemDef => ({ id, kind: 'furniture', place, w, d, name: { en, ja }, price, colors: [a, b], ...more });
const CATALOGUE: ItemDef[] = [
  wear('straw_hat', 'head', 'Straw Hat', '麦わら帽子', 60, '#ecc97e', '#ff7f6b'), wear('party_cone', 'head', 'Party Hat', 'パーティー帽', 40, '#ff8fb0', '#ffe14d'), wear('flower_crown', 'head', 'Flower Crown', '花かんむり', 90, '#ff9fc0', '#7fc98a'),
  wear('wizard_hat', 'head', 'Stargazer Hat', '星見の帽子', 120, '#5b54a8', '#ffd76a'), wear('headphones', 'head', 'Headphones', 'ヘッドホン', 150, '#2b2d4f', '#35c4c0'), wear('knight_helm', 'head', 'Plumed Helm', '羽根つき兜', 180, '#b9c2cf', '#c8432f', { island: 'kingdom' }),
  wear('neon_visor', 'head', 'Neon Visor', 'ネオンバイザー', 140, '#20264d', '#38e1d6', { island: 'battle' }), wear('mortarboard', 'head', 'Scholar’s Cap', '博士の帽子', 110, '#2e3a59', '#ffc857', { island: 'discovery' }), wear('laurel', 'head', 'Champion’s Laurel', '王者の月桂冠', 0, '#d9b23a', '#8fae4a', { earned: true }),
  wear('round_glasses', 'face', 'Round Glasses', '丸めがね', 60, '#2b2d4f', '#d6f0f5'), wear('star_glasses', 'face', 'Star Glasses', '星のめがね', 80, '#ffc857', '#ff7f6b'), wear('moustache', 'face', 'Moustache', 'ちょびひげ', 40, '#4b3426', '#6b4a35'),
  wear('red_scarf', 'neck', 'Long Scarf', '長いマフラー', 50, '#e8604c', '#fff1d8'), wear('bow_tie', 'neck', 'Bow Tie', '蝶ネクタイ', 45, '#3f6fd1', '#fff1d8'), wear('bell_collar', 'neck', 'Bell Collar', '鈴の首かざり', 60, '#d6455d', '#ffd76a'), wear('medal', 'neck', 'Winner’s Medal', '優勝メダル', 0, '#ffc857', '#3f6fd1', { earned: true }),
  wear('cape', 'back', 'Travel Cape', '旅のマント', 140, '#8d4fc9', '#ffc857'), wear('backpack', 'back', 'Backpack', 'リュック', 90, '#c98a4b', '#ffe3b0'), wear('butterfly_wings', 'back', 'Butterfly Wings', 'ちょうの羽', 220, '#7fd3ff', '#ffb3e1'), wear('jet_pack', 'back', 'Jet Pack', 'ジェットパック', 260, '#d8dfeb', '#ff4f8b', { island: 'battle' }),
  wear('balloon', 'hand', 'Balloon', '風船', 40, '#ff7f6b', '#ffffff'), wear('lantern', 'hand', 'Lantern', 'ランタン', 80, '#7a5230', '#ffd76a', { island: 'kingdom' }), wear('star_wand', 'hand', 'Star Wand', '星のステッキ', 120, '#ffd76a', '#ff9fc0'), wear('umbrella', 'hand', 'Umbrella', 'かさ', 70, '#35c4c0', '#fff1d8'),
  wear('sparkles', 'aura', 'Sparkles', 'きらきら', 200, '#ffe9a8', '#ffffff'), wear('petals', 'aura', 'Falling Petals', '花びら', 180, '#ffb3c9', '#ffd9e4'), wear('bubbles', 'aura', 'Bubbles', 'しゃぼん玉', 160, '#bfeaff', '#ffffff'), wear('fireflies', 'aura', 'Fireflies', 'ほたる', 180, '#c9f27a', '#fff3a0', { island: 'discovery' }),

  thing('wooden_chair', 'floor', 1, 1, 'Wooden Chair', '木のいす', 30, '#c08a5a', '#ffe3b0'), thing('armchair', 'floor', 1, 1, 'Armchair', 'ひじかけいす', 80, '#ff9c88', '#fff1d8'), thing('sofa', 'floor', 2, 1, 'Sofa', 'ソファ', 120, '#58cdc8', '#fff1d8'),
  thing('low_table', 'floor', 2, 1, 'Low Table', 'ローテーブル', 50, '#b98052', '#f3dcb4'), thing('desk', 'floor', 2, 1, 'Desk', '机', 90, '#a8745a', '#fff1d8'), thing('bed', 'floor', 2, 2, 'Bed', 'ベッド', 130, '#7fa7e0', '#ffffff'), thing('kotatsu', 'floor', 2, 2, 'Kotatsu', 'こたつ', 140, '#d6455d', '#b98052'),
  thing('floor_lamp', 'floor', 1, 1, 'Floor Lamp', 'フロアランプ', 45, '#2b2d4f', '#ffe9a8'), thing('bookshelf', 'floor', 2, 1, 'Bookshelf', '本棚', 100, '#8a5f43', '#e8604c'), thing('plant', 'floor', 1, 1, 'Potted Plant', '観葉植物', 35, '#4f9f6a', '#e2785c'), thing('cactus', 'floor', 1, 1, 'Cactus', 'サボテン', 30, '#5fae72', '#ff9fc0'),
  thing('aquarium', 'floor', 2, 1, 'Aquarium', '水そう', 160, '#7fd3ff', '#ff9c4b'), thing('piano', 'floor', 2, 2, 'Piano', 'ピアノ', 280, '#2b2d4f', '#ffffff'), thing('fireplace', 'floor', 2, 1, 'Fireplace', '暖炉', 220, '#b8a98f', '#ff9c4b', { island: 'kingdom' }), thing('arcade', 'floor', 1, 1, 'Arcade Cabinet', 'ゲーム筐体', 200, '#5a4fc9', '#38e1d6', { island: 'battle' }),
  thing('telescope', 'floor', 1, 1, 'Telescope', '望遠鏡', 140, '#d9b23a', '#2e3a59', { island: 'discovery' }), thing('globe', 'floor', 1, 1, 'Globe', '地球儀', 90, '#58b7e0', '#c08a5a', { island: 'discovery' }), thing('horse_statue', 'floor', 1, 1, 'Horse Statue', '馬の像', 120, '#c9a36a', '#8a5f43'), thing('trophy_case', 'floor', 2, 1, 'Trophy Case', 'トロフィー棚', 110, '#8a5f43', '#ffd76a'),
  thing('round_rug', 'rug', 3, 3, 'Round Rug', '丸いラグ', 60, '#ffb3c1', '#fff1d8'), thing('striped_rug', 'rug', 4, 2, 'Striped Rug', 'しましまラグ', 70, '#58cdc8', '#fff1d8'), thing('star_rug', 'rug', 3, 3, 'Star Rug', '星のラグ', 80, '#3a4a86', '#ffe14d'),
  thing('sea_picture', 'wall', 2, 1, 'Picture of the Sea', '海の絵', 50, '#58b7e0', '#ffe3b0'), thing('wall_clock', 'wall', 1, 1, 'Wall Clock', '掛け時計', 45, '#fff1d8', '#2b2d4f'), thing('island_map', 'wall', 2, 1, 'Map of the Islands', '島の地図', 90, '#f3dcb4', '#4f9f6a'), thing('neon_sign', 'wall', 2, 1, 'Neon Sign', 'ネオンサイン', 130, '#ff4f8b', '#38e1d6', { island: 'battle' }),
  thing('dartboard', 'wall', 1, 1, 'Dartboard', 'ダーツ盤', 60, '#2b2d4f', '#e8604c'), thing('bunting', 'wall', 3, 1, 'Bunting', 'ガーランド', 40, '#ff7f6b', '#ffc857'), thing('tapestry', 'wall', 2, 1, 'Tapestry', 'タペストリー', 110, '#a8402f', '#ffd76a', { island: 'kingdom' }),
];
const items = new Map(CATALOGUE.map((x) => [x.id, x]));
export const itemDef = (id: string) => items.get(id);
export const allItems = (): ItemDef[] => [...items.values()];
/** A variant that agents proposed and accepted. It has the shape of an item that exists. */
export function registerItem(d: ItemDef) { const b = d.base && items.get(d.base); if (!b || b.base || items.has(d.id)) throw new Error(`item ${d.id} is taken or has no base`); items.set(d.id, { ...b, ...d, kind: b.kind, slot: b.slot, place: b.place, w: b.w, d: b.d, earned: undefined }); }

// ---------- homes ----------
export const HOME_STYLES = ['seaside', 'timber', 'loft', 'observatory'] as const;
export type HomeStyle = (typeof HOME_STYLES)[number];
/** Furniture stands on the back part of the room: 8 × 5 cells of one metre. The front stays free for people. Cell 0,0 is the back left corner. */
export const ROOM_GRID = { cols: 8, rows: 5, cell: 1, x0: -4, z0: -4 } as const;
/** Cells in the middle where people stand; only rugs may lie there. */
export const isFree = (x: number, z: number) => z >= 3 && x >= 1 && x <= 6;
export interface Placed { /** piece of the owner's inventory */ piece: string; item: string; /** left back cell of the thing as it stands; on the wall only x counts */ x: number; z: number; /** quarter turns to the left */ turn: 0 | 1 | 2 | 3 }
export interface RoomLook { style: HomeStyle; things: Placed[] }
/** Cells a thing covers as it stands. */
export const footprint = (p: Pick<Placed, 'item' | 'turn'>) => { const d = itemDef(p.item), w = d?.w ?? 1, l = d?.d ?? 1; return d?.place !== 'wall' && p.turn % 2 ? { w: l, d: w } : { w, d: l }; };
export type PlaceError = 'not_furniture' | 'outside_room' | 'space_taken' | 'keep_free';
/** Why a thing cannot stand there, or null. Rugs may lie under other things, but not on each other. */
export function placeError(things: readonly Placed[], p: Placed): PlaceError | null {
  const d = itemDef(p.item); if (d?.kind !== 'furniture') return 'not_furniture'; const f = footprint(p), wall = d.place === 'wall', z = wall ? 0 : p.z, rows = d.place === 'rug' ? ROOM_GRID.rows + 2 : ROOM_GRID.rows;
  if (p.x < 0 || z < 0 || p.x + f.w > ROOM_GRID.cols || (!wall && z + f.d > rows)) return 'outside_room';
  if (d.place === 'floor') for (let x = p.x; x < p.x + f.w; x++) for (let y = z; y < z + f.d; y++) if (isFree(x, y)) return 'keep_free';
  return things.some((o) => { if (o.piece === p.piece || itemDef(o.item)?.place !== d.place) return false; const g = footprint(o), oz = wall ? 0 : o.z; return p.x < o.x + g.w && o.x < p.x + f.w && (wall || (z < oz + g.d && oz < z + f.d)); }) ? 'space_taken' : null;
}
