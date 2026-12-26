import { LINES, type Situation, type Temper } from '../../i18n/parts/werewolf-lines';
import type { Rng } from '../../rng';
import { graphemes, type GameAction, type Locale } from '../../types';
import type { Persona } from '../residents';
import type { Policy } from './policy';
import { KEEPER, odds, read, STAR, VILLAGER, WOLF, type Mind } from './werewolf-mind';

/** The way somebody talks and dares, from its character. */
export function temperOf({ traits: t, race }: Pick<Persona, 'traits' | 'race'>): Temper {
  const score: [Temper, number][] = [['bold', race.boldness * 0.9 + t.competitive * 0.5], ['calm', t.calm * 1.2], ['merry', t.creative * 0.8 + t.curious * 0.5 + (1 - t.calm) * 0.35], ['warm', t.sociable * 1.1 + (1 - t.competitive) * 0.3]];
  return score.sort((a, b) => b[1] - a[1])[0]![0];
}
type Say = [Situation, name?: number, other?: number];
interface Plan { say: Say[]; suspect: number | null }
/** One turn of one scripted player: what it knows, who it is, and its dice. */
interface Turn { m: Mind; me: Persona; rng: Rng; bold: number; calm: number; others: number[] }

const POLITE: Partial<Record<Temper, Temper>> = { warm: 'calm', calm: 'warm' };
/** A sentence for a situation in the player's own voice. What was heard at this fire before comes up less often, and neighbours of one temper lean to different ones. */
function sentence([key, name, other]: Say, { m, me, rng }: Turn, l: Locale) {
  const heard = m.heard.map((h) => h.text).join('\n'), temper = temperOf(me), all = LINES[key].flatMap(([mood, en, ja]) => (mood === temper || mood === POLITE[temper] ? [{ mood, text: l === 'ja' ? ja : en }] : [])), own = all.filter((x) => x.mood === temper), n = (i: number | undefined) => (i === undefined ? '' : m.names[i]!);
  const times = (x: string) => heard.split(x.split(/\{\w+\}/).sort((a, b) => b.length - a.length)[0]!).length - 1;
  return rng.weighted(all, (x) => (x === own[m.me % own.length] ? 12 : x.mood === temper ? 5 : 1) * 0.15 ** times(x.text)).text.replace(/\{name\}/g, () => n(name)).replace(/\{other\}/g, () => n(other));
}
const today = (m: Mind) => m.heard.filter((h) => h.day === m.day), lastNight = (m: Mind) => m.nights.find((n) => n.day === m.day);
/** How many others point at this player today, by a suspicion or by saying that it was out. */
const pointed = (m: Mind, k: number) => new Set(today(m).filter((h) => h.by !== m.me && h.by !== k && (h.suspect === k || h.out.includes(k))).map((h) => h.by)).size;
const wolvesLeft = (m: Mind) => m.counts[WOLF]! - m.known.filter((r) => r === WOLF).length;
/** One more mistake may decide the game: time to tell what one knows, and no time to abstain. */
const critical = (m: Mind) => m.day === m.lastDay || m.here.length <= 2 * wolvesLeft(m) + 2;
const claims = (m: Mind, role: number) => m.here.filter((k) => m.heard.some((h) => h.by === k && h.claim === role));

// ---------- night ----------
function night({ m, rng, bold, calm, others }: Turn): number {
  if (m.role === WOLF) {
    const mates = m.pack.filter((k) => m.here.includes(k)), prey = others.filter((k) => !m.pack.includes(k)), p = odds(m), pub = odds(m, false);
    if (m.day === 1) return rng.chance(0.45 - 0.3 * bold) ? m.me : rng.pick(prey);
    // With a companion one of them can stay in and have an alibi. A lone wolf that stays in wins nothing.
    if (rng.chance(mates.length ? 0.22 + 0.15 * calm : 0.08)) return m.me;
    return rng.weighted(prey, (k) => (0.15 + 2.6 * p[k]![STAR]! + 1.3 * p[k]![KEEPER]! + (m.heard.some((h) => h.by === k && h.suspect !== null && (h.suspect === m.me || m.pack.includes(h.suspect))) ? 0.7 : 0)) * (1.15 - pub[k]![WOLF]!));
  }
  const p = odds(m), known = (k: number) => m.nights.some((n) => n.pick === k), open = (k: number) => p[k]![WOLF]! * (1 - p[k]![WOLF]!);
  if (m.role === STAR) return m.day === 1 && rng.chance(0.05 + 0.15 * calm * (1 - bold)) ? m.me : rng.weighted(others, (k) => (known(k) ? 0.005 : 0.03 + open(k)));
  if (m.role === KEEPER) {
    if (m.day === 1) return rng.chance(0.2 + 0.4 * calm * (1 - bold)) ? m.me : rng.pick(others);
    const told = m.heard.some((h) => h.by === m.me && h.claim === KEEPER), star = claims(m, STAR);
    return rng.weighted([...others, m.me], (k) => (k === m.me ? (told ? 1.6 : 0.5) : (0.2 + (star.includes(k) ? 5 * p[k]![STAR]! : p[k]![STAR]!)) * (1 - p[k]![WOLF]!)));
  }
  return rng.weighted(others, (k) => (0.05 + open(k)) * (known(k) ? 0.5 : 1));
}

// ---------- day ----------
/** What anybody says about others: who lies, who claims the same as somebody else, who looks bad. `wolf` = how suspicious each player is to the speaker. */
function stance(t: Turn, plan: Plan, wolf: (k: number) => number, among: number[]) {
  const { m, rng, me } = t, fact = lastNight(m), now = today(m), add = (say: Say, suspect: number | null = null) => { plan.say.push(say); plan.suspect ??= suspect; };
  const liar = fact && fact.pick !== m.me && m.role !== WOLF ? now.find((h) => h.by !== m.me && among.includes(h.by) && (fact.out ? h.home : h.out).includes(fact.pick))?.by : undefined; if (liar !== undefined) return add(['lie_saw', liar], liar);
  for (const role of [STAR, KEEPER]) { const two = claims(m, role).filter((k) => k !== m.me).sort((a, b) => wolf(b) - wolf(a)); if (two.length > 1 && among.includes(two[0]!) && rng.chance(0.7)) return add(['clash', two[0]!, two[1]!], two[0]!); }
  if (!among.length) return add(['unsure']);
  const mean = among.reduce((n, k) => n + wolf(k), 0) / among.length, top = rng.weighted(among, (k) => (0.02 + wolf(k)) ** (1.5 + 2.5 * t.calm) * (1 + 0.3 * pointed(m, k)));
  if (wolf(top) > mean * 1.2) { const first = now.filter((h) => h.by !== m.me && h.by !== top && h.suspect === top); return add(first.length && rng.chance(0.5) ? ['agree', top, rng.pick(first).by] : ['accuse', top], top); }
  const friend = [...among].sort((a, b) => wolf(a) - wolf(b)).find((k) => pointed(m, k)); if (friend !== undefined && wolf(friend) < mean && rng.chance(0.3 + 0.4 * me.traits.sociable)) return add(['trust', friend]);
  add([m.day === 1 && m.round === 1 ? (rng.chance(0.6) ? 'first' : 'hush') : 'unsure']);
}
function villageTalk(t: Turn): Plan {
  const { m, rng, bold, calm, others } = t, p = odds(m), wolf = (k: number) => p[k]![WOLF]!, plan: Plan = { say: [], suspect: null }, now = today(m), mine = now.filter((h) => h.by === m.me), n = lastNight(m), saw = n && n.pick !== m.me ? n : null, out = !!n?.self;
  const accuser = now.find((h) => h.by !== m.me && h.out.includes(m.me))?.by, late = critical(m);
  if (m.role === STAR) {
    const found = m.nights.find((x) => x.wolf && m.here.includes(x.pick)), clear = m.nights.findLast((x) => x.wolf === false && m.here.includes(x.pick)), rival = claims(m, STAR).some((k) => k !== m.me);
    const urge = found ? (m.round === 2 || m.day > 1 ? 0.93 : 0.4 + 0.4 * bold) : accuser !== undefined || rival ? 0.6 : (m.day > 1 ? 0.3 + 0.25 * bold : 0.04) + (late ? 0.35 : 0);
    if ((found ?? clear) && rng.chance(urge)) { plan.say.push([found ? 'star_wolf' : 'star_clear', (found ?? clear)!.pick]); if (found) plan.suspect = found.pick; }
  } else if (m.role === KEEPER && rng.chance(n?.held ? 0.5 + 0.2 * bold : accuser !== undefined || claims(m, KEEPER).some((k) => k !== m.me) ? 0.65 : m.day > 1 && out ? 0.2 + 0.2 * bold : 0)) { if (n?.held && m.here.includes(n.pick) && n.pick !== m.me) plan.say.push(['held', n.pick]); else if (saw) plan.say.push(['keeper', saw.pick]); }
  if (!plan.say.length && accuser !== undefined) { if (out) plan.say.push([m.role === VILLAGER || rng.chance(0.55) ? 'walk' : 'evade']); else { plan.say.push(['lie_me', accuser]); plan.suspect = accuser; } }
  else if (!plan.say.length && m.role === VILLAGER && pointed(m, m.me) && !out && rng.chance(0.55)) plan.say.push(['deny']); else if (!plan.say.length && m.role === VILLAGER && m.day > 1 && out && rng.chance(0.2 + 0.3 * t.me.traits.sociable)) plan.say.push(['walk']);
  // What the window showed. The calm ones sometimes wait before they tell it.
  if (saw && m.here.includes(saw.pick) && !plan.say.some((x) => x[1] === saw.pick) && !mine.some((h) => h.out.length || h.home.length) && plan.say.length < 2 && rng.chance(m.day === 1 && m.round === 1 ? 0.92 - 0.25 * calm : 0.8)) { plan.say.push([saw.out ? 'saw_out' : 'saw_home', saw.pick]); if (saw.out && plan.suspect === null && rng.chance(0.35 + 0.4 * bold)) plan.suspect = saw.pick; if (saw.out && plan.say.length < 2 && m.round === 1 && m.day === 1 && rng.chance(0.5)) plan.say.push(['ask', saw.pick]); }
  if (plan.say.length < 2 && (plan.say.length === 0 || m.round === 2 || m.day > 1)) stance(t, plan, wolf, others); return plan;
}
function wolfTalk(t: Turn): Plan {
  const { m, rng, bold, others } = t, pub = odds(m, false), plan: Plan = { say: [], suspect: null }, now = today(m), prey = others.filter((k) => !m.pack.includes(k)), mates = m.pack.filter((k) => m.here.includes(k)), n = lastNight(m), saw = n && n.pick !== m.me && m.here.includes(n.pick) ? n : null, accuser = now.find((h) => h.by !== m.me && h.out.includes(m.me))?.by;
  const looks = (k: number) => pub[k]![WOLF]!, scapegoat = () => rng.weighted(prey, (k) => (0.05 + looks(k)) ** 2 * (1 + pointed(m, k))), claimed = m.heard.findLast((h) => h.by === m.me && h.claim !== null && h.claim !== VILLAGER)?.claim, quiet = m.day > 1 && !m.gone.some((g) => g?.night && g.day === m.day);
  /** Nobody claims a role that somebody else has claimed or that has been shown, or hardly anybody. */
  const free = (r: number) => (m.known.includes(r) ? 0 : claims(m, r).some((k) => k !== m.me) ? 0.2 : 1);
  const asKeeper = () => { plan.say.push([quiet ? 'held' : 'keeper', rng.pick(prey)]); }, asStar = () => { if (rng.chance(0.25 + 0.4 * bold)) { const k = scapegoat(); plan.say.push(['star_wolf', k]); plan.suspect = k; } else plan.say.push(['star_clear', rng.pick(mates.length && rng.chance(0.4) ? mates : prey)]); };
  if (claimed !== undefined && m.day > 1) { if (rng.chance(0.7)) (claimed === STAR ? asStar : asKeeper)(); }
  else if (accuser !== undefined && claimed === undefined) {
    const way = rng.weighted(['walk', 'keeper', 'star', 'evade', 'lie'] as const, (w) => ({ walk: 1.3, keeper: 0.7 * free(KEEPER), star: 0.4 * bold * free(STAR), evade: 0.4, lie: n?.self ? 0.35 * bold : 3 })[w]);
    if (way === 'keeper') asKeeper(); else if (way === 'star') asStar(); else if (way === 'evade' || way === 'walk') plan.say.push([way]); else { plan.say.push(['lie_me', accuser]); if (prey.includes(accuser)) plan.suspect = accuser; }
  } else if (m.day > 1 && n?.self && rng.chance((0.1 + 0.2 * bold) * free(KEEPER))) asKeeper(); else if (m.day > 1 && n?.self && rng.chance(0.2)) plan.say.push(['walk']); else if (pointed(m, m.me) && !n?.self && rng.chance(0.55)) plan.say.push(['deny']);
  // What it saw itself is true and sounds true. Inventions are for the bold: the player they are about knows better.
  if (plan.say.length < 2 && !now.some((h) => h.by === m.me && (h.out.length || h.home.length))) {
    if (saw && prey.includes(saw.pick) && rng.chance(0.75)) { plan.say.push([saw.out ? 'saw_out' : 'saw_home', saw.pick]); if (saw.out && rng.chance(0.6)) plan.suspect ??= saw.pick; }
    else if (!saw && rng.chance(m.day > 1 ? 0.15 + 0.25 * bold : 0.2 * bold)) { const lie = m.day > 1 && rng.chance(0.5), k = lie ? scapegoat() : rng.pick(others); plan.say.push([lie ? 'saw_out' : 'saw_home', k]); if (lie) plan.suspect ??= k; }
  }
  if (plan.say.length < 2 && (!plan.say.length || m.round === 2 || m.day > 1)) stance(t, plan, looks, prey); return plan;
}
/** What happened since yesterday, for those who like to open with it. */
function news({ m, rng }: Turn): Say | null {
  if (m.day === 1 || m.round === 2) return null; const chased = m.gone.findIndex((g) => g?.night && g.day === m.day), voted = m.gone.findIndex((g) => g && !g.night && g.day === m.day - 1), wolves = wolvesLeft(m);
  const list: Say[] = [chased >= 0 ? ['mourn', chased] : ['quiet']]; if (voted >= 0) { if (m.known[voted] !== WOLF) list.push(['wrong', voted]); else if (wolves === 1) list.push(['caught', voted]); } return rng.pick(list);
}
function vote(t: Turn): { target: number | null; say: Say } {
  const { m, rng, calm, bold, others } = t, last = critical(m); let target: number | null;
  if (m.role === WOLF) {
    const pub = odds(m, false), mates = m.pack.filter((k) => m.here.includes(k)), prey = others.filter((k) => !m.pack.includes(k)), lost = mates.find((k) => pub[k]![WOLF]! > 0.6 && pointed(m, k) >= 2);
    target = lost !== undefined && rng.chance(0.5) ? lost : rng.chance(m.day === m.lastDay ? 0.15 : 0.06) ? null : rng.weighted(prey, (k) => (0.1 + pub[k]![WOLF]! + 0.45 * pointed(m, k)) ** 2.5);
  } else {
    const p = odds(m), wit = 1.4 + 2.6 * calm, fair = wolvesLeft(m) / others.length, score = (k: number) => (0.01 + p[k]![WOLF]!) ** wit * (1 + 0.5 * pointed(m, k));
    const best = rng.weighted(others, score); target = !last && p[best]![WOLF]! < fair * 1.15 && rng.chance(0.35 + 0.4 * calm - 0.3 * bold) ? null : best;
  }
  const danger = pointed(m, m.me) >= 2, look = target ?? rng.pick(others); return { target, say: danger && rng.chance(0.7) ? ['farewell', look] : target === null ? ['vote_none'] : ['vote', target] };
}

const P = (i: number) => `P${i + 1}` as 'P1';
export const policy: Policy = (o, me, rng): GameAction => {
  const m = read(o.view), t: Turn = { m, me, rng, bold: me.race.boldness, calm: me.traits.calm, others: m.here.filter((k) => k !== m.me) };
  if (o.want === 'night_action') return { type: 'night_action', target: P(night(t)) };
  if (o.want === 'cast_vote') { const v = vote(t); return { type: 'cast_vote', target: v.target === null ? 'none' : P(v.target), statement: rng.chance(0.85) ? sentence(v.say, t, o.locale) : '' }; }
  const plan = m.role === WOLF ? wolfTalk(t) : villageTalk(t), open = plan.say.length < 2 && rng.chance(0.25 + 0.35 * me.traits.sociable) ? news(t) : null, say = [...(open ? [open] : []), ...plan.say].map((x) => sentence(x, t, o.locale)), all = () => (o.locale === 'ja' ? say.join('').replace(/([！？])(?=[^ ！？」]|$)/g, '$1 ').trimEnd() : say.join(' '));
  while (graphemes(all()) > 240) say.shift();
  return { type: 'speak', statement: all(), ...(plan.suspect === null ? {} : { suspect: P(plan.suspect) }) };
};
