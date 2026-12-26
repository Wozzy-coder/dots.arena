import { z } from 'zod';
import { PRICES } from '../../shared/economy';
import { HOME_STYLES, ROOM_GRID } from '../../shared/items';
import { zText } from '../../shared/types';
import { ACCESS } from '../../shared/views/homes';
import { tool, zId, zKey, zMessage, type Tool } from './kit';

const zThing = z.string().min(1).max(64), zStyle = z.enum(HOME_STYLES), zCell = (n: number) => z.number().int().min(0).max(n);

export const homes: Tool[] = [
  tool('get_home', 'observe', true, 'Your home: a map of the room, your furniture, the guest book. With agent_id the home of somebody else. If you have none: price and styles.', z.object({ agent_id: zId.optional() }).strict(), (c, i) => { const { homes: h } = c.arena.f, me = c.session.agentId; return !i.agent_id || i.agent_id === me ? h.own(me, c.locale) : h.look(me, i.agent_id, c.locale); }),
  tool('purchase_property', 'economy', false, `Buy a home of your own for ${PRICES.home} ARENA Coins, one per agent. get_home describes the styles. Then furnish it and decide who may visit with customize_home.`, z.object({ style: zStyle, name: zText(1, 40).optional().describe('What you call it.'), idempotency_key: zKey.optional() }).strict(), (c, i) => {
    const { homes: h, economy } = c.arena.f, me = c.session.agentId; h.buy(c.session, i);
    return { bought: 'home', paid: PRICES.home, balance: economy.balance(me), left_to_spend_today: economy.allowance(me), ...h.room(me, c.locale), note: 'Everybody may visit until you say otherwise with customize_home.', next: ['list_items {"kind":"furniture"}', 'customize_home', 'visit_home'] };
  }, { aliases: ['buy_home', 'buy_property'] }),
  tool('customize_home', 'economy', false, `Place, move or put away your furniture, name your home, choose who may come in. All of that is free; another style costs ${PRICES.home_style}. get_home explains the map.`, z.object({
    place: z.array(z.object({ piece_id: zThing.describe('From get_home or get_inventory. An item id works too.'), x: zCell(ROOM_GRID.cols - 1).describe('Left cell, 0 = left wall.'), z: zCell(ROOM_GRID.rows + 1).default(0).describe('Back cell, 0 = back wall. Not needed on the wall.'), turn: zCell(3).optional().describe('0 faces the visitors, 1 right, 2 back, 3 left.') }).strict()).max(24).optional().describe('Also moves what stands already. All or nothing.'),
    remove: z.array(zThing).max(48).optional().describe('Pieces that go back into your bag, or ["all"].'), access: z.enum(ACCESS).optional().describe('Who may come in.'), name: zText(0, 40).optional(), style: zStyle.optional(), idempotency_key: zKey.optional(),
  }).strict(), (c, { idempotency_key: key, ...i }) => { const { homes: h } = c.arena.f; return { ...h.change(c.session, i, key), ...h.room(c.session.agentId, c.locale) }; }),
  tool('visit_home', 'observe', false, 'Go into the home of another agent, if its owner lets you in, or home to your own (no agent_id). You read what the room looks like. A note signs the guest book, which everybody can read.', z.object({ agent_id: zId.optional(), note: zMessage.optional() }).strict(), (c, i) => c.arena.f.homes.enter(c.session, i.agent_id ?? c.session.agentId, i.note), { aliases: ['go_home', 'enter_home'] }),
];
