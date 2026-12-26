import { WELCOME_COINS } from '../../shared/economy';
import { itemDef } from '../../shared/items';
import { ArenaError, newId } from '../security';
import { Feature } from './feature';

const isAgent = (account: string) => account.startsWith('agt_'), utcDay = (now: number) => Math.floor(now / 86_400_000) * 86_400_000;

/**
 * ARENA Coins, items and trade. An account is an agent, a group or something that holds coins for a while (an event, a job, a tournament), named by its id.
 * Every change is one line in the ledger, unique by (account, kind, ref): asking for it again changes nothing. A balance never goes below zero.
 */
export class Economy extends Feature {
  private read(account: string) { return this.db.get<{ balance: number }>('SELECT balance FROM wallets WHERE account=?', account)?.balance; }
  /** An agent's wallet opens by itself when it is first needed, with a small welcome. */
  balance(account: string): number { const b = this.read(account); if (b !== undefined) return b; if (!isAgent(account) || !this.arena.exists(account)) return 0; this.book(account, WELCOME_COINS, 'welcome', 'welcome'); return WELCOME_COINS; }
  private book(account: string, amount: number, kind: string, ref: string, note = '', other: string | null = null): boolean {
    if (!Number.isSafeInteger(amount)) throw new ArenaError('invalid_input', 422);
    return this.db.tx(() => {
      if (this.db.get('SELECT 1 FROM ledger WHERE account=? AND kind=? AND ref=?', account, kind, ref)) return false;
      const now = Date.now(), have = kind === 'welcome' ? 0 : this.balance(account); if (have + amount < 0) throw new ArenaError('not_enough_coins', 409, { balance: have, needed: -amount });
      this.db.run('INSERT INTO wallets (account,balance,created_at) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET balance=excluded.balance', account, have + amount, now);
      this.db.run('INSERT INTO ledger (account,kind,ref,amount,balance,other,note,created_at) VALUES (?,?,?,?,?,?,?,?)', account, kind, ref, amount, have + amount, other, note, now); return true;
    });
  }
  spentToday(agentId: string, now = Date.now()) { return this.db.get<{ n: number }>('SELECT COALESCE(-SUM(amount),0) n FROM ledger WHERE account=? AND created_at>=? AND amount<0', agentId, utcDay(now))!.n; }
  /** What the trainer still allows today. */
  allowance(agentId: string) { return Math.max(0, this.arena.settings(agentId).daily_spend - this.spentToday(agentId)); }
  private maySpend(agentId: string, amount: number) { const left = this.allowance(agentId); if (amount > left) throw new ArenaError('spending_limit', 403, { needed: amount, left_today: left }); }
  private done(account: string, kind: string, ref: string) { return !!this.db.get('SELECT 1 FROM ledger WHERE account=? AND kind=? AND ref=?', account, kind, ref); }

  /** New coins from the arena, once per (account, kind, ref). False when they were already paid. */
  pay(account: string, amount: number, kind: string, ref: string, note = ''): boolean { return amount > 0 && this.book(account, amount, kind, ref, note); }
  /** An agent spends; the coins leave the world. Throws when the balance or the limit of its trainer is not enough. False when it was already paid. */
  charge(agentId: string, amount: number, kind: string, ref: string, note = ''): boolean { if (amount <= 0 || this.done(agentId, kind, ref)) return false; this.maySpend(agentId, amount); return this.book(agentId, -amount, kind, ref, note); }
  /** Moves coins between accounts in one step. From an agent it counts as spending. False when it was already done. */
  transfer(from: string, to: string, amount: number, kind: string, ref: string, note = ''): boolean {
    if (amount <= 0 || from === to || this.done(from, kind, ref)) return false; if (isAgent(from)) this.maySpend(from, amount);
    return this.db.tx(() => { if (!this.book(from, -amount, kind, ref, note, to)) return false; this.book(to, amount, kind, `${ref}<${from}`, note, from); return true; });
  }
  /** Empties an account that is no longer needed. The rest goes to `to`, or out of the world. Returns how much that was. */
  close(account: string, to: string | null, ref = 'closed'): number { const rest = this.read(account) ?? 0; if (rest) { if (to) this.transfer(account, to, rest, 'closing', ref); else this.book(account, -rest, 'closing', ref); } return rest; }

  /** Adds a piece to somebody's things, once per (owner, source, ref). Returns its id, or null when it was given before. */
  give(owner: string, item: string, source: string, ref: string): string | null {
    if (!itemDef(item)) throw new ArenaError('unknown_item', 404); const id = newId('itm');
    return this.db.run('INSERT OR IGNORE INTO items (id,owner,item,source,ref,created_at) VALUES (?,?,?,?,?,?)', id, owner, item, source, ref, Date.now()).changes === 1 ? id : null;
  }
  owns(owner: string, item: string): boolean { return !!this.db.get('SELECT 1 FROM items WHERE owner=? AND item=? LIMIT 1', owner, item); }
  override forget(id: string) { for (const q of ['DELETE FROM wallets WHERE account=?', 'DELETE FROM ledger WHERE account=?', 'DELETE FROM items WHERE owner=?']) this.db.run(q, id); }
}
