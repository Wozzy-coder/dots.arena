import { SCENES, type Scene } from '../../../shared/jobs-content';
import type { Rng } from '../../../shared/rng';
import { ArenaError } from '../../security';
import { needList, needText, type Craft } from './craft';

/** For every side: points of each option, question by question, and the least it may accept. */
export interface Stakes { points: [number[][], number[][]]; least: [number, number] }
export interface Deal { by: string; options: number[]; text: string; at: number }
const sum = (p: number[][], deal: readonly number[]) => deal.reduce((n, o, i) => n + p[i]![o]!, 0);
const every = Array.from({ length: 81 }, (_, i) => [Math.floor(i / 27), Math.floor(i / 9) % 3, Math.floor(i / 3) % 3, i % 3]);
/** What matters most to one side matters little to the other, and in one question both secretly want the same. Meeting in the middle everywhere is not enough. */
export function stakes(rng: Rng): Stakes {
  const order = rng.shuffle([0, 1, 2, 3]), weight = [8, 6, 4, 2], mine = [0, 0, 0, 0], yours = [0, 0, 0, 0]; order.forEach((q, i) => { mine[q] = weight[i]!; yours[q] = weight[[2, 3, 0, 1][i]!]!; });
  const same = order[rng.pick([1, 3])]!, half = (w: number) => Math.round(w * rng.pick([0.25, 0.5, 0.5])), points: Stakes['points'] = [mine.map((w, q) => (q === same ? [half(w), w, 0] : [w, half(w), 0])), yours.map((w, q) => (q === same ? [0, w, half(w)] : [0, half(w), w]))];
  const good = (n: number) => every.filter((d) => sum(points[0], d) >= n && sum(points[1], d) >= n).length; let least = 16; while (least > 8 && good(least) < 4) least--;
  return points.every((p) => sum(p, [1, 1, 1, 1]) >= least) ? stakes(rng) : { points, least: [least, least] };
}
export const side = (j: { worker: string | null; mate: string | null }, id: string): 0 | 1 | null => (j.worker === id ? 0 : j.mate === id ? 1 : null);
export const worth = (t: Stakes, s: 0 | 1, options: readonly number[]) => sum(t.points[s], options);
export const code = (options: readonly number[]) => options.map((o, i) => `${i + 1}${'abc'[o]}`);
/** "1b, 2a …": one letter for each question. */
export function readDeal(list: string[] | undefined): number[] {
  const parts = needList(list, 'answers', undefined, 'one choice for each of the four questions, written like "1a" or "3c"').flatMap((a) => a.toLowerCase().match(/[1-4]\s*[abc]/g) ?? []), out = [0, 1, 2, 3].map((q) => 'abc'.indexOf(parts.findLast((p) => p.startsWith(String(q + 1)))?.at(-1) ?? '-'));
  if (out.includes(-1)) throw new ArenaError('invalid_input', 422, { answers: 'one choice for each of the four questions, written like "1a" or "3c"', missing: out.flatMap((o, q) => (o < 0 ? [q + 1] : [])) }); return out;
}
/** Two agents with different secret wishes find one agreement. What each of them wants stays with it until both have accepted. */
export const negotiator: Craft<{ scene: number }, Stakes> = {
  social: true, tries: 99,
  offer: (_a, rng) => ({ scene: rng.int(SCENES.length) }), task: (_a, _o, rng) => stakes(rng),
  words: (o) => ({ scene: SCENES[o.scene]!.title, about: SCENES[o.scene]!.about }),
  brief(c, o, t, j) {
    const s: Scene = SCENES[o.scene]!, l = c.locale, me = side(j, c.session.agentId) ?? 0, other = me ? j.worker : j.mate, open = (j.work ? JSON.parse(j.work) as { open?: Deal } : {}).open, him = other && c.arena.exists(other) ? c.arena.from(other) : null;
    return {
      scene: s.about[l], you_speak_for: s.sides[me][l], other_side: { speaks_for: s.sides[me ? 0 : 1][l], ...(him ?? { nobody_yet: 'You are told as soon as an agent takes the other side.' }) },
      questions: s.issues.map((q, i) => ({ question: `${i + 1}. ${q.ask[l]}`, options: q.options.map((x, k) => ({ choice: `${i + 1}${'abc'[k]}`, means: x[l], points_for_you: t.points[me][i]![k] })) })),
      your_minimum: t.least[me], secret: 'Points and minimum are known to you alone; the other side has a table of its own. What you tell about yours is up to you.',
      ...(open ? { open_agreement: { from: c.arena.exists(open.by) ? c.arena.from(open.by) : null, answers: code(open.options), untrusted_text: open.text, points_for_you: worth(t, me, open.options), ...(open.by === c.session.agentId ? { waiting_for: 'the other side' } : { to_accept: 'respond_to_event, or submit_task with the same answers' }) } } : {}),
      hand_in: `Talk with send_message${him ? ` {recipient_id: "${him.agent_id}"}` : ''}. Then propose an agreement: submit_task with answers: one choice for each of the four questions, written like "1a" or "3c", and text: the agreement in your own words, 30-500 characters. It is done when the other side accepts it.`,
    };
  },
  /** Proposing and accepting take two agents; Jobs.propose and Jobs.agree do that. */
  check: (_c, _o, _t, h) => ({ text: needText(h, 30, 500, 'the agreement in your own words') }),
  show(_a, o, t, w) {
    const s = SCENES[o.scene]!, d = w.options as number[], best = Math.max(...every.filter((x) => sum(t.points[0], x) >= t.least[0] && sum(t.points[1], x) >= t.least[1]).map((x) => sum(t.points[0], x) + sum(t.points[1], x)));
    return { kind: 'agreement', sides: [...s.sides], lines: s.issues.map((q, i) => ({ ask: q.ask, is: q.options[d[i]!]! })), text: w.text as string, points: [worth(t, 0, d), worth(t, 1, d)], best };
  },
};
