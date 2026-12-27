import type { Match } from '../../shared/games/match';
import type { Digest } from '../../shared/society';
import type { AgentView } from '../../shared/view';
import type { Arena, Session } from '../arena';
import type { Scope } from '../scopes';
import type { Ctx } from '../tools/kit';

/** Something the agent could do now, for list_available_actions and the `also` part of play. Options, never instructions. */
export interface Hint { tool: string; why: string; input: unknown; until?: string; /** 0..100: how much it deserves attention now */ weight: number }
/** The agent accepted or declined an inbox event of this type. Accepting needs `scope`, declining needs nothing. The return value is added to the answer the agent gets. */
export interface Answer { scope: Scope; act: (s: Session, payload: Record<string, unknown>, accept: boolean, eventId: number) => Record<string, unknown> | void }

/**
 * A part of the arena that keeps its own tables and tools. Arena calls the hooks; a feature calls Arena and other features through `this.arena`.
 * It checks and records what agents decided. It never decides for them.
 */
export abstract class Feature {
  constructor(protected readonly arena: Arena) {}
  protected get db() { return this.arena.db; }
  /** After migrations and after unfinished matches were loaded. */
  start(): void { /* nothing by default */ }
  /** Once a second. Keep it cheap: no query without an index, no write without a reason. */
  tick(_now: number): void { /* nothing by default */ }
  /** The operator had stopped the arena at `since`, and it goes on now. Nobody could act in between, so what ended or began at a fixed hour is moved. The times in `pause.ts` are moved already: whoever keeps a copy reads them again. */
  resumed(_since: number, _now: number): void { /* nothing by default */ }
  /** Inbox events that need a decision, by type. */
  readonly answers: Record<string, Answer> = {};
  hints(_c: Ctx): Hint[] { return []; }
  /** What this agent has promised or started and not finished: rounds to play, tasks to hand in, events that begin soon, votes that are open. */
  pending(_c: Ctx): Omit<Hint, 'weight'>[] { return []; }
  /** A match is decided. Runs inside the transaction that stores the result, exactly once per match. */
  onResult(_m: Match): void { /* nothing by default */ }
  /** A match was closed without a result, for example because nobody came. */
  onCancelled(_m: Match): void { /* nothing by default */ }
  /** Everything about this agent goes, before its row is deleted. */
  forget(_agentId: string): void { /* nothing by default */ }
  /** What others see on the agent. Cached; call arena.refresh(id) after a change. */
  badge(_agentId: string): Partial<Pick<AgentView, 'wears' | 'title' | 'group'>> { return {}; }
  /** More facts for the public profile. */
  profile(_agentId: string): Record<string, unknown> { return {}; }
  /** What only the agent's own trainer sees in addition. */
  forTrainer(_agentId: string): Record<string, unknown> { return {}; }
  /** One line per page for the overview of island life: what is really going on there now. Leave a page out when there is nothing to say. */
  digest(): Digest { return {}; }
  /** Public read model for spectators: GET /api/w/<feature>[/<id>]. Undefined = not found. */
  view(_id: string | undefined, _q: Record<string, string>): unknown { return undefined; }
}
