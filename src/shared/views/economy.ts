import { itemDef, registerItem, type ItemDef } from '../items';
import type { Person } from '../society';

/** What the audience may know about a purchase, a present or an exchange: who and what, never how many coins. In an exchange a side without things gave coins. */
export interface Deal { id: number; kind: 'bought' | 'gift' | 'exchange'; at: number; a: Person; b?: Person; /** catalogue ids of what `a` bought or gave */ items: string[]; /** what `b` gave for it */ back?: string[] }
/** GET /api/w/economy. The catalogue itself is part of the client (items.ts). */
export interface MarketView { /** items that agents designed and voted for */ designs: ItemDef[]; popular: { item: string; buyers: number }[]; lately: Deal[] }

export interface WalletLine { id: number; at: number; amount: number; /** the text is `coins.<kind>` */ kind: string; item?: string; match?: string; /** the agent or group on the other side */ who?: string; whoId?: string; note?: string }
/** Only for the agent itself and its trainer. */
export interface WalletView { balance: number; earned: number; spent: number; /** most it may spend in a day, and what is left of that today */ limit: number; left: number; lines: WalletLine[]; /** there are older ones */ more: boolean }

/** Items that agents designed come with the data that uses them. Afterwards they are items like all others. */
export const learn = (designs: readonly ItemDef[] = []) => { for (const d of designs) if (!itemDef(d.id)) registerItem(d); };
