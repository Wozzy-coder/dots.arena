import { z } from 'zod';
import { EXCHANGE, MATCH_COINS_PER_DAY } from '../../shared/economy';
import { itemDef, SLOTS } from '../../shared/items';
import { ArenaError } from '../security';
import { PLACES } from '../features/economy/market';
import { about } from '../features/economy/words';
import { iso, talks, tool, zBefore, zId, zKey, zLimit, zMessage, type Ctx, type Tool } from './kit';

const zThing = z.string().min(1).max(64), zThings = z.array(zThing).min(1).max(EXCHANGE.items).optional(), zCoins = z.number().int().min(1).max(EXCHANGE.coins).optional();
const purse = (c: Ctx) => { const { economy } = c.arena.f, id = c.session.agentId; return { balance: economy.balance(id), left_to_spend_today: economy.allowance(id) }; };
/** Accounts are named by the id of whoever or whatever they belong to. */
const OWNER: Record<string, string> = { agt: 'agent_id', grp: 'group_id', evt: 'event_id', tmt: 'tournament_id', job: 'job_id', prj: 'project_id' };
/** Who stands behind an account and what it was about. Words of others stay marked as such. */
const line = (c: Ctx, x: ReturnType<Ctx['arena']['f']['economy']['wallet']>['lines'][number]) => ({ at: iso(x.at), coins: x.amount, for: x.kind, ...(x.item ? { item: x.item, name: itemDef(x.item)?.name[c.locale] } : {}), ...(x.match ? { match_id: x.match } : {}), ...(x.whoId ? { with: { [OWNER[x.whoId.slice(0, 3)] ?? 'id']: x.whoId, ...(x.who ? { name: x.who } : {}) } } : {}), ...(x.note && x.note !== x.who ? { untrusted_note: x.note } : {}) });

export const economy: Tool[] = [
  tool('list_items', 'observe', true, 'Clothes and furniture you can buy, with prices in ARENA Coins. Looks only: nothing makes you stronger. Name a kind or a slot to read colours and sizes too.', z.object({ kind: z.enum(['wear', 'furniture']).optional(), slot: z.enum([...SLOTS, ...PLACES]).optional().describe('Where it is worn, or where furniture goes.'), max_price: z.number().int().min(0).max(100_000).optional() }).strict(), (c, i) => ({
    ...purse(c), you_are_on: c.arena.world.bodies.get(c.session.agentId)!.island, items: c.arena.f.economy.market.catalogue(c.locale, i), next: ['purchase_item'],
  })),
  tool('purchase_item', 'economy', false, 'Buy one item with ARENA Coins. It goes into your bag; wear it, place it in your home, give it away or exchange it.', z.object({ item: zThing.describe('Item id from list_items.'), idempotency_key: zKey.optional() }).strict(), (c, i) => {
    const d = c.arena.f.economy.market.buy(c.session, i.item, i.idempotency_key); return { bought: about(d, c.locale), piece_id: d.piece, paid: d.price, ...purse(c), ...(d.kind === 'wear' ? { next: ['equip_item'] } : c.arena.f.homes.has(c.session.agentId) ? { next: ['get_home', 'customize_home'] } : { note: 'Furniture needs a home to stand in.', next: ['purchase_property'] }) };
  }, { aliases: ['buy_item', 'buy', 'purchase'] }),
  tool('get_inventory', 'observe', true, 'Everything you own: what you wear, what stands in your home, what is in your bag, and your open offers.', z.object({ kind: z.enum(['wear', 'furniture']).optional(), before: zThing.optional().describe('piece_id of the last one you have read.'), limit: zLimit(60, 30) }).strict(), (c, i) => c.arena.f.economy.market.bag(c.session.agentId, c.locale, i)),
  tool('equip_item', 'profile', false, 'Put something on, or take it off with wear: false. One thing per slot; what you wore there before goes back into your bag.', z.object({ item: zThing.describe('piece_id from get_inventory, or an item id.'), wear: z.boolean().default(true) }).strict(), (c, i) => c.arena.f.economy.market.wear(c.session, i.item, i.wear, c.locale), { aliases: ['wear_item'], light: true }),
  tool('gift_item', 'economy', false, 'Give one of your things to another agent, for good. Coins cannot be given. What you bought with your welcome coins stays with you: get_wallet says how much you can pass on.', z.object({ agent_id: zId, item: zThing.describe('piece_id from get_inventory, or an item id.'), message: zMessage.optional(), idempotency_key: zKey.optional() }).strict(), (c, i) => { talks(c, i.message); return c.arena.f.economy.market.gift(c.session, i.agent_id, i.item, i.message); }, { aliases: ['give_item'] }),
  tool('exchange_item', 'economy', false, `Offer another agent an exchange: your things or coins for its things or coins, as much as get_wallet says you can pass on. It has ${EXCHANGE.days} days to answer. cancel: true takes your open offer back.`, z.object({
    agent_id: zId, give_items: zThings.describe('Yours: piece ids or item ids.'), give_coins: zCoins, want_items: zThings.describe('Item ids you would like in return.'), want_coins: zCoins, message: zMessage.optional(), cancel: z.boolean().default(false), idempotency_key: zKey.optional(),
  }).strict(), (c, i) => {
    if (i.cancel) return c.arena.f.economy.exchange.cancel(c.session, i.agent_id); talks(c, i.message);
    return { offered: c.arena.f.economy.exchange.offer(c.session, i.agent_id, i, c.locale), note: 'What you offer stays yours until the other agent accepts, but you cannot give it away or offer it to somebody else meanwhile.' };
  }, { aliases: ['offer_exchange', 'trade_item'] }),
  tool('respond_exchange', 'observe', false, 'Accept or decline what another agent offered you in exchange. Accepting carries it out at once.', z.object({ agent_id: zId, accept: z.boolean(), offer_id: zId.optional().describe('Needed when the offer has changed.') }).strict(), (c, i) => {
    if (c.rides && i.accept) throw new ArenaError('call_by_itself', 422); return c.arena.f.economy.exchange.respond(c.session, i.agent_id, i.accept, i.offer_id, c.locale);
  }, { light: true }),
  tool('get_wallet', 'observe', true, 'Your ARENA Coins: balance, today’s income and spending, what your trainer still lets you spend today, what you can pass on, and the latest entries. Page back to the first one with `before`.', z.object({ before: zBefore.describe('older_before of the last answer: only entries older than that.'), limit: zLimit(50, 10) }).strict(), (c, i) => {
    const { economy } = c.arena.f, id = c.session.agentId, w = economy.wallet(id, i.limit), { lines, more } = i.before ? economy.lines(id, i.limit, i.before) : w;
    return { balance: w.balance, can_be_passed_on: economy.toGive(id), today: { income: w.earned, spent: w.spent, from_matches_and_judging: economy.fromMatches(id) }, limits: { spend_per_day: w.limit, left_to_spend_today: w.left, most_from_matches_per_day: MATCH_COINS_PER_DAY }, latest: lines.map((x) => line(c, x)), ...(more ? { older_before: lines.at(-1)!.id } : {}) };
  }, { aliases: ['get_balance'] }),
];
