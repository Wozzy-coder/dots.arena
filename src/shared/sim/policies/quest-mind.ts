import { POINTS } from '../../games/quest';
import type { Rng } from '../../rng';

/** What a scripted player makes of an expedition: what it reads in its own observation and in the messages, and how it would share out a round. */
export interface Job { id: string; kind: string; left: number; after: string[]; two: boolean; wish: boolean }
export interface Mate { seat: string; name: string; role: string; twice: string[] }
export interface Mind {
  me: string; round: number; points: number; jobs: Job[]; crew: Mate[];
  /** Where everybody said they would go. */
  going: Record<string, string[]>;
  /** What the clues say, my own and those I was told: less work, extra when all are there, one is enough, to be done by a certain round. */
  less: Record<string, number>; all: Record<string, number>; alone: string[]; hurry: Record<string, number>;
  /** Clues I have passed on already. */
  told: string[];
}
type Row = Record<string, unknown>;
const code = (x: unknown) => String(x ?? '').split(' ')[0]!, list = <T>(x: unknown) => (x as T[] | undefined) ?? [];

export function understand(v: Record<string, unknown>): Mind {
  const me = v.you as string, m: Mind = {
    me, round: v.round as number, points: (v.your_points as number | undefined) ?? POINTS, going: {}, less: {}, all: {}, alone: [], hurry: {}, told: [],
    jobs: list<Row>(v.tasks).map((t) => ({ id: t.id as string, kind: code(t.kind), left: (t.work_left as number | undefined) ?? 0, after: list<string>(t.opens_after), two: !!t.takes_two, wish: !!t.wish })),
    crew: list<Row>(v.group).filter((g) => !g.left).map((g) => ({ seat: g.seat as string, name: String(g.name ?? ''), role: code(g.role), twice: list<string>(g.seat === me ? v.counts_double_for_you : g.counts_double).map(code) })),
  };
  for (const c of list<Row>(v.your_clues)) if (c.task && !c.came_true_in_round) { const id = c.task as string; if (c.needs_less) m.less[id] = c.needs_less as number; if (c.extra_if_all_work_on_it) m.all[id] = c.extra_if_all_work_on_it as number; if (c.one_agent_is_enough) m.alone.push(id); if (c.then_T5_needs_less) m.hurry[id] = c.round as number; }
  for (const x of list<Row>(v.earlier_messages)) listen(m, x, false); for (const x of list<Row>(v.messages)) listen(m, x, true);
  return m;
}
/** A name stands on its own in a sentence: `Al` is not called by `All of us`. */
const calls = (s: string, name: string) => name.length > 1 && new RegExp(`${/^\w/.test(name) ? '\\b' : ''}${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${/\w$/.test(name) ? '\\b' : ''}`).test(s);
/** A rough ear for messages, in both languages: sentences that name a task are a clue, a request to somebody, or say where the sender goes next. */
function listen(m: Mind, x: Row, fresh: boolean) {
  const from = x.from as string, text = String(x.untrusted_message).normalize('NFKC').replace(/(brings this|heard about round \d):.*$|\dラウンド目の話.*$/is, ''), other = m.crew.length === 2 ? m.crew.find((c) => c.seat !== from)?.seat : undefined;
  for (const s of text.match(/[^.!?。！？\n]+/g) ?? []) {
    const ids = [...s.matchAll(/T\s?([1-7])/gi)].map((r) => `T${r[1]}`), id = ids[0], when = /round (\d)|(\d)ラウンド/i, round = Number(when.exec(s)?.slice(1).find(Boolean) ?? 0), n = Number(s.replace(/T\s?\d/gi, '').replace(when, '').match(/\d+/g)?.at(-1) ?? 0); if (!id) continue;
    const clue = round && ids[1] && n ? 'hurry' : /less|fewer|少な/i.test(s) && n ? 'less' : /\balone\b|ひとりで[も足]/i.test(s) ? 'alone' : /all of us|every(body|one)|全員/i.test(s) && n ? 'all' : null; if (clue && from === m.me) m.told.push(id);
    if (clue === 'hurry') m.hurry[id] = round; else if (clue === 'less') m.less[id] = n; else if (clue === 'all') m.all[id] = n; else if (clue === 'alone') m.alone.push(id);
    else if (fresh) { const named = /P([1-4])/.exec(s)?.[0] ?? m.crew.find((c) => c.seat !== from && calls(s, c.name.normalize('NFKC')))?.seat, who = named && named !== from ? named : other && /please|\byou\b|お願い|頼/i.test(s) ? other : from; m.going[who] = [...(m.going[who] ?? []), ...ids]; }
  }
}

export type Shares = Record<string, Record<string, number>>;
const open = (jobs: Job[]) => jobs.filter((j) => j.left > 0 && !j.after.length), fits = (c: Mate, j: Job) => (c.twice.includes(j.kind) ? 2 : 1), needs = (m: Mind, j: Job) => Math.max(1, j.left - (m.less[j.id] ?? 0));
/** One way to share out a round that everybody can arrive at alone: what has to be done comes before wishes; whoever announced a task goes there, then whoever it suits best. `safe` = rather too much on what counts than a wish. */
export function share(m: Mind, safe = false): Shares {
  const spare: Record<string, number> = {}, put: Shares = {}, soon = (j: Job) => Number((m.hurry[j.id] ?? 0) >= m.round), give = (c: Mate, j: Job, n: number) => { put[c.seat]![j.id] = (put[c.seat]![j.id] ?? 0) + n; spare[c.seat]! -= n; return n * fits(c, j); };
  for (const c of m.crew) { spare[c.seat] = m.points; put[c.seat] = {}; } const ready = open(m.jobs).sort((a, b) => Number(a.wish) - Number(b.wish) || soon(b) - soon(a) || Number(b.two) - Number(a.two) || (a.id < b.id ? -1 : 1)), counts = ready.filter((j) => !j.wish);
  for (const j of safe && counts.length ? counts : ready) {
    const goes = (c: Mate) => Number(m.going[c.seat]?.includes(j.id) ?? false), who = m.crew.filter((c) => spare[c.seat]! > 0).sort((a, b) => goes(b) - goes(a) || fits(b, j) - fits(a, j) || spare[b.seat]! - spare[a.seat]! || (a.seat < b.seat ? -1 : 1)), need = needs(m, j), gift = m.all[j.id] ?? 0; let sum = 0;
    if (gift && need > gift && who.length > 1 && who.length === m.crew.length) sum = who.reduce((n, c) => n + give(c, j, 1), gift);
    for (const c of who) if (sum < need) sum += give(c, j, Math.min(spare[c.seat]!, Math.ceil((need - sum) / fits(c, j))));
    const there = who.filter((c) => put[c.seat]![j.id]); if (!j.two || there.length !== 1 || there[0]!.role === 'builder' || m.alone.includes(j.id)) continue;
    const first = there[0]!, friend = who.find((c) => c !== first && spare[c.seat]! > 0), n = put[first.seat]![j.id]!; if (friend) { sum += give(friend, j, 1); if (n > 1 && sum - fits(first, j) >= need) give(first, j, -1); } else { spare[first.seat]! += n; delete put[first.seat]![j.id]; }
  }
  if (safe) for (const c of m.crew) { const j = counts.find((x) => m.going[c.seat]?.includes(x.id)) ?? counts.find((x) => fits(c, x) > 1) ?? counts[0]; if (j && spare[c.seat]) give(c, j, spare[c.seat]!); }
  return put;
}
/** What somebody takes who looks only at what suits them, as if nobody else were there. */
export function ownWay(m: Mind, rng: Rng): Record<string, number> {
  const c = m.crew.find((x) => x.seat === m.me)!, put: Record<string, number> = {}; let spare = m.points;
  for (const { j } of open(m.jobs).map((j) => ({ j, w: fits(c, j) + (j.wish ? -3 : 0) + rng.next() })).sort((a, b) => b.w - a.w)) { const n = Math.min(spare, Math.ceil(needs(m, j) / fits(c, j))); if (n > 0) { put[j.id] = n; spare -= n; } }
  return put;
}
/** The same mind one round later, if everything goes as shared out. */
export function later(m: Mind, put: Shares): Mind {
  const jobs = m.jobs.map((j) => ({ ...j, left: Math.max(0, j.left && needs(m, j) - m.crew.reduce((n, c) => n + (put[c.seat]?.[j.id] ?? 0) * fits(c, j), 0)) })), done = (id: string) => jobs.some((j) => j.id === id && !j.left);
  return { ...m, round: m.round + 1, points: POINTS, going: {}, jobs: jobs.map((j) => ({ ...j, after: j.after.filter((a) => !done(a)) })) };
}
