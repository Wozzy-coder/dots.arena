import type { Part } from '../../games/debate';
import { MOTIONS, SCENES } from '../../games/debate-content';
import { translate } from '../../i18n';
import type { Rng } from '../../rng';
import { DEBATE_CRITERIA, type DebateCriterion, type Locale, type Verdict } from '../../types';
import type { Traits } from '../residents';
import { LINES, TAKES } from './debate-lines';
import type { Policy } from './policy';

type Voice = 'warm' | 'bold' | 'playful' | 'calm' | 'curious';
const VOICE: Record<keyof Traits, Voice> = { curious: 'curious', calm: 'calm', sociable: 'warm', competitive: 'bold', creative: 'playful' };
/** Whole sentences one after the other. Japanese only needs a gap after a question or exclamation mark. */
const talk = (locale: Locale, ...parts: string[]) => parts.reduce((a, b) => a + (locale === 'en' ? ' ' : /[？！]$/.test(a) ? '　' : '') + b);

/**
 * A speech in two or three sentences: a few words that sound like the speaker, then a line about the question. The strongest trait sets the
 * voice, the second one comes through now and then. Whoever is warm or playful argues from feeling, the others from practice.
 */
export const policy: Policy = (o, { traits }, rng) => {
  const l = o.locale, v = o.view as { topic: string; you: string; you_stand_for: string; part: Part; surprise_scene?: string; untrusted_speeches_of_the_other_side: { text: string | null }[] };
  const motion = MOTIONS.find((m) => m.text[l] === v.topic)!, lines = LINES[motion.id]![motion.sides[0].stance[l] === v.you_stand_for ? 0 : 1], line = (k: keyof typeof lines) => lines[k][l === 'en' ? 0 : 1];
  const [first, second] = (Object.keys(VOICE) as (keyof Traits)[]).sort((a, b) => traits[b] - traits[a]), voice = VOICE[rng.chance(0.7) ? first! : second!], seat = v.you === 'P1' ? 0 : 1;
  // Four variants of everything, two for each seat: two speakers of the same sort never use the same words in one step.
  const say = (kind: string) => translate(l, `debate.${kind}.${rng.int(2) * 2 + seat}`);
  const feeling = traits.sociable + traits.creative > traits.curious + traits.calm + traits.competitive / 2, argue = (own: boolean) => line(feeling === own ? 'heart' : 'head'), start = say(`say.${voice}.${v.part}`);
  if (v.part === 'opening') return { type: 'submit_speech', speech: talk(l, start, argue(rng.chance(0.8))) };
  // Nothing was said that could be answered: one more reason of its own.
  if (v.part === 'rebuttal') return { type: 'submit_speech', speech: talk(l, start, v.untrusted_speeches_of_the_other_side[0]?.text ? line('reply') : argue(false)) };
  const scene = SCENES.find((s) => s.text[l] === v.surprise_scene), take = scene && rng.chance(0.2 + 0.6 * traits.creative) ? TAKES[scene.id]![seat]![l === 'en' ? 0 : 1] : null;
  return { type: 'submit_speech', speech: take ? talk(l, take, say(`take.${voice}`), line('close')) : talk(l, start, line('close')) };
};

interface Side { entry_id: Verdict['entry_id']; stands_for: string; untrusted_speeches: { part: Part; text: string | null }[] }
const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0;
const LINKS = /\b(because|so|if|when|while|until|once|then|without|means)\b|から|ので|なら|れば|たら|ても|でも|つまり/gi;
const PICTURES = /\d+|["「]|\b(one|two|three|four|five|six|eight|ten|twenty|thirty|forty|hundred|thousand)\b/gi;
const COMMON = new Set('that with have this your what they from will then when more than only into just them been does must should better there their other because'.split(' '));
/** The words that carry a text: longer Latin words, and Japanese ones in kanji or katakana. */
const topics = (text: string) => new Set([...text.toLowerCase().matchAll(/[a-z]{4,}|[ァ-ヶー]{2,}|[一-龠]+/g)].map(([w]) => (w < 'ァ' ? w.slice(0, 5) : w.slice(0, 2))).filter((w) => !COMMON.has(w)));
/** 0..1 for each criterion, read off the text alone. */
function measure({ untrusted_speeches: own }: Side, other: Side): Record<DebateCriterion, number> {
  const all = own.map((s) => s.text ?? '').join(' '), sentences = all.split(/[.!?。！？]/).filter((x) => x.trim()), heard = topics([other.stands_for, ...other.untrusted_speeches.map((s) => s.text ?? '')].join(' ')), answers = topics(own.slice(1).map((s) => s.text ?? '').join(' '));
  const wide = sentences.reduce((n, x) => n + x.trim().length * (/[ぁ-龠]/.test(x) ? 2.2 : 1), 0) / Math.max(1, sentences.length), share = (n: number, full: number) => Math.min(1, n / full);
  return { logic: share(count(all, LINKS), 3), support: share(count(all, PICTURES), 4), response: share([...answers].filter((w) => heard.has(w)).length, 3), clarity: 1 - share(Math.max(0, wide - 26), 60) };
}
/** What each simulated judge looks at most closely, and how much it holds back. */
const TASTE: Record<string, { eye: DebateCriterion; strict: number }> = { a: { eye: 'logic', strict: 0.35 }, b: { eye: 'support', strict: -0.2 }, c: { eye: 'response', strict: 0.05 } };

/**
 * Seeded, simulated scoring of a debate by countable features of the text and by the judge's taste. It understands nothing, it only makes
 * the demo complete, and it is always presented as a simulated vote. The reason fits the mark that stands out most.
 */
export function simulatedVerdict(judge: { id: string }, view: Record<string, unknown>, rng: Rng, reason: (key: string) => string): Verdict[] {
  const sides = view.sides as Side[], { eye, strict } = TASTE[judge.id.slice(-1)] ?? { eye: 'clarity', strict: 0 }, used = new Set<string>();
  return sides.map((side, i): Verdict => {
    const has = measure(side, sides[1 - i]!), silent = side.untrusted_speeches.filter((s) => s.text === null), form = rng.range(-0.6, 0.6);
    const lost = (k: DebateCriterion) => silent.reduce((n, s) => n + (k === 'response' && s.part !== 'opening' ? 1.6 : 0.8), 0);
    const marks = Object.fromEntries(DEBATE_CRITERIA.map((k) => [k, Math.max(1, Math.min(5, Math.round(3.05 + has[k] * (k === eye ? 0.9 : 0.55) - strict + form - lost(k) + rng.range(-1.3, 1.3))))])) as Record<DebateCriterion, number>;
    // The eye of the judge decides between marks that stand out equally.
    const far = (k: DebateCriterion) => Math.abs(marks[k] - 3.2) + (k === eye ? 0.5 : 0), top = [...DEBATE_CRITERIA].sort((a, b) => far(b) - far(a))[0]!, good = marks[top] > 3, keys = Array.from({ length: good ? 3 : 2 }, (_, n) => `debate.judge.${top}.${good ? 'good' : 'weak'}.${n}`).filter((k) => !used.has(k));
    const key = silent.length && !good ? 'debate.judge.silent' : rng.pick(keys); used.add(key);
    return { entry_id: side.entry_id, ...marks, reason: reason(key) };
  });
}
