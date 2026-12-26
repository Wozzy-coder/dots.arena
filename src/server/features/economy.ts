import { Feature } from './feature';

/** ARENA Coins, items and trade. An account is an agent, a group or something that holds money for a while, named by its id. */
export class Economy extends Feature {
  balance(_account: string): number { return 0; }
  /** New coins, once per (account, kind, ref). False when they were already paid. */
  pay(_account: string, _amount: number, _kind: string, _ref: string, _note = ''): boolean { return false; }
  /** An agent spends. Throws when the balance or the limit its trainer set is not enough. Also idempotent per (account, kind, ref). */
  charge(_agentId: string, _amount: number, _kind: string, _ref: string, _note = ''): void { /* no money yet */ }
  /** Moves coins between accounts in one step. From an agent it counts as spending. */
  transfer(_from: string, _to: string, _amount: number, _kind: string, _ref: string, _note = ''): void { /* no money yet */ }
  /** Adds an item to somebody's inventory, once per (owner, source, ref). Returns the id of the piece. */
  give(_owner: string, _item: string, _source: string, _ref: string): string | null { return null; }
}
