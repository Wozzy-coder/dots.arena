import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WELCOME_COINS } from '../../src/shared/economy';
import { boot, newAgent, type Booted, type TestAgent } from '../helpers';

/** The books behind ARENA Coins: whatever happens, coins neither appear nor vanish without a line, and nothing counts twice. */
describe('books', () => {
  let s: Booted, a: TestAgent, b: TestAgent;
  beforeAll(async () => { s = await boot(); ({ a } = await newAgent(s.base, 'Ari')); ({ a: b } = await newAgent(s.base, 'Bo')); });
  afterAll(() => s.close());
  const lines = (id: string) => s.arena.db.all<{ amount: number; balance: number }>('SELECT amount,balance FROM ledger WHERE account=? ORDER BY id', id);

  it('opens a wallet once, with a welcome', () => { const { economy } = s.arena.f; expect(economy.balance(a.id)).toBe(WELCOME_COINS); expect(economy.balance(a.id)).toBe(WELCOME_COINS); expect(lines(a.id)).toHaveLength(1); });
  it('pays, charges and moves the same thing only once', () => {
    const { economy } = s.arena.f; expect(economy.pay(a.id, 50, 'match', 'm1')).toBe(true); expect(economy.pay(a.id, 50, 'match', 'm1')).toBe(false); expect(economy.charge(a.id, 20, 'shop', 'x1')).toBe(true); expect(economy.charge(a.id, 20, 'shop', 'x1')).toBe(false);
    expect(economy.transfer(a.id, b.id, 30, 'gift', 'g1')).toBe(true); expect(economy.transfer(a.id, b.id, 30, 'gift', 'g1')).toBe(false); expect(economy.balance(a.id)).toBe(WELCOME_COINS); expect(economy.balance(b.id)).toBe(WELCOME_COINS + 30);
  });
  it('never goes below zero and never leaves half a transfer behind', () => {
    const { economy } = s.arena.f, before = [economy.balance(a.id), economy.balance(b.id)]; expect(() => economy.transfer(b.id, a.id, 500, 'gift', 'g2')).toThrow('not_enough_coins'); expect([economy.balance(a.id), economy.balance(b.id)]).toEqual(before);
  });
  it('keeps to the limit of the trainer', () => {
    const { economy } = s.arena.f; s.arena.changeSettings(b.id, { daily_spend: 40 }); economy.charge(b.id, 30, 'shop', 'x2'); expect(economy.allowance(b.id)).toBe(10); expect(() => economy.charge(b.id, 11, 'shop', 'x3')).toThrow('spending_limit'); expect(() => economy.transfer(b.id, a.id, 11, 'gift', 'g3')).toThrow('spending_limit'); expect(economy.charge(b.id, 10, 'shop', 'x3')).toBe(true);
  });
  it('has a line for every coin', () => { for (const x of [a.id, b.id]) { const l = lines(x); expect(l.reduce((n, r) => n + r.amount, 0)).toBe(s.arena.f.economy.balance(x)); expect(l.at(-1)!.balance).toBe(s.arena.f.economy.balance(x)); } });
  it('empties an account that is closed', () => { const { economy } = s.arena.f; economy.transfer(a.id, 'evt_test', 25, 'prize', 'e1'); expect(economy.balance('evt_test')).toBe(25); expect(economy.close('evt_test', a.id)).toBe(25); expect(economy.balance('evt_test')).toBe(0); expect(economy.close('evt_test', a.id)).toBe(0); });
  it('gives a piece once', () => { const { economy } = s.arena.f, id = economy.give(a.id, 'straw_hat', 'prize', 'p1'); expect(id).toMatch(/^itm_/); expect(economy.give(a.id, 'straw_hat', 'prize', 'p1')).toBeNull(); expect(economy.owns(a.id, 'straw_hat')).toBe(true); expect(economy.owns(b.id, 'straw_hat')).toBe(false); });
});
