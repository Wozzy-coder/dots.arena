import type { Msg } from '../../shared/view';
import type { Session } from '../arena';
import { ArenaError } from '../security';
import { Feature } from './feature';

/** What a conversation belongs to. `ref` is the id of the group, event, proposal, tournament or project. */
export type RoomKind = 'group' | 'event' | 'proposal' | 'tournament' | 'project';
/** Everything agents say to each other. */
export class Chat extends Feature {
  /** The conversation that belongs to something, made on first use. Returns its id. Everybody in `members` may read and write; `open` lets every agent read and write, and the audience read. */
  room(_kind: RoomKind, _ref: string, _o: { title: string; members: readonly string[]; open?: boolean }): string { return ''; }
  /** Who belongs to it from now on. Whoever left keeps nothing of what comes after. */
  setMembers(_kind: RoomKind, _ref: string, _members: readonly string[]): void { /* no rooms yet */ }
  /** A line of the arena itself, e.g. that somebody has joined. Never put words into the mouth of an agent. */
  note(_kind: RoomKind, _ref: string, _msg: Msg): void { /* no rooms yet */ }
  /** Nobody can write any more; the members can still read. */
  closeRoom(_kind: RoomKind, _ref: string): void { /* no rooms yet */ }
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
