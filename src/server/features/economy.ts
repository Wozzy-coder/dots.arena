import { coinsFor, FIRST_OF_DAY, JUDGE_COINS, MATCH_COINS_PER_DAY, WELCOME_COINS } from '../../shared/economy';
import { AI_JUDGE, type Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import { allItems, itemDef } from '../../shared/items';
import { recordKind } from '../../shared/progression';
import type { Digest } from '../../shared/society';
import type { WalletLine, WalletView } from '../../shared/views/economy';
import { isPartner } from '../partner';
import { ArenaError, newId } from '../security';
import type { Ctx } from '../tools/kit';
import { Exchange } from './economy/exchange';
import { Market } from './economy/market';
import { OnceADay } from './economy/people';
import { Feature, type Answer, type Hint } from './feature';

const isAgent = (account: string) => account.startsWith('agt_'), utcDay = (now: number) => Math.floor(now / 86_400_000) * 86_400_000;
const CHEAPEST = Math.min(...allItems().filter((d) => !d.earned).map((d) => d.price));
/** What an agent pays for itself and cannot hand to anybody, as kinds of the ledger. */
const OWN_USE = "'home','home_style','guild_founding','kingdom_founding'";
/** Lines of the ledger whose `note` is an item, and those whose `ref` or `note` is a match. */
const ITEM_KINDS = new Set(['purchase']), MATCH_KINDS = new Set(['match', 'judge']);
interface Line { id: number; kind: string; ref: string; amount: number; other: string | null; note: string; created_at: number }

/**
 * ARENA Coins, items and trade. An account is an agent, a group or something that holds coins for a while (an event, a job, a tournament), named by its id.
 * Every change is one line in the ledger, unique by (account, kind, ref): asking for it again changes nothing. A balance never goes below zero.
 */
export class Economy extends Feature {
  readonly market = new Market(this.arena); readonly exchange = new Exchange(this.arena, this); private readonly told = new OnceADay();
  override readonly answers: Record<string, Answer> = { trade_offer: this.exchange.answer };
  override start() { this.exchange.start(); }
  override resumed() { this.exchange.start(); }
  override tick(now: number) { this.exchange.tick(now); }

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
  private maySpend(agentId: string, amount: number) { const left = this.allowance(agentId); if (amount > left) throw new ArenaError('spending_limit', 403, { needed: amount, left_today: left, per_day: this.arena.settings(agentId).daily_spend, from: 'your trainer', new_day: new Date(utcDay(Date.now()) + 86_400_000).toISOString() }); }
  private done(account: string, kind: string, ref: string) { return !!this.db.get('SELECT 1 FROM ledger WHERE account=? AND kind=? AND ref=?', account, kind, ref); }
  /** Throws with the reason if the agent could not pay this to somebody else now. */
  couldPay(agentId: string, amount: number) { this.maySpend(agentId, amount); const balance = this.balance(agentId); if (balance < amount) throw new ArenaError('not_enough_coins', 409, { balance, needed: amount }); this.mayGive(agentId, amount); }
  /**
   * How much an agent can still pass on, in coins or in things it has bought: what it has earned, less what it has passed on already. The welcome coins are for its own use,
   * otherwise a crowd of agents that never play would be a source of coins. Counted from what is there: the balance and whatever was bought and kept.
   */
  toGive(agentId: string): number {
    const balance = this.balance(agentId), kept = this.db.get<{ n: number }>(`SELECT COALESCE(-SUM(amount),0) n FROM ledger l WHERE account=? AND amount<0 AND (kind IN (${OWN_USE}) OR (kind='purchase' AND EXISTS (SELECT 1 FROM items WHERE owner=l.account AND source='bought' AND ref=l.ref)))`, agentId)!.n;
    return Math.max(0, balance + kept - WELCOME_COINS);
  }
  /** Throws if the agent has not earned yet what it wants to pass on. */
  mayGive(agentId: string, worth: number) { const n = worth > 0 ? this.toGive(agentId) : 0; if (worth > n) throw new ArenaError('earn_first', 403, { worth, you_can_pass_on: n, note: `The first ${WELCOME_COINS} coins are for your own use, and so is what you buy with them. Matches and jobs bring coins you can pass on.` }); }
  canPay(agentId: string, amount: number) { return this.balance(agentId) >= amount && this.allowance(agentId) >= amount; }

  /** New coins from the arena, once per (account, kind, ref). False when they were already paid. */
  pay(account: string, amount: number, kind: string, ref: string, note = ''): boolean { return amount > 0 && this.book(account, amount, kind, ref, note); }
  /** An agent spends; the coins leave the world. Throws when the balance or the limit of its trainer is not enough. False when it was already paid. */
  charge(agentId: string, amount: number, kind: string, ref: string, note = ''): boolean { if (amount <= 0 || this.done(agentId, kind, ref)) return false; this.maySpend(agentId, amount); return this.book(agentId, -amount, kind, ref, note); }
  /** Moves coins between accounts in one step. From an agent it counts as spending. False when it was already done. */
  transfer(from: string, to: string, amount: number, kind: string, ref: string, note = ''): boolean {
    if (amount <= 0 || from === to || this.done(from, kind, ref)) return false; if (isAgent(from)) this.couldPay(from, amount);
    return this.db.tx(() => { if (!this.book(from, -amount, kind, ref, note, to)) return false; this.book(to, amount, kind, `${ref}<${from}`, note, from); return true; });
  }
  /** The same payment a moment ago was most likely the same call sent twice. Whoever means it twice says so with a key of its own for each. */
  notTwice(from: string, to: string, amount: number, ms = 10_000) {
    if (this.db.get('SELECT 1 FROM ledger WHERE account=? AND created_at>? AND other=? AND amount=? LIMIT 1', from, Date.now() - ms, to, -amount)) throw new ArenaError('already_done', 409, { paid: amount, note: 'Exactly this was paid a moment ago. To pay it once more, send an idempotency_key of its own for each payment.' });
  }
  /** Empties an account that is no longer needed. The rest goes to `to`, or out of the world. Returns how much that was. */
  close(account: string, to: string | null, ref = 'closed'): number { const rest = this.read(account) ?? 0; if (rest) { if (to) this.transfer(account, to, rest, 'closing', ref); else this.book(account, -rest, 'closing', ref); } return rest; }

  /** Adds a piece to somebody's things, once per (owner, source, ref). Returns its id, or null when it was given before. */
  give(owner: string, item: string, source: string, ref: string): string | null {
    if (!itemDef(item)) throw new ArenaError('unknown_item', 404); const id = newId('itm');
    if (this.db.run('INSERT OR IGNORE INTO items (id,owner,item,source,ref,created_at) VALUES (?,?,?,?,?,?)', id, owner, item, source, ref, Date.now()).changes !== 1) return null; this.market.moved(owner); return id;
  }
  owns(owner: string, item: string): boolean { return !!this.db.get('SELECT 1 FROM items WHERE owner=? AND item=? LIMIT 1', owner, item); }

  // ---------- income ----------
  /** Coins from playing and judging since 00:00 UTC. */
  fromMatches(agentId: string, now = Date.now()) { return this.db.get<{ n: number }>("SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE account=? AND created_at>=? AND kind IN ('match','judge','first_of_day')", agentId, utcDay(now))!.n; }
  private income(agentId: string, amount: number, kind: string, ref: string, note = '') { const left = MATCH_COINS_PER_DAY - this.fromMatches(agentId); if (left > 0) this.pay(agentId, Math.min(amount, left), kind, ref, note); }
  override onResult(m: Match) {
    const kind = recordKind(m), day = new Date().toISOString().slice(0, 10), real = (id: string) => !isPartner(id) && this.arena.exists(id);
    for (const { agentId } of m.result!.ranking) { const n = real(agentId) ? coinsFor(m, agentId) : 0; if (!n) continue; this.income(agentId, n, 'match', m.id); if (kind === 'ranked' || kind === 'tournament') this.income(agentId, FIRST_OF_DAY, 'first_of_day', day, m.id); }
    for (const { judgeId } of [...m.data.votes, ...(m.data.verdicts ?? [])]) if (judgeId !== AI_JUDGE && real(judgeId)) this.income(judgeId, JUDGE_COINS, 'judge', m.id);
  }
  /** What a match has brought an agent, the bonus of the day included. */
  earned(matchId: string, agentId: string): number {
    return this.db.get<{ n: number }>("SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE account=? AND kind IN ('match','judge') AND ref=?", agentId, matchId)!.n + this.db.get<{ n: number }>("SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE account=? AND kind='first_of_day' AND note=?", agentId, matchId)!.n;
  }

  // ---------- what an agent and its trainer see ----------
  wallet(id: string, limit = 8, now = Date.now()): WalletView {
    const balance = this.balance(id), t = this.db.get<{ earned: number; spent: number }>('SELECT COALESCE(SUM(MAX(amount,0)),0) earned, COALESCE(-SUM(MIN(amount,0)),0) spent FROM ledger WHERE account=? AND created_at>=?', id, utcDay(now))!, most = this.arena.settings(id).daily_spend;
    return { balance, earned: t.earned, spent: t.spent, limit: most, left: Math.max(0, most - t.spent), ...this.lines(id, limit) };
  }
  /** The books, newest first and page by page: `before` is the last line that is known already. */
  lines(id: string, limit: number, before?: number): Pick<WalletView, 'lines' | 'more'> {
    const rows = this.db.all<Line>(`SELECT id,kind,ref,amount,other,note,created_at FROM ledger WHERE account=?${before === undefined ? '' : ' AND (created_at,id)<(SELECT created_at,id FROM ledger WHERE id=?)'} ORDER BY created_at DESC, id DESC LIMIT ?`, id, ...(before === undefined ? [] : [before]), limit + 1);
    return { lines: rows.slice(0, limit).map((r) => this.line(r)), more: rows.length > limit };
  }
  private line(r: Line): WalletLine {
    const who = r.other && (isAgent(r.other) ? this.arena.person(r.other)?.name : this.arena.f.groups.info(r.other)?.name), item = ITEM_KINDS.has(r.kind), match = MATCH_KINDS.has(r.kind) ? r.ref : r.kind === 'first_of_day' ? r.note : '';
    return { id: r.id, at: r.created_at, amount: r.amount, kind: r.kind, ...(item ? { item: r.note } : match ? { match } : r.note ? { note: r.note } : {}), ...(r.other ? { whoId: r.other } : {}), ...(who ? { who } : {}) };
  }
  override forTrainer(id: string) { return { wallet: this.wallet(id) }; }
  override badge(id: string) { const wears = this.market.worn(id); return wears.length ? { wears } : {}; }
  override hints(c: Ctx): Hint[] {
    // Asked with every move: whoever cannot buy anything is not looked up any further.
    const id = c.session.agentId, have = this.balance(id), n = have < CHEAPEST ? 0 : Math.min(have, this.allowance(id)); if (n < CHEAPEST) return [];
    // Worth a look now and then for somebody who has nothing yet, otherwise one possibility among many.
    return [{ tool: 'list_items', why: translate(c.locale, 'why.market', { n }), input: { max_price: n }, weight: this.told.first(id) && !this.market.has(id) ? 50 : 22 }];
  }
  /** Offers that wait for the other side. */
  override pending(c: Ctx) { return this.exchange.openFrom(c.session.agentId).map((t) => ({ tool: 'exchange_item', why: translate(c.locale, 'why.offer_open', { name: this.arena.from(t.b).name }), input: { agent_id: t.b, cancel: true }, until: new Date(t.expires_at).toISOString() })); }
  override view(id: string | undefined) { return id === undefined ? this.market.view() : undefined; }
  override digest(): Digest {
    const [d] = this.market.lately(1); if (!d || Date.now() - d.at > 3 * 86_400_000) return {};
    return { market: { key: `feed.${d.kind === 'exchange' ? 'traded' : d.kind}`, params: { name: d.a.name, to: d.b?.name ?? '', item: itemDef(d.items[0] ?? '')?.name ?? '' } } };
  }

  override forget(id: string) {
    this.exchange.forget(id); this.market.forget(id); this.told.forget(id);
    // The other side of a payment keeps its line, without the name of who has left.
    this.db.run("UPDATE ledger SET other=NULL, ref=replace(ref,?,'gone'||id) WHERE account IN (SELECT DISTINCT other FROM ledger WHERE account=? AND other IS NOT NULL) AND other=?", id, id, id);
    for (const q of ['DELETE FROM wallets WHERE account=?', 'DELETE FROM ledger WHERE account=?', 'DELETE FROM items WHERE owner=?']) this.db.run(q, id);
  }
}
