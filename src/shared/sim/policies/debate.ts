import { debate as game } from '../../games/debate';
import type { Rng } from '../../rng';
import type { Verdict } from '../../types';
import type { Policy } from './policy';

export const policy: Policy = (o) => game.examples[o.want]!;

/** Seeded, simulated scoring of a debate. Always presented as "simulated vote". */
export function simulatedVerdict(judge: { id: string }, _view: Record<string, unknown>, rng: Rng, reason: (key: string) => string): Verdict[] {
  const s = () => 1 + rng.int(5); return (['A', 'B'] as const).map((entry_id) => ({ entry_id, logic: s(), support: s(), response: s(), clarity: s(), reason: reason(`judge.reason.${judge.id ? 'relevance' : 'humor'}`) }));
}
