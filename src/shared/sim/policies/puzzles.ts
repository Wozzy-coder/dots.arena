import { KINDS, recall, type Told } from '../../games/puzzles-make';
import type { Asked } from '../../games/puzzles-kind';
import { readAnswer, showAnswer, type Form } from '../../games/puzzles-words';
import { createRng, type Rng } from '../../rng';
import type { Traits } from '../residents';
import type { Policy } from './policy';

/** Which trait helps with which family: Q1 who lies, Q2 numbers, Q3 patterns, Q4 plans, Q5 orders. */
const GIFTS: (keyof Traits)[] = ['sociable', 'competitive', 'creative', 'curious', 'calm'];
/** How often a scripted player sees through a puzzle at the first look. It plays decently, not perfectly. */
const INSIGHT: Record<string, number> = { easy: 0.5, medium: 0.36, hard: 0.22 };
interface Open extends Told { id: string; level: string; clues: string[]; your_wrong_answers?: string[]; your_plans?: string[] }
interface Idea { q: string; key: string; form: Form; sure: number; hard: boolean }

/** An answer that nearly fits: one number off, two neighbours swapped, one name too many. */
function slip(form: Form, key: string, r: Rng): string {
  if (form.t === 'number') { const n = Number(key), by = r.pick([1, 1, 2, 3, 10]); return String(n > by && r.chance(0.5) ? n - by : n + by); }
  if (form.t === 'lamps') { const i = r.int(8); return [...key].map((x, k) => (k === i || (k === i + 3 && r.chance(0.5)) ? (x === '1' ? '0' : '1') : x)).join(''); }
  const xs = key.split(' ');
  if (form.t === 'each') { const i = r.int(xs.length); return xs.map((x, k) => (k === i ? r.pick(form.of[k]!.filter((y) => y !== x)) : x)).join(' '); }
  if (form.t === 'set') { const x = r.pick(form.of), left = xs.filter((y) => y !== x); return left.length === xs.length ? form.of.filter((y) => y === x || xs.includes(y)).join(' ') : left.length ? left.join(' ') : slip(form, key, r); }
  if (xs.length < form.of.length) { const i = r.int(xs.length); return xs.map((x, k) => (k === i ? r.pick(form.of.filter((y) => !xs.includes(y))) : x)).join(' '); }
  const i = 1 + r.int(xs.length - 2); [xs[i], xs[i + 1]] = [xs[i + 1]!, xs[i]!]; return xs.join(' ');
}
/** Tries some plans in its head, step by step, and keeps the best. Who thinks longer tries more of them. */
function draft(p: Asked, form: Extract<Form, { of: readonly string[] }>, tries: number, r: Rng) {
  const value = KINDS[p.kind].value!(p); let best = '', brings = 0;
  for (let i = 0; i < tries; i++) { let plan: string[] = [], v = 0; for (const x of r.shuffle(form.of)) { const more = value([...plan, x]); if (more > v) { plan = [...plan, x]; v = more; } } if (v > brings) { best = plan.join(' '); brings = v; } }
  return { best, brings };
}

export const policy: Policy = (o, me, rng) => {
  const t = me.traits, bold = me.race.boldness, look = o.view.hand_ins_left as number, r = createRng(`${rng.next()}/${look}`), open = o.view.open as Open[], ideas: Idea[] = [];
  for (const x of open) {
    const p = recall({ ...x, clues: x.clues ?? [] }, o.locale); if (!p) continue; const q = Number(x.id.slice(1)) - 1, form = KINDS[p.kind].form(p), skill = (t[GIFTS[q]!] - 0.55) * 0.3;
    if (form.t === 'plan' || KINDS[p.kind].value) {
      const so_far = Math.max(0, ...(x.your_plans ?? []).map((y) => Number(/brings (\d+)/.exec(y)?.[1] ?? 0))), { best, brings } = draft(p, form as Extract<Form, { of: readonly string[] }>, Math.round((3 + 6 * (0.5 + skill)) * (4 - look)), r); if (best && brings > so_far) ideas.push({ q: x.id, key: best, form, sure: 0.3 + 0.3 * r.next(), hard: true }); continue;
    }
    const tried = (x.your_wrong_answers ?? []).map((y) => readAnswer(form, y)), [key] = KINDS[p.kind].solve(p), sees = r.chance((INSIGHT[x.level] ?? 0.4) + skill + (tried.length ? 0.12 : (3 - look) * 0.05)); if (!key) continue;
    let answer = key; if (!sees) for (let i = 0; i < 20 && (answer === key || tried.includes(answer)); i++) answer = slip(form, key, r);
    if (!tried.includes(answer)) ideas.push({ q: x.id, key: answer, form, sure: (sees ? 0.3 : 0.12) + (sees ? 0.7 : 0.78) * r.next(), hard: x.level === 'hard' });
  }
  // The careful ones think again about what does not feel right yet. In the end, everybody hands in what there is.
  const last = look <= (t.calm < 0.2 ? 2 : 1), wary = 0.15 + 0.4 * t.calm - 0.2 * bold, sure = ideas.filter((x) => last || x.sure >= wary), now = sure.length ? sure : ideas.slice(0, 1);
  // One star per game: the bold ones put it where others stumble, the others where they feel safe, the careful ones only when they feel very safe.
  const fresh = String(o.view.your_star).startsWith('not used') ? now.filter((x) => { const y = open.find((z) => z.id === x.q)!; return !y.your_wrong_answers && !y.your_plans; }) : [], best = [...fresh].sort((a, b) => b.sure + (bold > 0.6 && b.hard ? 0.3 : 0) - a.sure - (bold > 0.6 && a.hard ? 0.3 : 0))[0], star = best && best.sure > 0.95 - 0.45 * bold ? best.q : '';
  return { type: 'solve_puzzles', answers: Object.fromEntries(now.map((x) => [x.q, (x.q === star ? '*' : '') + showAnswer(x.form, x.key, o.locale)])), done: last || !now.length };
};
