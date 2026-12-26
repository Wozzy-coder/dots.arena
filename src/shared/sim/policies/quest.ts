import { ROUNDS } from '../../games/quest';
import { KIND_OF } from '../../games/quest-content';
import { translate } from '../../i18n';
import type { Rng } from '../../rng';
import { graphemes, QUEST_ROLES, type QuestRole } from '../../types';
import type { MsgParam } from '../../view';
import type { Persona, Traits } from '../residents';
import type { Policy } from './policy';
import { later, ownWay, share, understand, type Mind } from './quest-mind';

/** The way somebody talks, by its strongest trait. */
const VOICE: Record<keyof Traits, string> = { sociable: 'warm', competitive: 'bold', creative: 'dreamy', curious: 'curious', calm: 'calm' };
const voiceOf = (t: Traits) => VOICE[(Object.keys(VOICE) as (keyof Traits)[]).reduce((a, b) => (t[b] > t[a] ? b : a))];

/** Those who think of the group take what the plan needs, by seat; the others what they like best. */
function role(m: Mind, me: Persona, rng: Rng): QuestRole {
  const { sociable, curious, calm, competitive } = me.traits, size = (r: QuestRole) => m.jobs.reduce((n, j) => n + (j.wish || j.kind !== KIND_OF[r] ? 0 : j.left), 0), seat = m.crew.findIndex((c) => c.seat === m.me);
  if (rng.chance(0.15 + 0.35 * calm + 0.35 * sociable)) return [...QUEST_ROLES].sort((a, b) => size(b) - size(a))[seat]!;
  const likes: Record<QuestRole, number> = { scout: 0.2 + 0.5 * me.race.boldness + 0.3 * curious, builder: 0.2 + 0.5 * calm + 0.3 * competitive, scholar: 0.1 + 0.9 * curious, envoy: 0.1 + 0.9 * sociable }; return rng.weighted(QUEST_ROLES, (r) => likes[r] ** 2 * (size(r) + 3));
}

export const policy: Policy = (o, me, rng) => {
  const { sociable, competitive, creative, calm } = me.traits, m = understand(o.view), voice = voiceOf(me.traits), say = (key: string, n: number, p?: Record<string, MsgParam>) => translate(o.locale, `quest.say.${key}.${rng.int(n)}`, p);
  /** As much as fits into one message; what comes first in `keep` is left out last. */
  const speak = (...keep: [place: number, text: string][]) => { for (let l = keep.filter(([, x]) => x); l.length; l = l.slice(0, -1)) { const s = [...l].sort((a, b) => a[0] - b[0]).map(([, x]) => x).join(o.locale === 'en' ? ' ' : ''); if (graphemes(s) <= 160) return s; } return ''; };
  const go = (then: Mind, chance: number) => {
    const mine = Object.entries(share(then)[m.me] ?? {}).sort((a, b) => b[1] - a[1]).map(([id]) => then.jobs.find((j) => j.id === id)!), main = mine.filter((j) => !j.wish), [a, b] = main; if (!rng.chance(chance)) return '';
    if (!a) return mine[0] ? say('wish', 2, { a: mine[0].id }) : ''; if (a.two && !then.alone.includes(a.id) && rng.chance(0.4)) return say('duo', 2, { a: a.id }); return b ? say('go2', 2, { a: a.id, b: b.id }) : say('go1', 3, { a: a.id });
  };
  const clue = (chance: number) => {
    const c = (o.view.your_clues as Record<string, unknown>[]).find((x) => !x.came_true_in_round && (x.task ? !m.told.includes(x.task as string) : (x.round as number) > m.round + 1 && m.round === 0)); if (!c || !rng.chance(chance)) return ''; const a = c.task as string;
    return c.needs_less ? say('less', 2, { a, n: c.needs_less as number }) : c.one_agent_is_enough ? say('solo', 2, { a }) : c.extra_if_all_work_on_it ? say('together', 2, { a, n: c.extra_if_all_work_on_it as number }) : c.then_T5_needs_less ? ((c.round as number) > m.round ? say('early', 2, { a, b: 'T5', round: c.round as number, n: c.then_T5_needs_less as number }) : '') : say('omen', 2, { round: c.round as number, event: c.effect as string });
  };
  if (o.want === 'choose_role') { const r = role(m, me, rng), told = clue(0.4 + 0.55 * sociable); return { type: 'choose_role', role: r, message: speak([1, say(`role.${r}`, 2)], [3, told], [2, go({ ...m, round: 1 }, 0.3 + 0.5 * calm)], [0, say(`hello.${voice}`, 3)]) }; }

  const end = m.round >= ROUNDS, made = m.jobs.every((j) => j.wish || !j.left), all = share(m, end && !made && rng.chance(0.25 + 0.6 * calm)), loyal = 0.7 + 0.25 * sociable + 0.25 * calm - 0.3 * competitive, put = rng.chance(loyal) ? { ...all[m.me] } : ownWay(m, rng);
  // A dreamer puts a point or two on a wish before it is time for it.
  const wish = end ? undefined : m.jobs.find((j) => j.wish && j.left && !j.after.length), most = Object.entries(put).sort((a, b) => b[1] - a[1])[0]; if (wish && most && most[1] > 2 && !put[wish.id] && rng.chance(creative * 0.3)) { const n = 1 + rng.int(2); put[most[0]] = most[1] - n; put[wish.id] = Math.min(n, wish.left); }
  const next = later(m, all), last = o.view.last_round as { tasks: { finished?: boolean; id: string; work_lost: number }[] } | undefined, done = last?.tasks.find((t) => t.finished), lost = last?.tasks.reduce((n, t) => n + t.work_lost, 0) ?? 0;
  const word = made ? translate(o.locale, `quest.say.made.${voice}.0`) : end ? (rng.chance(0.5) ? translate(o.locale, `quest.say.late.${voice}.0`) : translate(o.locale, `quest.say.last.${voice}.0`)) : lost > m.crew.length && rng.chance(0.6) ? say(`lost.${voice}`, 2) : done ? say(`done.${voice}`, 3, { a: done.id }) : m.round > 1 ? say(`on.${voice}`, 3) : '';
  return { type: 'quest_work', work: Object.entries(put).flatMap(([task, effort]) => (effort > 0 ? [{ task, effort }] : [])), message: speak([1, end ? '' : go(next, 0.35 + 0.6 * sociable)], [2, end ? '' : clue(0.3 + 0.6 * sociable)], [0, word]) };
};
