import type { Role } from '../../games/werewolf';

/**
 * What a scripted player can conclude at the tavern fire. It has only its own observation: it reads statements like anybody else, looks for a few plain facts in
 * them, and then weighs every way in which the roles could have been dealt by how well it fits with what was said, seen and voted.
 */
export const ROLES = ['villager', 'wolf', 'stargazer', 'lantern_keeper'] as const satisfies readonly Role[];
export const VILLAGER = 0, WOLF = 1, STAR = 2, KEEPER = 3;
/** The facts in one statement. Players by seat number; `claim` = the role the speaker claims, `self` = where the speaker claims to have been. */
export interface Heard { day: number; round: number; by: number; text: string; suspect: number | null; claim: number | null; self: 'out' | 'home' | null; out: number[]; home: number[]; wolf: number[]; clear: number[]; held: number[] }
export interface Mind {
  me: number; role: number; pack: number[]; day: number; lastDay: number; night: boolean; round: number; names: string[]; here: number[]; gone: ({ day: number; night: boolean } | null)[]; known: (number | null)[]; counts: number[];
  heard: Heard[]; votes: { day: number; by: number; target: number | null }[]; nights: { day: number; pick: number; /** was that player out */ out: boolean; /** was the player itself out */ self: boolean; wolf: boolean | null; held: boolean }[]; may: number[];
}

// ---------- reading ----------
const AWAY = /\b(?:was|were|is) (?:out|away|gone|not (?:in|at home|home))\b|\bnobody (?:was )?(?:in|home|there|at home)\b|\bhouse was (?:empty|dark)\b|\bnot at home\b|\bwasn[’']t (?:in|home|at home)\b|\bleft (?:the|his|her|their|my) house\b|\b(?:went|snuck|sneaked) out\b|留守|出かけ|外出|不在|家にいな|家にいませ|家を空け/i;
const HOME = /\bat home\b|\bstayed (?:in|home)\b|\bhome all night\b|\b(?:was|were) home\b|\blight was on\b|家にい(?:た|ま|る|て)|在宅/i, ME = '(?:こっち|私|わたし|僕|ぼく|俺|おれ)', SELF = new RegExp(`\\bI\\b|\\bme\\b|${ME}|自分`);
/** Somebody claims a role: in English, in Japanese without anybody else in the sentence, or in Japanese with the speaker as its subject. */
const claim = (en: string, ja: string): [en: RegExp, ja: RegExp, own: RegExp] => [new RegExp(`\\bI(?:[’']m| am)\\b(?! not)[^.!?]{0,24}\\b${en}\\b|\\b(?:as|being) (?:the|your|a) ${en}\\b|\\b${en} here\\b|\\bmy role(?: is|:) (?:the |a )?${en}\\b`, 'i'), new RegExp(`${ja}(?:だ|です|なん|で、|として|は${ME}|！|。|$)`), new RegExp(`${ME}(?:は|が|こそ)(?:本物の|本当の)?${ja}`)];
const CLAIM: [role: number, ...ReturnType<typeof claim>][] = [[STAR, ...claim('star ?gazer', '星読み')], [KEEPER, ...claim('lantern keeper', '灯り番')], [VILLAGER, ...claim('villager', '村人')]];
/** Players of such games also say black for a wolf and white for no wolf, above all in Japanese. */
const CLEAR = /\bnot (?:a |the |one of the )?wol(?:f|ves)\b|\bno wolf\b|\bisn[’']t (?:a |the )?wolf\b|^(?!.*\bif\b).*\b(?:is|was) (?:innocent|clean|human)\b|狼(?:では|じゃ)(?:な|あり)|(?:は|が|、)(?:白|シロ)(?:だ|です|でした|。|！|$)/i;
const WOLFISH = /(?:\b(?:is|are|was)|[’']s|=) ?(?:a |the |one of the )?wol(?:f|ves)\b|^(?:a )?wolf[.!]*$|狼(?:だ|です|でした|！|。|に違い|$)|(?:は|が|、)(?:黒|クロ)(?:だ|です|でした|。|！|$)/i, HELD = /\bsent (?:them|it|the wol(?:f|ves)) away\b|\bturned (?:them|the wol(?:f|ves)) away\b|帰ってい|追い返|追い払/i;
const plain = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** One pattern per player: the seat, or the name as a word of its own. */
export const mentions = (names: string[]) => names.map((n, i) => new RegExp(`\\bP${i + 1}\\b|${/^\w.*\w$|^\w$/.test(n) ? `\\b${plain(n)}\\b` : plain(n)}`));
export function hear(text: string, by: number, people: RegExp[]): Pick<Heard, 'claim' | 'self' | 'out' | 'home' | 'wolf' | 'clear' | 'held'> {
  const h: ReturnType<typeof hear> = { claim: null, self: null, out: [], home: [], wolf: [], clear: [], held: [] }; let last: number | null = null;
  for (const part of text.split(/(?<=[.!?。！？：:])\s*/)) {
    const who = people.flatMap((r, k) => (k !== by && r.test(part) ? [k] : [])), one = who.length === 1 ? who[0]! : who.length ? null : last, about = who.length === 0 && (SELF.test(part) || last === null) ? null : one; if (who.length) last = who.at(-1)!;
    for (const [role, en, ja, own] of CLAIM) if (en.test(part) || (!/[?？]/.test(part) && (own.test(part) || (!who.length && ja.test(part))))) h.claim = role;
    // "Volt says Kiki was out" names two: hearsay, which is not counted.
    if (AWAY.test(part)) { if (about !== null) h.out.push(about); else if (!who.length) h.self = 'out'; } else if (HOME.test(part)) { if (about !== null) h.home.push(about); else if (!who.length) h.self = 'home'; }
    if (HELD.test(part) && last !== null) h.held.push(last); if (about !== null && !/[?？]/.test(part)) { if (CLEAR.test(part)) h.clear.push(about); else if (WOLFISH.test(part)) h.wolf.push(about); }
  }
  return h;
}
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const seat = (p: string) => Number(p.slice(1)) - 1, vote = (p: string) => (p === 'none' ? null : seat(p));
export function read(view: Json): Mind {
  const village = view.village as Json[], names = village.map((p) => p.name as string), people = mentions(names), me = seat(view.you), role = ROLES.indexOf(view.your_role), pack = ((view.fellow_wolves ?? []) as string[]).map(seat), heard: Heard[] = [], votes: Mind['votes'] = [], now = view.today ?? view.yesterday;
  for (const d of [...(view.earlier_days ?? []), ...(now ? [now] : [])] as Json[]) {
    for (const [key, round] of [['first_round', 1], ['talk', 1], ['second_round', 2]] as const) for (const x of (d[key] ?? []) as Json[]) { const by = seat(x.seat), text = (x.untrusted_statement ?? x.your_statement ?? '') as string; heard.push({ day: d.day, round, by, text, suspect: x.suspects ? seat(x.suspects) : null, ...hear(text, by, people) }); }
    for (const v of (d.votes ?? []) as (Json | string)[]) if (typeof v === 'string') { const [by, , target] = v.split(' '); votes.push({ day: d.day, by: seat(by!), target: vote(target!) }); } else votes.push({ day: d.day, by: seat(v.seat), target: vote(v.voted_for) });
  }
  return {
    me, role, pack, day: view.day, lastDay: view.last_day, night: !!view.you_may_pick, round: view.today?.first_round ? 2 : 1, names, here: village.flatMap((p, i) => (p.here ? [i] : [])), known: village.map((p) => (p.role ? ROLES.indexOf(p.role) : null)),
    gone: village.map((p) => (p.here ? null : { day: Number(/\d+$/.exec(p.how)![0]), night: p.how.startsWith('chased') })), counts: ROLES.map((r) => view.roles_at_the_start[r]), heard, votes,
    nights: ((view.your_nights ?? []) as Json[]).map((n) => ({ day: n.night, pick: seat(n.you_picked), out: /P\d was out\./.test(n.result), self: n.you_picked !== view.you && (role !== VILLAGER || /took a walk/.test(n.result)), wolf: / is a wolf\./.test(n.result) ? true : / is not a wolf\./.test(n.result) ? false : null, held: /your lantern sent them away/.test(n.result) })),
    may: ((view.you_may_pick ?? view.you_may_suspect ?? view.you_may_vote_for ?? []) as string[]).filter((p) => p !== 'none').map(seat),
  };
}

// ---------- weighing ----------
/** Who claims a role: how likely that is for each true role (villager, wolf, stargazer, keeper). */
const CLAIMED: Record<number, number[]> = { [VILLAGER]: [0.6, 0.5, 0.2, 0.2], [STAR]: [0.01, 0.15, 0.55, 0.01], [KEEPER]: [0.01, 0.17, 0.02, 0.55] };
/** How likely a player of this role was out in that night. Somebody who was chased out needs a wolf at the door. */
function wentOut(m: Mind, role: number, day: number) {
  if (role === VILLAGER) return 0.3; if (role === STAR) return 0.88; if (role === KEEPER) return 0.62; if (day === 1) return 0.6;
  const wolves = m.counts[WOLF]! - m.known.filter((r, i) => r === WOLF && (m.gone[i]?.day ?? 99) < day).length, hunt = m.gone.some((g) => g?.night && g.day === day); return hunt ? (wolves > 1 ? 0.72 : 0.97) : 0.45;
}
/**
 * The chance of every role for every player, [seat][role]. With `own` the player uses what it knows itself; without, it is how things look to somebody who has only
 * listened, which is what a wolf needs to know.
 */
export function odds(m: Mind, own = true): number[][] {
  const n = m.names.length, one = Array.from({ length: n }, () => [1, 1, 1, 1]), two = new Float64Array(n * n * 16).fill(1);
  const alone = (a: number, f: (r: number) => number) => { for (let r = 0; r < 4; r++) one[a]![r]! *= f(r); }, pair = (a: number, b: number, f: (ra: number, rb: number) => number) => { if (a !== b) for (let r = 0; r < 16; r++) two[(a * n + b) * 16 + r]! *= f(r >> 2, r & 3); };
  const truth = new Map<string, boolean>(), there = (k: number, day: number) => { const g = m.gone[k]; return !g || g.day > day || (g.day === day && !g.night); };
  if (own) for (const x of m.nights) { truth.set(`${x.day}/${m.me}`, x.self); if (x.pick === m.me) continue; truth.set(`${x.day}/${x.pick}`, x.out); alone(x.pick, (r) => (x.out ? wentOut(m, r, x.day) : 1 - wentOut(m, r, x.day))); if (x.wolf !== null) alone(x.pick, (r) => Number((r === WOLF) === x.wolf)); }
  const seen = new Set<string>(), once = (k: string) => !seen.has(k) && !!seen.add(k);
  for (const h of m.heard) {
    if (own && h.by === m.me) continue;
    for (const [list, out] of [[h.out, true], [h.home, false]] as const) for (const k of list) {
      if (!there(k, h.day) || !once(`${h.by}/${h.day}/${k}`)) continue; const fact = truth.get(`${h.day}/${k}`);
      // A true role never invents what it saw, or almost never. A wolf mixes truth and inventions, but seldom sends anybody after its own kind.
      pair(h.by, k, (a, b) => (fact !== undefined ? (a === WOLF ? (fact === out ? 0.6 : 0.4) : fact === out ? 0.97 : 0.03) : a === WOLF ? (b === WOLF ? (out ? 0.08 : 0.6) : out ? 0.42 : 0.5) : out ? wentOut(m, b, h.day) : 1 - wentOut(m, b, h.day)));
    }
    if (h.claim !== null && once(`${h.by}/is/${h.claim}`)) alone(h.by, (r) => CLAIMED[h.claim!]![r]!);
    if (h.self && once(`${h.by}/${h.day}/self`)) { const fact = truth.get(`${h.day}/${h.by}`); if (fact !== undefined) alone(h.by, (r) => ((h.self === 'out') === fact ? 1 : r === WOLF ? 0.6 : 0.1)); else if (h.self === 'home') alone(h.by, (r) => (r === VILLAGER ? 0.6 : 0.4)); }
    const star = h.claim === STAR || m.heard.some((x) => x.by === h.by && x.claim === STAR && (x.day < h.day || (x.day === h.day && x.round <= h.round)));
    if (star) for (const [list, wolf] of [[h.wolf, true], [h.clear, false]] as const) for (const k of list) if (once(`${h.by}/star/${k}`)) pair(h.by, k, (a, b) => (a === STAR ? ((b === WOLF) === wolf ? 1 : 0.01) : a === WOLF ? (wolf ? (b === WOLF ? 0.05 : 0.6) : 0.4) : 0.1));
    for (const k of h.held) if (once(`${h.by}/held/${h.day}/${k}`)) { const chased = m.gone.some((g) => g?.night && g.day === h.day); pair(h.by, k, (a, b) => (a === KEEPER ? (b === WOLF || chased ? 0.01 : 1) : a === WOLF ? 0.3 : 0.05)); }
    if (h.suspect !== null && once(`${h.by}/${h.day}/suspects/${h.suspect}`)) pair(h.by, h.suspect, (a, b) => (a === WOLF ? (b === WOLF ? 0.3 : 1) : b === WOLF ? 1 : 0.85));
  }
  for (const v of m.votes) if (v.target !== null && !(own && v.by === m.me)) pair(v.by, v.target, (a, b) => (a === WOLF ? (b === WOLF ? 0.35 : 1) : b === WOLF ? 1 : 0.8));
  // Every way to deal the roles that is still possible, seat by seat.
  const fixed = m.known.map((r, i) => (r !== null ? r : own && i === m.me ? m.role : own && m.role === WOLF ? (m.pack.includes(i) ? WOLF : -1) : -1)), left = [...m.counts], deal: number[] = [], sum = Array.from({ length: n }, () => [0, 0, 0, 0]);
  const go = (i: number, w: number) => {
    if (i === n) { deal.forEach((r, k) => { sum[k]![r]! += w; }); return; }
    for (let r = 0; r < 4; r++) { if (!left[r] || (fixed[i]! >= 0 && fixed[i] !== r)) continue; let v = w * one[i]![r]!; for (let k = 0; k < i && v > 0; k++) v *= two[(k * n + i) * 16 + deal[k]! * 4 + r]! * two[(i * n + k) * 16 + r * 4 + deal[k]!]!; if (v > 0) { left[r]!--; deal[i] = r; go(i + 1, v); left[r]!++; } }
    deal.length = i;
  };
  go(0, 1); return sum.map((x) => { const all = x[0]! + x[1]! + x[2]! + x[3]!; return all > 0 ? x.map((v) => v / all) : [0.25, 0.25, 0.25, 0.25]; });
}
