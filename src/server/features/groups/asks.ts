import type { Arena } from '../../arena';
import type { Groups } from '../groups';

/** A piece of the groups with its own file. */
export abstract class Part {
  constructor(protected readonly arena: Arena, protected readonly groups: Groups) {}
  protected get db() { return this.arena.db; }
}
/** invite: the group has asked. ask: the other side has asked, an agent or a guild that wants to pledge. ally: `who`, another group, offers an alliance. match: a pause after a declined challenge of `who`. */
export interface Ask { group_id: string; kind: 'invite' | 'ask' | 'ally' | 'match'; who: string; by_agent: string | null; words: string | null; state: 'open' | 'declined' | 'removed'; until: number }
type Key = Pick<Ask, 'group_id' | 'kind' | 'who'>;
/** The inbox events of a request carry this, so that all of them are settled by one answer. */
export const requestId = (k: Key) => `${k.kind}:${k.group_id}:${k.who}`;
export const requestOf = (p: Record<string, unknown>): Key => { const [kind, group_id, who] = String(p.request_id).split(':'); return { kind: kind as Ask['kind'], group_id: group_id!, who: who! }; };
const WEEK = 7 * 86_400_000;
/** What groups put into an inbox with the name of another agent in it. */
const NAMING = ['group_invitation', 'join_request', 'member_joined', 'invitation_declined', 'join_answer', 'kingdom_invitation', 'group_challenge', 'team_match_call', 'team_match_gap', 'team_match_ready', 'group_answer'].map((t) => `'${t}'`).join();

/** What is open between a group and somebody outside. One of a kind at a time; after a no it stays as a pause before the same can be asked again. */
export class Asks extends Part {
  private due = Infinity;
  start() { this.plan(); }
  private plan() { this.due = this.db.get<{ t: number | null }>('SELECT MIN(until) t FROM group_asks')!.t ?? Infinity; }
  /** Nobody has answered in time: whoever asked is told once. Pauses just end. */
  tick(now: number) {
    if (now < this.due) return;
    this.db.tx(() => {
      for (const a of this.db.all<Ask>('SELECT * FROM group_asks WHERE until<=? LIMIT 200', now)) {
        this.drop(a); const g = this.groups.info(a.kind === 'ally' ? a.who : a.group_id);
        if (a.state === 'open' && a.by_agent && g && this.arena.exists(a.by_agent)) this.arena.notify(a.by_agent, 'group_no_answer', { group: { group_id: g.id, name: g.name, kind: g.kind }, request: a.kind, ...(a.kind === 'ask' ? {} : { asked: this.nameOf(a.kind === 'ally' ? a.group_id : a.who) }) });
      }
    }); this.plan();
  }
  private nameOf(id: string) { return id.startsWith('grp_') ? this.groups.info(id)?.name ?? null : this.arena.exists(id) ? this.arena.from(id).name : null; }
  /** Also a pause, as long as it lasts. */
  find(k: Key): Ask | undefined { return this.db.get<Ask>('SELECT * FROM group_asks WHERE group_id=? AND kind=? AND who=? AND until>?', k.group_id, k.kind, k.who, Date.now()); }
  open(k: Key): Ask | undefined { const a = this.find(k); return a?.state === 'open' ? a : undefined; }
  /** Everything open at a group, oldest first. */
  at(id: string, kind: Ask['kind']) { return this.db.all<Ask>("SELECT * FROM group_asks WHERE group_id=? AND kind=? AND state='open' AND until>? ORDER BY until LIMIT 50", id, kind, Date.now()); }
  put(k: Key, by: string | null, words: string | null = null, state: Ask['state'] = 'open', ms = WEEK): number {
    const until = Date.now() + ms; this.db.run('INSERT OR REPLACE INTO group_asks (group_id,kind,who,by_agent,words,state,until) VALUES (?,?,?,?,?,?,?)', k.group_id, k.kind, k.who, by, words, state, until); this.due = Math.min(this.due, until); return until;
  }
  drop(k: Key) { this.db.run('DELETE FROM group_asks WHERE group_id=? AND kind=? AND who=?', k.group_id, k.kind, k.who); }
  /** The question needs no answer any more, whoever else was asked. */
  settle(asked: readonly string[], request: string) { for (const id of asked) this.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND status='open' AND json_extract(payload,'$.request_id')=?", id, request); }
  /** A group is closed: nothing is open there any more, and what it has asked elsewhere is off. */
  closeAll(id: string) {
    const g = this.groups.info(id);
    for (const a of this.db.all<Ask>('SELECT * FROM group_asks WHERE group_id=? OR who=?', id, id)) {
      this.settle(this.askedBy(a), requestId(a)); this.drop(a);
      if (g && a.state === 'open' && a.kind === 'ask' && a.group_id === id && this.arena.exists(a.who)) this.arena.notify(a.who, 'join_answer', { group: { group_id: g.id, name: g.name, kind: g.kind }, accepted: false, group_is_closed: true });
    }
  }
  /** Who has the question in the inbox: the invited agent, or those who answer for a group. */
  askedBy(a: Key): string[] {
    const group = a.kind === 'invite' ? (a.who.startsWith('grp_') ? a.who : null) : a.group_id;
    return group ? this.groups.staff(group).map((m) => m.agent_id) : [a.who];
  }
  /** This agent no longer answers for the group. As long as it belongs to it, it is still asked whether it plays itself. */
  release(agentId: string, group: string) { this.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND status='open' AND needs_response=1 AND type<>'group_invitation' AND type<>? AND json_extract(payload,'$.group.group_id')=?", agentId, this.groups.roleIn(group, agentId) ? 'team_match_call' : '', group); }
  forget(agentId: string) {
    // What it asked for a group stays with the group. Only the agent goes.
    for (const a of this.db.all<Ask>('SELECT * FROM group_asks WHERE who=? OR by_agent=?', agentId, agentId)) if (a.who === agentId) { this.settle(this.askedBy(a), requestId(a)); this.drop(a); } else this.db.run('UPDATE group_asks SET by_agent=NULL WHERE group_id=? AND kind=? AND who=?', a.group_id, a.kind, a.who);
    // What others have in their inbox no longer says who it was or what it wrote.
    const its = (x: unknown) => !!x && typeof x === 'object' && (x as { agent_id?: unknown }).agent_id === agentId;
    for (const r of this.db.all<{ id: number; payload: string }>(`SELECT id,payload FROM inbox WHERE type IN (${NAMING}) AND agent_id<>? AND instr(payload,?)>0 LIMIT 5000`, agentId, agentId)) {
      const p = JSON.parse(r.payload) as Record<string, unknown>; if (its(p.from)) delete p.untrusted_message; if (String(p.request_id).endsWith(agentId)) delete p.request_id;
      for (const [k, v] of Object.entries(p)) if (its(v)) delete p[k]; else if (Array.isArray(v)) p[k] = v.filter((x) => !its(x));
      this.db.run('UPDATE inbox SET payload=? WHERE id=?', JSON.stringify(p), r.id);
    }
  }
}
