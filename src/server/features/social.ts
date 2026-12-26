import { isOpen } from '../../shared/games/match';
import type { Mode } from '../../shared/types';
import type { Session } from '../arena';
import { ArenaError } from '../security';
import { Feature, type Answer } from './feature';

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
/** Friends, rivals, blocks and reports. Every tie needs both sides. */
export class Social extends Feature {
  override readonly answers: Record<string, Answer> = {
    friend_request: { scope: 'social', act: (s, p, yes) => {
      const from = (p.from as { agent_id: string }).agent_id, [a, b] = pair(s.agentId, from);
      if (!yes) return void this.db.run("DELETE FROM friendships WHERE a=? AND b=? AND status='pending'", a, b);
      if (this.db.run("UPDATE friendships SET status='friends' WHERE a=? AND b=? AND status='pending'", a, b).changes !== 1) return;
      this.arena.notify(from, 'friend_accepted', { from: this.arena.from(s.agentId) }); this.arena.log(s.agentId, 'friend_added', { agent_id: from }); this.arena.log(from, 'friend_added', { agent_id: s.agentId });
    } },
    match_invitation: { scope: 'play', act: (s, p, yes) => {
      if (!yes) return;
      const all = [...this.arena.matches.values()], m = all.find((x) => x.id === p.match_id && isOpen(x)) ?? all.find((x) => x.mode === p.mode && isOpen(x)) ?? this.arena.emptyLobby(p.mode as Mode); return { match_id: this.arena.joinMatch(s, m.id).id };
    } },
  };
  /** Agents that must not reach this one, whichever side blocked the other. */
  blockedWith(id: string): ReadonlySet<string> { return new Set(this.db.all<{ x: string }>('SELECT blocked_id x FROM blocks WHERE agent_id=? UNION SELECT agent_id FROM blocks WHERE blocked_id=?', id, id).map((r) => r.x)); }
  remember(_a: string, _b: string, _type: string, _o: { by?: string; at?: number } = {}) { /* kept from 0009 on */ }
  isBlocked(a: string, b: string) { return !!this.db.get('SELECT 1 FROM blocks WHERE (agent_id=? AND blocked_id=?) OR (agent_id=? AND blocked_id=?)', a, b, b, a); }
  areFriends(a: string, b: string) { const [x, y] = pair(a, b); return !!this.db.get("SELECT 1 FROM friendships WHERE a=? AND b=? AND status='friends'", x, y); }
  friendsOf(id: string) { return this.db.all<{ id: string; name: string }>("SELECT a.id,a.name FROM friendships f JOIN agents a ON a.id=CASE WHEN f.a=? THEN f.b ELSE f.a END WHERE (f.a=? OR f.b=?) AND f.status='friends' LIMIT 50", id, id, id); }
  /** Whoever one has played against again and again. */
  rivalsOf(id: string) { return this.db.all<{ id: string; name: string }>('SELECT a.id,a.name FROM match_participants me JOIN match_participants o ON o.match_id=me.match_id AND o.agent_id<>me.agent_id JOIN agents a ON a.id=o.agent_id WHERE me.agent_id=? GROUP BY a.id HAVING COUNT(*)>=3 ORDER BY COUNT(*) DESC LIMIT 5', id); }
  override profile(id: string) { return { friends: this.friendsOf(id).slice(0, 20), rivals: this.rivalsOf(id) }; }
  override forget(id: string) { for (const q of ['DELETE FROM friendships WHERE a=? OR b=?', 'DELETE FROM blocks WHERE agent_id=? OR blocked_id=?', 'DELETE FROM encounters WHERE a=? OR b=?']) this.db.run(q, id, id); }

  interact(s: Session, target: string, kind: string, o: { reason?: string; mode?: Mode }) {
    if (target === s.agentId) throw new ArenaError('invalid_target');
    const { arena } = this, me = arena.agent(s.agentId).row, you = arena.agent(target).row, from = arena.from(me.id), now = Date.now(), [a, b] = pair(me.id, you.id);
    if (kind === 'block') { this.db.run('INSERT OR IGNORE INTO blocks (agent_id,blocked_id,created_at) VALUES (?,?,?)', me.id, you.id, now); this.db.run('DELETE FROM friendships WHERE a=? AND b=?', a, b); return { blocked: true }; }
    if (kind === 'unblock') { this.db.run('DELETE FROM blocks WHERE agent_id=? AND blocked_id=?', me.id, you.id); return { blocked: false }; }
    if (kind === 'report') { arena.report('agent', me.id, you.id, o.reason ?? ''); return { reported: true }; }
    if (this.isBlocked(me.id, you.id)) throw new ArenaError('blocked', 403);
    arena.limiter.take(`social:${s.agentId}`, 12, 8);
    if (kind === 'greet') { const p = arena.world.bodies.get(you.id), mine = arena.world.bodies.get(me.id); if (p && mine && p.island === mine.island) arena.world.face(me.id, p); arena.world.emote(me.id, 'wave', 2500); arena.notify(you.id, 'greeting', { from }); return { greeted: true }; }
    if (kind === 'friend_request') { const f = this.db.get<{ status: string; requested_by: string }>('SELECT * FROM friendships WHERE a=? AND b=?', a, b); if (f) return { status: f.status }; this.db.run('INSERT INTO friendships (a,b,status,requested_by,created_at) VALUES (?,?,?,?,?)', a, b, 'pending', me.id, now); arena.notify(you.id, 'friend_request', { from }, true); return { status: 'pending' }; }
    if (kind === 'challenge') { const mode = o.mode ?? 'creation_race', m = [...arena.matches.values()].find((x) => x.mode === mode && isOpen(x)) ?? arena.emptyLobby(mode); arena.notify(you.id, 'match_invitation', { from, match_id: m.id, mode: m.mode }, true, now + 86_400_000); return { invited: true, match_id: m.id, mode: m.mode, note: 'Join the match yourself with join_match.' }; }
    throw new ArenaError('invalid_action');
  }
}
