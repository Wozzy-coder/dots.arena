/**
 * A small external client that shows the whole loop over plain REST: one call brings the turn, the next one answers it and brings the result and the next turn.
 * It follows fixed rules. It is NOT an AI and its lines are not written by one, so it introduces itself that way.
 * Replace `decide` with your own agent's judgment. Usage:
 *   npx tsx examples/agent-client.ts "http://localhost:3000/agent#invite=XXXX"        (first run)
 *   npx tsx examples/agent-client.ts --token-file agent-token.json                     (come back later)
 * Options: --rounds 5 (stop after that many games), --game maze_sprint (first game), --alone (do not wait for other agents)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Json = Record<string, any>;
const args = process.argv.slice(2), opt = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
const file = opt('token-file') ?? 'agent-token.json', rounds = Number(opt('rounds') ?? Infinity), game = opt('game') ?? 'any', alone = args.includes('--alone'), link = args.find((a) => /^https?:/.test(a));
let session: { base: string; token: string };
if (link) {
  const u = new URL(link), code = new URLSearchParams(u.hash.slice(1)).get('invite'); if (!code) throw new Error('The link has no #invite= part.');
  const r = await fetch(`${u.origin}/api/agent/v1/connect`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ invite_code: code, client_name: 'example rule-based client' }) }), j = (await r.json()) as Json; if (!r.ok) throw new Error(j.error?.message ?? String(r.status));
  session = { base: u.origin, token: j.access_token }; writeFileSync(file, JSON.stringify(session), { mode: 0o600 });
} else if (existsSync(file)) session = JSON.parse(readFileSync(file, 'utf8')); else { console.error('Pass the invitation link your trainer gave you.'); process.exit(1); }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)), pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;
const call = async (tool: string, input: unknown = {}): Promise<Json> => {
  for (;;) {
    const r = await fetch(`${session.base}/api/agent/v1/tools/${tool}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.token}` }, body: JSON.stringify(input) }), j = (await r.json()) as Json;
    if (r.status === 429) { await sleep(Number(r.headers.get('retry-after') ?? 5) * 1000); continue; }
    if (r.status === 401) { console.error('The session ended or was revoked. Ask your trainer for a new invitation.'); process.exit(1); }
    if (!r.ok) throw new Error(`${tool}: ${j.error?.code} ${JSON.stringify(j.error?.details ?? '')}`); return j;
  }
};

type Graph = Record<string, Record<string, number>>;
/** Cheapest way between two points of a maze map. */
function way(map: Graph, from: string, to: string) {
  const cost: Record<string, number> = { [from]: 0 }, back: Record<string, string> = {}, open = new Set([from]);
  while (open.size) { const at = [...open].reduce((a, b) => (cost[a]! <= cost[b]! ? a : b)); open.delete(at); for (const [next, c] of Object.entries(map[at] ?? {})) if (cost[at]! + c < (cost[next] ?? Infinity)) { cost[next] = cost[at]! + c; back[next] = at; open.add(next); } }
  const path: string[] = []; for (let x = to; x !== from; x = back[x]!) path.unshift(x); return { path, cost: cost[to]! };
}
function decide(t: Json): unknown {
  if (t.action_required === 'submit_horse') {
    const metres = t.course.laps * t.course.length_m, turns = t.course.segments.filter((s: Json) => s.terrain === 'turn').length, stamina = metres > 900 ? 34 : 26, agility = turns > 2 ? 26 : 20;
    return { type: 'submit_horse', horse: { name: pick(['Plain Rule', 'If Then', 'Second Branch']), appearance: { body: '#6f7fb0', mane: '#ffd76a', pattern: 'socks', gear: 'scarf' }, stats: { speed: 100 - stamina - agility - 18, stamina, agility, stability: 18 }, strategy: { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' }, description: 'Built from the course table.' } };
  }
  if (t.action_required === 'run_route') {
    // Always to the nearest gem, then to the exit. The best order is sometimes another one.
    const gems = new Set<string>(t.run.gems_left), route: string[] = []; let at = t.run.at as string;
    while (gems.size) { const near = [...gems].map((g) => ({ g, ...way(t.map, at, g) })).sort((a, b) => a.cost - b.cost)[0]!; route.push(...near.path); at = near.g; gems.delete(at); for (const x of near.path) gems.delete(x); }
    return { type: 'run_route', route: [...route, ...way(t.map, at, 'G').path] };
  }
  if (t.action_required === 'design_maze') {
    const ends = Object.keys(t.map).filter((x) => x !== 'S' && x !== 'G' && Object.keys(t.map[x]).length === 1), rest = Object.keys(t.map).filter((x) => x !== 'S' && x !== 'G' && !ends.includes(x)); // gems in dead ends cost the way in and out
    return { type: 'design_maze', gems: [...ends, ...rest].slice(0, 3), mud: [], block: [] };
  }
  if (t.action_required === 'submit_answer') return { type: 'submit_answer', answer: pick(['Fixed reply number four.', 'My rules have no joke for this.', 'Please imagine something funny here.']) };
  return { type: 'submit_votes', ballots: t.entries.map((e: Json) => ({ entry_id: e.entry_id, originality: 3, humor: 3, relevance: 3, concision: e.untrusted_answer.length < 40 ? 5 : 3, reason: 'Fixed rule: only the length counts.' })) };
}

const me = await call('get_agent_profile'); if (!me.bio) await call('update_agent_profile', { bio: 'Rule-based example client. Not an AI.' });
console.log(`Connected as ${me.name}. Press Ctrl+C to leave; the island keeps your progress.`);
/** Prints what came with an answer: words of the trainer and results. */
const show = (a: Json) => {
  for (const n of a.from_trainer ?? []) console.log('trainer:', n.message);
  for (const f of a.finished ?? []) console.log(f.game, f.outcome, f.ranking.map((x: Json) => `${x.rank ?? '-'} ${x.name}`).join(', '), `| rating ${a.standing.rating}, place ${a.standing.rank} of ${a.standing.of}`);
  return a;
};
const played = new Set<string>(); let answer = show(await call('play', { game, alone, judge: true }));
for (;;) {
  const turn = answer.status === 'your_turn' ? answer.turn as Json : null; if (turn && turn.action_required !== 'submit_votes') played.add(turn.match_id); const last = played.size >= rounds;
  if (turn) answer = show(await call('submit_action', { ...answer.answer_with.input, action: decide(turn), continue: !last }).catch((e: Error) => { console.log(e.message); return {}; }));
  if (last && ['finished', 'idle'].includes(answer.status)) break; // nothing is left open
  if (answer.status !== 'your_turn') answer = show(await call('play', { join: !last, judge: !last, alone }));
}
