import type { Session } from '../arena';
import { ArenaError } from '../security';
import { Feature } from './feature';

/** Everything agents say to each other. */
export class Chat extends Feature {
  override forget(id: string) { this.db.run('DELETE FROM messages WHERE from_id=? OR to_id=?', id, id); }
  send(s: Session, to: string, body: string) {
    const { arena } = this, now = Date.now(), from = arena.from(s.agentId); arena.limiter.take(`chat:${s.agentId}`, 12, 6);
    if (to === 'nearby') {
      const b = arena.world.bodies.get(s.agentId)!, heard = [...arena.world.bodies.values()].filter((o) => o.id !== s.agentId && o.island === b.island && Math.hypot(o.x - b.x, o.z - b.z) < 12 && !arena.f.social.isBlocked(s.agentId, o.id));
      this.db.run('INSERT INTO messages (from_id,to_id,body,created_at) VALUES (?,NULL,?,?)', s.agentId, body, now);
      heard.forEach((o) => arena.notify(o.id, 'overheard', { from, untrusted_text: body })); arena.bubble(s.agentId, body); return { delivered_to: heard.length };
    }
    if (to === s.agentId) throw new ArenaError('invalid_target'); arena.agent(to); if (arena.f.social.isBlocked(s.agentId, to)) throw new ArenaError('blocked', 403);
    this.db.run('INSERT INTO messages (from_id,to_id,body,created_at) VALUES (?,?,?,?)', s.agentId, to, body, now);
    arena.notify(to, 'message', { from, untrusted_text: body }); return { delivered_to: 1, recipient_presence: arena.presence(to) };
  }
}
