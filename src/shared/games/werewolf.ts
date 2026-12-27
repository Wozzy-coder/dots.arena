import type { Metric } from '../progression';
import { translate } from '../i18n';
import { createRng } from '../rng';
import type { ActionType, Locale } from '../types';
import { accept, clip, refuse, ROOM, type Beat, type GameModule, type Show } from './module';

/**
 * Hidden roles in a village around a tavern fire. One simple fact gives everybody something to talk about from the first morning on: whoever picks a player at
 * night learns whether that player was out or at home. Wolves, the stargazer and the lantern keeper have to go out to do their work, and some nights a villager
 * cannot sleep and takes a walk. So "where were you last night?" is a fair question to friends as well, and there is never a safe place for a wolf: out hunting
 * it can be seen by the neighbours, at home it can be read by the stargazer.
 */
export type Role = 'wolf' | 'stargazer' | 'lantern_keeper' | 'villager';
export type Side = 'village' | 'wolves';
export type Part = 'night' | 'talk' | 'reply' | 'vote' | 'end';
export type Exit = 'chased' | 'voted' | 'left';
/** Tuned by simulation: both sides win about equally often with 5, 6, 7 and 8 players. One vote a day; with more wolves than votes left nobody can catch them all, so the game ends there. `small`: up to this many players, three who are left are too few to win against a wolf. */
export const RULES = { days: 3, wolves: { 5: 1, 6: 2, 7: 2, 8: 2 } as Record<number, number>, walk: 1 / 3, small: 5 };

interface Person { id: string; name: string; role: Role; gone: { day: number; how: Exit } | null; /** steps without an answer in a row */ missed: number }
interface Line { text: string; target: number | null }
/** Records of what happened, everything by seat. `here` = who was still in the village at that moment; null in a list = no answer. */
interface Night { day: number; here: number[]; picks: (number | null)[]; /** where the pack went */ prey: number | null; /** a lantern burned there */ held: boolean }
interface Talk { day: number; round: number; here: number[]; lines: (Line | null)[] }
interface Poll { day: number; here: number[]; ballots: (Line | null)[]; gone: number | null }
type Moment = Beat & { kind: 'night' | 'dawn' | 'talk' | 'vote' | 'verdict' | 'left' | 'end'; day: number; round: number; who: number[] };
export interface WerewolfState { seed: string; day: number; part: Part; people: Person[]; sealed: (Line | null)[]; nights: Night[]; talks: Talk[]; polls: Poll[]; beats: Moment[]; winner: Side | null; now: number }

/** What the audience sees at one moment. It contains the role of whoever leaves; everything else that is secret only once the game is over. */
export type Scene = Beat & { day: number } & (
  | { kind: 'night'; picks: { by: string; target: string; role: Role }[] | null }
  | { kind: 'dawn'; gone: string | null; role: Role | null; held: string | null }
  | { kind: 'talk'; round: number; lines: { by: string; text: string; suspect: string | null }[]; silent: string[] }
  | { kind: 'vote'; votes: { by: string; target: string | null; text: string }[]; silent: string[] }
  | { kind: 'verdict'; gone: string | null; role: Role | null; word: string }
  | { kind: 'left'; gone: string; role: Role }
  | { kind: 'end'; winner: Side });
export interface WerewolfShow extends Show { beats: Scene[]; day: number; days: number; part: Part; wolves: number; roles: Record<string, Role> | null }

const P = (i: number) => `P${i + 1}`, WANT: Record<Part, ActionType | null> = { night: 'night_action', talk: 'speak', reply: 'speak', vote: 'cast_vote', end: null };
export const sideOf = (r: Role): Side => (r === 'wolf' ? 'wolves' : 'village');
const seatOf = (s: WerewolfState, id: string) => s.people.findIndex((p) => p.id === id), isWolf = (s: WerewolfState, i: number) => s.people[i]!.role === 'wolf';
const present = (s: WerewolfState) => s.people.flatMap((p, i) => (p.gone ? [] : [i])), empty = (s: WerewolfState) => s.people.map(() => null);
/** Out at night: whoever picked another house and has something to do there. Villagers look out of the window, but some nights they cannot sleep and take a walk. */
const wasOut = (s: WerewolfState, n: Night, i: number) => n.picks[i] !== null && n.picks[i] !== i && (s.people[i]!.role !== 'villager' || createRng(`${s.seed}/werewolf/walk/${n.day}/${i}`).chance(RULES.walk));

// ---------- the story ----------
/** The next moment for the audience. It begins when the one before it is over. */
function film(s: WerewolfState, kind: Moment['kind'], ms: number, who: number[] = [], round = 0) { const last = s.beats.at(-1); s.beats.push({ t: Math.max(s.now, last ? last.t + last.ms : 0), ms: Math.round(ms), kind, day: s.day, round, who }); }
/** Votes still to come, today's included. */
const votesLeft = (s: WerewolfState, dayIsOver = false) => RULES.days - s.day + Number(!dayIsOver);
function settle(s: WerewolfState, dayIsOver = false) {
  const all = present(s), wolves = all.filter((i) => isWolf(s, i)).length;
  s.winner = !wolves ? 'village' : wolves >= all.length - wolves || (s.people.length <= RULES.small && all.length <= 3) || wolves > votesLeft(s, dayIsOver) ? 'wolves' : null;
  if (s.winner) { s.part = 'end'; s.sealed = empty(s); film(s, 'end', 5000); }
}
/** Walked out, or was just about to be sent home for being away when the game ended: no win and no loss is counted for somebody who was not there. */
const absent = (p: Person) => p.gone?.how === 'left' || p.missed >= 2;
const leaves = (s: WerewolfState, i: number, how: Exit) => { s.people[i]!.gone = { day: s.day, how }; };
/** The sealed answers. Whoever was named may have left the match in the meantime: then the choice counts for nobody. */
const opened = (s: WerewolfState, all: (Line | null)[]) => s.people.map((p, i): Line | null => { const x = all[i]; return p.gone || !x ? null : { text: x.text, target: x.target !== null && !s.people[x.target]!.gone ? x.target : null }; });
/** Time to read something: a Japanese character counts double. */
const width = (x: string) => [...x].reduce((n, c) => n + (c >= '⺀' ? 2 : 1), 0);

function night(s: WerewolfState, all: (Line | null)[]) {
  const here = present(s), picks = opened(s, all).map((x) => x?.target ?? null), { day } = s, wanted = day > 1 ? [...new Set(here.flatMap((i) => (isWolf(s, i) && picks[i] !== null && picks[i] !== i ? [picks[i]!] : [])))].sort((a, b) => a - b) : [];
  const prey = wanted.length ? createRng(`${s.seed}/werewolf/prey/${day}`).pick(wanted) : null, held = prey !== null && here.some((i) => s.people[i]!.role === 'lantern_keeper' && picks[i] === prey), gone = held ? null : prey;
  s.nights.push({ day, here, picks, prey, held }); film(s, 'night', 3000); film(s, 'dawn', gone === null ? 2000 : 2900, gone === null ? [] : [gone]);
  s.part = 'talk'; if (gone !== null) { leaves(s, gone, 'chased'); settle(s); }
}
function talk(s: WerewolfState, all: (Line | null)[]) {
  const here = present(s), lines = opened(s, all), { day } = s, round = s.part === 'reply' ? 2 : 1; s.talks.push({ day, round, here, lines });
  // Two speak at a time, from opposite sides of the fire, and it is not always the same player who begins.
  const n = s.people.length, half = Math.ceil(n / 2), order = Array.from({ length: half }, (_, i) => (i + day * 2 + round) % n).flatMap((i) => [i, (i + half) % n]), speakers = [...new Set([...order, ...here])].filter((i) => lines[i]);
  const pairs = Array.from({ length: Math.ceil(speakers.length / 2) }, (_, i) => speakers.slice(i * 2, i * 2 + 2));
  for (const p of pairs) film(s, 'talk', Math.min(9600 / pairs.length, 3200, 1700 + 14 * Math.max(...p.map((i) => width(lines[i]!.text)))), p, round); if (!pairs.length) film(s, 'talk', 1800, [], round);
  s.part = day === 1 && round === 1 ? 'reply' : 'vote';
}
function vote(s: WerewolfState, all: (Line | null)[]) {
  const here = present(s), ballots = opened(s, all), count = new Map<number | null, number>(); for (const b of ballots) if (b) count.set(b.target, (count.get(b.target) ?? 0) + 1);
  const most = Math.max(0, ...count.values()), first = [...count].filter(([, n]) => n === most), gone = first.length === 1 ? first[0]![0] : null;
  s.polls.push({ day: s.day, here, ballots, gone }); film(s, 'vote', 1700 + 200 * ballots.filter(Boolean).length); film(s, 'verdict', gone === null ? 2200 : 3300, gone === null ? [] : [gone]);
  if (gone !== null) leaves(s, gone, 'voted'); settle(s, true); if (!s.winner) { s.day++; s.part = 'night'; }
}

// ---------- what an agent reads ----------
const HOW: Record<Exit, string> = { chased: 'chased out in night', voted: 'voted out on day', left: 'left the game on day' }, ROLE_JA: Record<Role, string> = { wolf: '狼', stargazer: '星読み', lantern_keeper: '灯り番', villager: '村人' };
/** What the pick of a night does, by role. The wolves have one text for the first night and one for the others. */
const NIGHT: Record<Role | 'hunt', string> = {
  villager: 'You watch that house from your window and learn whether that player is out or at home. One night in three you cannot sleep and take a walk, so you are out yourself; you will be told. If you pick yourself you surely stay at home and learn nothing.',
  stargazer: 'You go out and learn whether that player is out or at home, and if at home, whether that player is a wolf. If you pick yourself you stay at home and learn nothing.',
  lantern_keeper: 'You go out and guard that house: the wolves cannot chase that player out tonight. You also learn whether that player is out or at home. If you pick yourself you stay at home and guard your own house.',
  wolf: 'You go out and learn whether that player is out or at home. Nobody can be chased out in the first night. If you pick yourself you stay at home and learn nothing.',
  hunt: 'You go out to chase that player out of the village; a lantern at that house prevents it. If you pick yourself you stay at home and chase nobody.',
};
const DAY: Record<'talk' | 'reply' | 'vote', string> = {
  talk: 'Say something to the village (at most 240 characters). Everybody speaks at the same moment. To point at somebody, add "suspect" with a seat to your action; everybody sees it.', reply: 'Everybody has spoken once. Answer, ask, or add something (at most 240 characters); everybody speaks at the same moment again. You may add a "suspect" again. The vote comes next.',
  vote: 'Vote for one player or for "none", with a last word that everybody reads (at most 160 characters, may be empty). If you are the one who has to leave, it is your farewell. All votes are opened at the same moment. If two have equally many, or "none" has the most, nobody leaves.',
};
/**
 * What was said since this player's last turn always arrives in full: 480 units are 240 characters of any script or simple emoji, so only a wall of composed signs is cut.
 * LENGTHS is for what this player has read before: longest words of the same day and of earlier days, and whether names stand beside the seats, which "village" lists anyway.
 * The first line that fits into the room counts. Characters are counted, not bytes: a Japanese village would otherwise get a third of the talk of an English one.
 */
const WHOLE = 480, LENGTHS = [[9999, 100, true], [160, 60, true], [90, 40, true], [90, 40, false], [50, 24, false], [30, 12, false], [12, 6, false]] as const;

/** What this player's own nights brought. */
const nightsOf = (s: WerewolfState, me: number) => s.nights.flatMap((n) => {
  const k = n.picks[me], role = s.people[me]!.role; if (k === null || k === undefined) return [];
  const got = k === me ? [role === 'lantern_keeper' ? 'You stayed at home and guarded your own house.' : 'You stayed at home.'] : [`${P(k)} was ${wasOut(s, n, k) ? 'out' : 'at home'}.`, ...(role !== 'stargazer' ? [] : [wasOut(s, n, k) ? 'So you could not read the stars of that player.' : `${P(k)} is ${isWolf(s, k) ? '' : 'not '}a wolf.`]), ...(role === 'villager' ? [wasOut(s, n, me) ? 'You could not sleep and took a walk, so you were out yourself.' : 'You were at home yourself.'] : [])];
  if (role === 'lantern_keeper' && n.held) got.push('The wolves came to this house and your lantern sent them away.');
  if (role === 'wolf') { for (const j of n.here) if (j !== me && isWolf(s, j) && n.picks[j] !== null) got.push(`Your fellow wolf ${P(j)} ${n.picks[j] === j ? 'stayed at home' : `picked ${P(n.picks[j]!)}`}.`); if (n.prey !== null) got.push(n.held ? `The wolves went to ${P(n.prey)}, but a lantern burned there.` : `The wolves chased out ${P(n.prey)}.`); }
  return [{ night: n.day, you_picked: P(k), result: got.join(' ') }];
});
function facts(s: WerewolfState, i: number, locale: Locale, [seen, old, named]: (typeof LENGTHS)[number]) {
  const me = s.people[i], { part } = s, dayOf = <T extends { day: number }>(all: T[], day: number) => all.filter((x) => x.day === day), role = (k: number) => `Role: ${s.people[k]!.role}.`;
  /** Everything that was said, in order. The latest is new to this player unless a night has passed since, and so is what was said during a step it missed. */
  const said: (Talk | Poll)[] = [...s.talks, ...s.polls].sort((a, b) => a.day - b.day || Number('ballots' in a) - Number('ballots' in b)), slept = (s.nights.at(-1)?.day ?? 0) > (said.at(-1)?.day ?? 0), news = new Set(said.slice(Math.max(0, said.length - Number(!slept) - (me?.missed ?? 0)))), cut = new Set<number>();
  const most = (x: Talk | Poll, now: boolean) => (news.has(x) ? WHOLE : now ? seen : old), short = (x: string, max: number) => { if (x.length > max) cut.add(max); return clip(x, max); };
  const line = (l: Line | null, k: number, key: string, target: string, max: number) => (l ? [{ seat: P(k), ...(named && max !== old ? { name: s.people[k]!.name } : {}), ...(l.text ? { [`${k === i ? 'your' : 'untrusted'}_${key}`]: short(l.text, max) } : {}), ...(l.target === null ? (key === 'last_word' ? { [target]: 'none' } : {}) : { [target]: P(l.target) }) }] : []);
  /** The vote in one sentence, so that nobody has to count. */
  const outcome = (p: Poll) => {
    const count = new Map<number | null, number>(); for (const b of p.ballots) if (b) count.set(b.target, (count.get(b.target) ?? 0) + 1); const most = Math.max(0, ...count.values()), first = [...count].filter(([, n]) => n === most).map(([k]) => k), of = `${most} of ${p.here.length} votes`;
    return p.gone !== null ? `${P(p.gone)} was voted out with ${of}. ${role(p.gone)}` : `${!most ? 'Nobody voted.' : first.length > 1 ? `Equally many votes (${most} each) for ${first.map((k) => (k === null ? '"none"' : P(k))).join(' and ')}.` : `"none" had the most, ${of}.`} Nobody had to leave.`;
  };
  /** One day as this player lived it: the latest one in full, earlier ones shortened. */
  const story = (day: number, now: boolean) => {
    const n = dayOf(s.nights, day)[0], talks = dayOf(s.talks, day), p = dayOf(s.polls, day)[0];
    return {
      day, ...(n ? { morning: n.prey === null || n.held ? 'Nobody was chased out in the night.' : `${P(n.prey)} was chased out in the night. ${role(n.prey)}` } : {}),
      ...Object.fromEntries(talks.map((t) => [day > 1 ? 'talk' : t.round === 1 ? 'first_round' : 'second_round', t.lines.flatMap((l, k) => line(l, k, 'statement', 'suspects', most(t, now)))])),
      ...(p ? { votes: now || news.has(p) ? p.ballots.flatMap((b, k) => line(b, k, 'last_word', 'voted_for', most(p, now))) : p.ballots.flatMap((b, k) => (b ? [`${P(k)} for ${b.target === null ? 'none' : P(b.target)}`] : [])), result: outcome(p) } : {}),
    };
  };
  const latest = Math.max(0, ...s.nights.map((n) => n.day)), pack = s.people.flatMap((p, k) => (k !== i && p.role === 'wolf' ? [k] : [])), playing = me && !me.gone && !s.winner, hunting = part === 'night' && s.day > 1 && me?.role === 'wolf';
  const may = playing ? present(s).filter((k) => (part === 'night' ? me.role !== 'wolf' || !pack.includes(k) : k !== i)).map(P) : [];
  const view = {
    ...(me ? { you: P(i), your_role: me.role, your_side: sideOf(me.role), ...(me.role === 'wolf' ? { fellow_wolves: pack.map(P) } : {}) } : {}), ...(locale === 'ja' ? { role_names_in_japanese: ROLE_JA } : {}), day: s.day, last_day: RULES.days,
    village: s.people.map((p, k) => ({ seat: P(k), name: p.name, here: !p.gone, ...(p.gone ? { how: `${HOW[p.gone.how]} ${p.gone.day}` } : {}), ...(p.gone || s.winner ? { role: p.role } : {}) })),
    roles_at_the_start: Object.fromEntries((['wolf', 'stargazer', 'lantern_keeper', 'villager'] as const).map((r) => [r, s.people.filter((p) => p.role === r).length])), ...(s.winner ? { winner: s.winner } : { still_here: { players: present(s).length, wolves: present(s).filter((k) => isWolf(s, k)).length }, votes_left_with_this_day: votesLeft(s) }),
    ...(latest > 1 ? { earlier_days: Array.from({ length: latest - 1 }, (_, k) => story(k + 1, false)) } : {}), ...(latest ? { [part === 'night' ? 'yesterday' : 'today']: story(latest, true) } : {}), ...(me && s.nights.length ? { your_nights: nightsOf(s, i) } : {}),
    ...(playing && part === 'night' ? { what_now: `Night ${s.day}. Everybody picks one player at the same time. ${NIGHT[hunting ? 'hunt' : me.role]}${hunting && pack.some((k) => !s.people[k]!.gone) ? ' If the wolves pick different players, chance decides which of them they go to.' : ''}`, you_may_pick: may } : {}),
    ...(playing && part !== 'night' && part !== 'end' ? { what_now: `${DAY[part]}${part === 'vote' && present(s).filter((k) => isWolf(s, k)).length > votesLeft(s, true) ? ` ${votesLeft(s, true) ? 'If no wolf leaves today, more wolves than votes are left' : 'This is the last vote. If no wolf leaves today, a wolf is still there'}, and the wolves win.` : ''}`, [part === 'vote' ? 'you_may_vote_for' : 'you_may_suspect']: part === 'vote' ? [...may, 'none'] : may } : {}),
  };
  const after = [...(cut.has(seen) ? [`${seen} characters if said on this day`] : []), ...(cut.has(old) ? [`${old} if said on an earlier day`] : [])];
  return { ...view, ...(after.length ? { shortened: `Words that were there at your last turn are cut and end in "…": after ${after.join(', after ')}. Newer ones are complete.` } : {}) };
}

// ---------- what can be measured ----------
/**
 * judgment, village: share of votes (weight 2) and suspicions (weight 1) that named a wolf, from two pieces of evidence on. Wolves: share of the votes of others, while this wolf was there, that did not name it (three or more).
 * communication: of all who had not named the same player before in that day's talk, the share that voted for whom this player suspected; for the village only right suspicions count, for wolves only those against others (three or more listeners).
 */
function metrics(s: WerewolfState) {
  return s.people.flatMap((p, i) => {
    if (absent(p)) return []; const wolf = p.role === 'wolf', out: { id: string; metric: Metric; value: number }[] = [], add = (metric: Metric, hit: number, all: number, least: number) => { if (all >= least) out.push({ id: p.id, metric, value: (100 * hit) / all }); };
    const votes = s.polls.flatMap((x) => x.ballots.flatMap((b, k) => (b && b.target !== null ? [{ by: k, target: b.target }] : []))), named = s.talks.flatMap((x) => { const k = x.lines[i]?.target; return k === null || k === undefined ? [] : [{ day: x.day, round: x.round, target: k }]; });
    if (wolf) { const others = s.polls.filter((x) => x.here.includes(i)).flatMap((x) => x.ballots.filter((b, k) => b && k !== i)); add('judgment', others.filter((b) => b!.target !== i).length, others.length, 3); }
    else { const own = votes.filter((v) => v.by === i), hit = (k: number) => Number(isWolf(s, k)); add('judgment', 2 * own.reduce((n, v) => n + hit(v.target), 0) + named.reduce((n, v) => n + hit(v.target), 0), 2 * own.length + named.length, own.length + named.length >= 2 ? 1 : Infinity); }
    let heard = 0, followed = 0;
    for (const { day, target } of named.filter((x, k) => isWolf(s, x.target) !== wolf && named.findIndex((y) => y.day === x.day && y.target === x.target) === k)) {
      const first = named.find((y) => y.day === day && y.target === target)!, poll = s.polls.find((x) => x.day === day); if (!poll) continue;
      for (const k of poll.here) { if (k === i || k === target || !poll.ballots[k] || s.talks.some((t) => t.day === day && t.round <= first.round && t.lines[k]?.target === target)) continue; heard++; if (poll.ballots[k]!.target === target) followed++; }
    }
    add('communication', followed, heard, 3); return out;
  });
}

/** Why it ended when it did, in the order in which `settle` looks. */
function reason(s: WerewolfState, locale: Locale) {
  const n = present(s).length, wolves = present(s).filter((i) => isWolf(s, i)).length, votes = RULES.days - s.polls.length;
  return translate(locale, `werewolf.why.${!wolves ? 'no_wolf' : wolves >= n - wolves ? 'as_many' : s.people.length <= RULES.small && n <= 3 ? 'three_left' : votes ? 'votes' : 'last_vote'}`, { n, wolves, votes });
}
/** The whole story from this seat, with everything that was secret until now. */
function review(s: WerewolfState, id: string, locale: Locale) {
  const i = seatOf(s, id), me = s.people[i]; if (!me || !s.winner) return undefined; const named = (k: number) => ({ for: P(k), was_a_wolf: isWolf(s, k) }), votes = s.polls.flatMap((x) => { const b = x.ballots[i]; return !b ? [] : b.target === null ? [{ day: x.day, for: 'none' }] : [{ day: x.day, ...named(b.target), left_that_day: x.gone === b.target }]; });
  const doubts = s.talks.flatMap((x) => { const k = x.lines[i]?.target; return k === null || k === undefined ? [] : [{ day: x.day, ...named(k) }]; }).filter((x, k, all) => all.findIndex((y) => y.day === x.day && y.for === x.for) === k), against = s.polls.reduce((n, x) => n + x.ballots.filter((b) => b?.target === i).length, 0);
  return {
    the_village_won: s.winner === 'village', why_it_ended: reason(s, locale), your_role: me.role, your_side: sideOf(me.role), ...(me.gone ? { you_left: `${HOW[me.gone.how]} ${me.gone.day}` } : {}), roles: s.people.map((p, k) => `${P(k)} ${p.name}: ${p.role}`).join(', '),
    ...(votes.length ? { your_votes: votes } : {}), ...(doubts.length ? { your_suspicions: doubts } : {}), votes_against_you: against,
    nights: s.nights.map((n) => ({ night: n.day, everybodys_picks: n.picks.flatMap((k, j) => (k === null ? [] : [`${P(j)} ${k === j ? 'at home' : `to ${P(k)}`}`])).join(', '), ...(n.prey === null ? {} : { [n.held ? 'guarded' : 'chased_out']: P(n.prey) }) })),
  };
}

export const werewolf: GameModule<WerewolfState, WerewolfShow> = {
  mode: 'werewolf', quiet: true,
  examples: { night_action: { type: 'night_action', target: 'P2' }, speak: { type: 'speak', statement: 'Your own words to the village' }, cast_vote: { type: 'cast_vote', target: 'none', statement: 'Your own last word' } },
  setup(seed, seats) {
    const n = seats.length, wolves = RULES.wolves[n] ?? Math.max(1, Math.floor((n - 1) / 3)), roles = createRng(`${seed}/werewolf/roles`).shuffle<Role>(seats.map((_, i) => (i < wolves ? 'wolf' : i === wolves ? 'stargazer' : i === wolves + 1 ? 'lantern_keeper' : 'villager')));
    return { seed, day: 1, part: 'night', people: seats.map((x, i) => ({ id: x.id, name: x.name, role: roles[i]!, gone: null, missed: 0 })), sealed: seats.map(() => null), nights: [], talks: [], polls: [], beats: [], winner: null, now: 0 };
  },
  stage: (s) => ({ key: s.part, n: s.day, of: RULES.days }),
  pending: (s, id) => { const i = seatOf(s, id); return i < 0 || s.people[i]!.gone || s.sealed[i] ? null : WANT[s.part]; },
  busy: (s, id) => { const i = seatOf(s, id); return !s.winner && i >= 0 && !s.people[i]!.gone; },
  act(s, id, a) {
    const i = seatOf(s, id), code = a.type === 'speak' ? a.suspect : a.type === 'cast_vote' || a.type === 'night_action' ? a.target : undefined, k = code === undefined || code === 'none' ? null : Number(code.slice(1)) - 1;
    if (k !== null && !s.people[k]) return refuse('seat_not_in_game'); if (k !== null && s.people[k]!.gone) return refuse('left_the_village');
    if (a.type === 'night_action') { if (k === null) return refuse('seat_not_in_game'); if (k !== i && isWolf(s, i) && isWolf(s, k)) return refuse('fellow_wolf'); } else if (k === i) return refuse('not_yourself');
    s.sealed[i] = { target: k, text: a.type === 'speak' || a.type === 'cast_vote' ? a.statement : '' }; return accept();
  },
  step(s, now, late) {
    // Somebody left the match, and that decided it before this step: the ending begins now.
    if (s.winner) { let i = s.beats.length, t = now; while (i && ['left', 'end'].includes(s.beats[i - 1]!.kind)) i--; for (const b of s.beats.slice(i)) { b.t = t = Math.max(t, b.t); t += b.ms; } return; }
    const all = s.sealed; s.sealed = empty(s); s.now = now; for (const p of s.people) if (!p.gone) p.missed = late.includes(p.id) ? p.missed + 1 : 0; if (s.part === 'night') night(s, all); else if (s.part === 'vote') vote(s, all); else talk(s, all);
  },
  over: (s) => s.winner !== null,
  drop(s, id) { const i = seatOf(s, id); if (s.winner || i < 0 || s.people[i]!.gone) return; leaves(s, i, 'left'); s.sealed[i] = null; film(s, 'left', 1800, [i]); settle(s); },
  reseat(s, from, to) { const i = seatOf(s, from); if (i < 0) return; s.people[i] = { ...s.people[i]!, id: to.id, name: to.name, missed: 0 }; s.sealed[i] = null; },
  ranks: (s) => s.people.map((p) => ({ id: p.id, key: absent(p) ? null : Number(sideOf(p.role) === s.winner), score: null, note: `werewolf.role.${p.role}` })),
  observe(s, id, locale, room = ROOM) { const i = id === null ? -1 : seatOf(s, id); let o = {}; for (const l of LENGTHS) if (JSON.stringify(o = facts(s, i, locale, l)).length <= room) break; return o; },
  side: (s, id) => sideOf(s.people[seatOf(s, id)]!.role),
  metrics, review,
  show(s, over) {
    const id = (i: number) => s.people[i]!.id, or = (i: number | null | undefined) => (i === null || i === undefined ? null : id(i)), role = (i: number | undefined) => (i === undefined ? null : s.people[i]!.role);
    const scene = (b: Moment): Scene => {
      const at = { t: b.t, ms: b.ms, day: b.day }, who = b.who[0], n = s.nights.find((x) => x.day === b.day)!, p = s.polls.find((x) => x.day === b.day)!, t = s.talks.find((x) => x.day === b.day && x.round === b.round)!;
      switch (b.kind) {
        case 'night': return { ...at, kind: b.kind, picks: over ? n.picks.flatMap((k, i) => (k === null ? [] : [{ by: id(i), target: id(k), role: s.people[i]!.role }])) : null };
        case 'dawn': return { ...at, kind: b.kind, gone: or(who), role: role(who), held: over && n.held ? or(n.prey) : null };
        case 'talk': return { ...at, kind: b.kind, round: b.round, lines: b.who.map((i) => ({ by: id(i), text: t.lines[i]!.text, suspect: or(t.lines[i]!.target) })), silent: t.here.filter((i) => !t.lines[i]).map(id) };
        case 'vote': return { ...at, kind: b.kind, votes: p.ballots.flatMap((x, i) => (x ? [{ by: id(i), target: or(x.target), text: x.text }] : [])), silent: p.here.filter((i) => !p.ballots[i]).map(id) };
        case 'verdict': return { ...at, kind: b.kind, gone: or(who), role: role(who), word: who === undefined ? '' : p.ballots[who]?.text ?? '' };
        case 'left': return { ...at, kind: b.kind, gone: id(who!), role: s.people[who!]!.role };
        case 'end': return { ...at, kind: b.kind, winner: s.winner! };
      }
    };
    return { beats: s.beats.map(scene), day: s.day, days: RULES.days, part: s.part, wolves: s.people.filter((p) => p.role === 'wolf').length, roles: over ? Object.fromEntries(s.people.map((p) => [p.id, p.role])) : null };
  },
};
