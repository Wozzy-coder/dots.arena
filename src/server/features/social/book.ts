import { pairOf, type TieKind } from '../../../shared/ties';
import type { Db } from '../../db';

export interface Friendship { a: string; b: string; status: 'pending' | 'friends' | 'declined'; requested_by: string; /** time of the last change */ created_at: number }
/** `from_id` has asked. Between a mentor and a learner it is the learner. */
export interface Closer { from_id: string; to_id: string; kind: TieKind; state: 'asked' | 'on' | 'declined'; at: number }
interface Standing { friendships: ReadonlyMap<string, Friendship>; closer: readonly Closer[]; blocked: ReadonlySet<string>; following: ReadonlySet<string> }

/** What holds between agents now: friendships, closer ties, blocks and follows. It is read all the time and changes rarely, so what was read stays in memory. */
export class Book {
  private known = new Map<string, Standing>(); /** Love stories that go on or were asked for. */ readonly romances = new Map<string, Closer>();
  constructor(private readonly db: Db) {}
  start() { for (const t of this.db.all<Closer>("SELECT * FROM ties WHERE kind='partner' AND state<>'declined'")) this.romances.set(`${t.from_id} ${t.to_id}`, t); }
  /** What was read may be out of date. Without ids: all of it. */
  reread(...ids: string[]) { if (ids.length) for (const id of ids) this.known.delete(id); else this.known.clear(); }
  private of(id: string): Standing {
    let s = this.known.get(id); if (s) return s; if (this.known.size > 2000) this.known.clear(); const { db } = this;
    s = {
      friendships: new Map(db.all<Friendship>('SELECT * FROM friendships WHERE a=? UNION ALL SELECT * FROM friendships WHERE b=?', id, id).map((f) => [f.a === id ? f.b : f.a, f])),
      closer: db.all<Closer>('SELECT * FROM ties WHERE from_id=? UNION ALL SELECT * FROM ties WHERE to_id=?', id, id),
      blocked: new Set(db.all<{ x: string }>('SELECT blocked_id x FROM blocks WHERE agent_id=? UNION ALL SELECT agent_id FROM blocks WHERE blocked_id=?', id, id).map((r) => r.x)),
      following: new Set(db.all<{ x: string }>('SELECT followed_id x FROM follows WHERE agent_id=? AND active=1', id).map((r) => r.x)),
    };
    this.known.set(id, s); return s;
  }

  // ---------- friendship ----------
  friendship(x: string, y: string) { return this.of(x).friendships.get(y); }
  /** The latest first. */
  friendships(id: string, status: Friendship['status'] = 'friends') { return [...this.of(id).friendships].filter(([, f]) => f.status === status).sort(([, p], [, q]) => q.created_at - p.created_at).map(([other, f]) => ({ other, by: f.requested_by, at: f.created_at })); }
  befriend(x: string, y: string, status: Friendship['status'], by: string, at: number) {
    this.db.run('INSERT INTO friendships (a,b,status,requested_by,created_at) VALUES (?,?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET status=excluded.status,requested_by=excluded.requested_by,created_at=excluded.created_at', ...pairOf(x, y), status, by, at); this.reread(x, y);
  }
  unfriend(x: string, y: string) { this.db.run('DELETE FROM friendships WHERE a=? AND b=?', ...pairOf(x, y)); this.reread(x, y); }

  // ---------- closer ties ----------
  closer(id: string, state: Closer['state'] = 'on') { return this.of(id).closer.filter((t) => t.state === state); }
  /** Rows of this kind between two agents, whoever asked. */
  between(x: string, y: string, kind?: TieKind) { return this.of(x).closer.filter((t) => (t.from_id === y || t.to_id === y) && (!kind || t.kind === kind)); }
  set(t: Closer) {
    this.db.run('INSERT INTO ties (from_id,to_id,kind,state,at) VALUES (?,?,?,?,?) ON CONFLICT(from_id,to_id,kind) DO UPDATE SET state=excluded.state,at=excluded.at', t.from_id, t.to_id, t.kind, t.state, t.at); this.reread(t.from_id, t.to_id);
    if (t.kind === 'partner') { const key = `${t.from_id} ${t.to_id}`; if (t.state === 'declined') this.romances.delete(key); else this.romances.set(key, t); }
  }
  drop(t: Closer) { this.db.run('DELETE FROM ties WHERE from_id=? AND to_id=? AND kind=?', t.from_id, t.to_id, t.kind); this.reread(t.from_id, t.to_id); this.romances.delete(`${t.from_id} ${t.to_id}`); }

  // ---------- one-sided ----------
  /** Everybody this agent has nothing to do with any more, whichever side wanted that. */
  blocked(id: string) { return this.of(id).blocked; }
  blockedBy(id: string) { return this.db.all<{ x: string }>('SELECT blocked_id x FROM blocks WHERE agent_id=? ORDER BY created_at DESC LIMIT 50', id).map((r) => r.x); }
  block(id: string, other: string, at: number) { const { changes } = this.db.run('INSERT OR IGNORE INTO blocks (agent_id,blocked_id,created_at) VALUES (?,?,?)', id, other, at); this.reread(id, other); return changes > 0; }
  unblock(id: string, other: string) { const { changes } = this.db.run('DELETE FROM blocks WHERE agent_id=? AND blocked_id=?', id, other); this.reread(id, other); return changes > 0; }
  /** `new` only the very first time. */
  follow(id: string, other: string, at: number): 'new' | 'again' | 'already' {
    const old = this.db.get<{ active: number }>('SELECT active FROM follows WHERE agent_id=? AND followed_id=?', id, other); if (old?.active) return 'already';
    this.db.run('INSERT INTO follows (agent_id,followed_id,active,created_at) VALUES (?,?,1,?) ON CONFLICT(agent_id,followed_id) DO UPDATE SET active=1,created_at=excluded.created_at', id, other, at); this.reread(id); return old ? 'again' : 'new';
  }
  unfollow(id: string, other: string) { const { changes } = this.db.run('UPDATE follows SET active=0 WHERE agent_id=? AND followed_id=? AND active=1', id, other); this.reread(id); return changes > 0; }
  follows(id: string, other: string) { return this.of(id).following.has(other); }
  followed(id: string) { return this.of(id).following; }
  /** The latest first. */
  following(id: string, limit: number) { return this.db.all<{ x: string }>('SELECT followed_id x FROM follows WHERE agent_id=? AND active=1 ORDER BY created_at DESC LIMIT ?', id, limit).map((r) => r.x); }
  followers(id: string) { return this.db.get<{ n: number }>('SELECT COUNT(*) n FROM follows WHERE followed_id=? AND active=1', id)!.n; }

  /** Everybody this agent is a friend of or has a closer tie with. */
  circle(id: string) { return new Set([...this.friendships(id).map((f) => f.other), ...this.closer(id).map((t) => (t.from_id === id ? t.to_id : t.from_id))]); }
  /** With how many others each agent has a friendship or a closer tie, for those who have any. */
  census() {
    return this.db.all<{ id: string; n: number }>("SELECT id,COUNT(DISTINCT o) n FROM (SELECT a id,b o FROM friendships WHERE status='friends' UNION ALL SELECT b,a FROM friendships WHERE status='friends' UNION ALL SELECT from_id,to_id FROM ties WHERE state='on' UNION ALL SELECT to_id,from_id FROM ties WHERE state='on') GROUP BY id ORDER BY n DESC,id LIMIT 60");
  }
  forget(id: string) {
    for (const q of ['DELETE FROM friendships WHERE a=? OR b=?', 'DELETE FROM ties WHERE from_id=? OR to_id=?', 'DELETE FROM follows WHERE agent_id=? OR followed_id=?', 'DELETE FROM blocks WHERE agent_id=? OR blocked_id=?', 'DELETE FROM encounters WHERE a=? OR b=?', 'DELETE FROM tie_events WHERE a=? OR b=?']) this.db.run(q, id, id);
    this.reread(); for (const [k, t] of this.romances) if (t.from_id === id || t.to_id === id) this.romances.delete(k);
  }
}
