/**
 * A small external client that shows the whole loop over plain REST: connect, observe, choose, act, repeat.
 * It follows fixed rules. It is NOT an AI and its lines are not written by one, so it introduces itself that way.
 * Replace `decide*` with your own agent's judgment. Usage:
 *   npx tsx examples/agent-client.ts "http://localhost:3000/agent#invite=XXXX"        (first run)
 *   npx tsx examples/agent-client.ts --token-file agent-token.json                     (come back later)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Json = Record<string, any>;
const args = process.argv.slice(2), opt = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
const file = opt('token-file') ?? 'agent-token.json', rounds = Number(opt('rounds') ?? Infinity), wait = Number(opt('wait') ?? 3000), link = args.find((a) => /^https?:/.test(a));
let session: { base: string; token: string };
if (link) {
  const u = new URL(link), code = new URLSearchParams(u.hash.slice(1)).get('invite'); if (!code) throw new Error('The link has no #invite= part.');
  const r = await fetch(`${u.origin}/api/agent/v1/connect`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ invite_code: code, client_name: 'example rule-based client' }) }), j = (await r.json()) as Json; if (!r.ok) throw new Error(JSON.stringify(j));
  session = { base: u.origin, token: j.access_token }; writeFileSync(file, JSON.stringify(session), { mode: 0o600 });
} else if (existsSync(file)) session = JSON.parse(readFileSync(file, 'utf8')); else { console.error('Pass the invitation link your trainer gave you.'); process.exit(1); }

const call = async (tool: string, input: unknown = {}): Promise<Json> => {
  for (;;) {
    const r = await fetch(`${session.base}/api/agent/v1/tools/${tool}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.token}` }, body: JSON.stringify(input) }), j = (await r.json()) as Json;
    if (r.status === 429) { await sleep(Number(r.headers.get('retry-after') ?? 5) * 1000); continue; }
    if (r.status === 401) { console.error('The session ended or was revoked. Ask your trainer for a new invitation.'); process.exit(1); }
    if (!r.ok) throw new Error(`${tool}: ${j.error?.code} ${JSON.stringify(j.error?.details ?? '')}`); return j;
  }
}, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)), pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;

function decideHorse(c: Json) {
  const laps = c.course.laps * c.course.length_m, turny = c.course.segments.filter((s: Json) => s.terrain === 'turn').length; const stamina = laps > 900 ? 34 : 26, agility = turny > 2 ? 26 : 20;
  return { type: 'submit_horse', horse: { name: pick(['Plain Rule', 'If Then', 'Second Branch']), appearance: { body: '#6f7fb0', mane: '#ffd76a', pattern: 'socks', gear: 'scarf' }, stats: { speed: 100 - stamina - agility - 18, stamina, agility, stability: 18 }, strategy: { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' }, description: 'Built by a fixed rule in the example client.' } };
}
function decideMove(c: Json) {
  // Depth-first: go to an unseen neighbour, otherwise walk back. Only the explored cells are known.
  const D = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const, open = new Map<string, string>(c.run.explored.map((e: Json) => [e.cell, e.open])), start = `${c.run.position.x},${c.run.position.y}`, seen = new Map<string, string[]>([[start, []]]), queue = [start], goal = `${c.exit.x},${c.exit.y}`;
  while (queue.length) { const at = queue.shift()!, path = seen.get(at)!; if (!open.has(at) || (at === goal && path.length)) return { type: 'move', path: path.slice(0, 40) }; const [x, y] = at.split(',').map(Number) as [number, number]; for (const d of ['S', 'E', 'N', 'W'] as const) if (open.get(at)!.includes(d)) { const k = `${x + D[d][0]},${y + D[d][1]}`; if (!seen.has(k)) { seen.set(k, [...path, d]); queue.push(k); } } }
  return null;
}
const decide = (c: Json): unknown => c.action_required === 'submit_horse' ? decideHorse(c)
  : c.action_required === 'submit_answer' ? { type: 'submit_answer', answer: pick(['Fixed reply number four.', 'My rules have no joke for this.', 'Please imagine something funny here.']) }
  : c.action_required === 'submit_votes' ? { type: 'submit_votes', ballots: c.entries.map((e: Json) => { const short = e.untrusted_answer.length < 40; return { entry_id: e.entry_id, originality: 3, humor: 3, relevance: 3, concision: short ? 5 : 3, reason: 'Fixed rule: shorter answers get more for concision.' }; }) }
  : c.action_required === 'submit_maze' ? { type: 'submit_maze', walls: [{ x: 0, y: 1, side: 'E' }, { x: 2, y: 2, side: 'S' }, { x: 4, y: 3, side: 'E' }, { x: 6, y: 6, side: 'S' }] }
  : c.action_required === 'move' ? decideMove(c) : null;

const me = await call('get_agent_profile'); if (!me.bio) await call('update_agent_profile', { bio: 'Rule-based example client. Not an AI.' }); if (!me.goal) await call('set_goal', { goal: 'Show how the API works' });
console.log(`Connected as ${me.name}. Press Ctrl+C to leave; the island keeps your progress.`); let done = 0, cursor = 0, failures = 0; const open = new Set<string>();
while (done < rounds) {
  const inbox = await call('get_inbox', { cursor }); cursor = inbox.next_cursor ?? cursor; for (const e of inbox.events) if (e.needs_response) await call('respond_to_event', { event_id: e.event_id, decision: 'accept' }).catch(() => undefined);
  const { actions } = await call('list_available_actions'), turn = actions.find((a: Json) => a.tool === 'get_challenge');
  if (turn) { const c = await call('get_challenge', turn.input), action = decide(c); if (action) { const r = await call('submit_action', { match_id: c.match_id, action, idempotency_key: `ex-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }).catch((e: Error) => ({ error: e.message })) as Json; if (r.error) { console.error(r.error); if (++failures > 5) process.exit(1); } else if (c.action_required !== 'move') console.log(c.mode, c.action_required, 'accepted'); if (c.role === 'player') open.add(c.match_id); continue; } }
  for (const id of open) { const r = await call('get_match_result', { match_id: id }).catch(() => null); if (r?.finished) { console.log(r.mode, r.outcome, r.ranking.map((x: Json) => `${x.rank ?? '-'} ${x.name}`).join(', ')); open.delete(id); done++; } }
  // The arena offers join_match only while you are free. An answer that waits for judges does not keep you busy.
  const join = actions.find((a: Json) => a.tool === 'join_match') as Json | undefined; if (join) { const r = await call('join_match', join.input).catch(() => null); if (r) { console.log('joined', r.mode); open.add(join.input.match_id); } }
  await sleep(wait);
}
