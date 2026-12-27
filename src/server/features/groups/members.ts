import { PRICES } from '../../../shared/economy';
import { GROUP_LIMITS, type Entry } from '../../../shared/groups';
import { SIGNS, type EmblemLook, type GroupKind, type Role, type Rule } from '../../../shared/society';
import type { Session } from '../../arena';
import type { Scope } from '../../scopes';
import { ArenaError, newId } from '../../security';
import type { Answer } from '../feature';
import type { GroupRow } from '../groups';
import { Part, requestId, requestOf } from './asks';
import { above } from './powers';

export interface Look { motto?: string; sign?: EmblemLook['sign']; color?: string; color2?: string }
export interface Founding extends Look { name: string; entry?: Entry; rule?: Rule; goal?: string }
export interface Change extends Look { entry?: Entry; leader_name?: string; officer_name?: string; member_name?: string }
export type NewRole = 'officer' | 'member' | 'remove';

const DAY = 86_400_000, OPEN_INVITATIONS = 20;
export const isGroup = (id: string) => id.startsWith('grp_');
export const allowed = (s: Session, needed: Scope) => { if (!s.scopes.includes(needed)) throw new ArenaError('scope_missing', 403, { needed }); };
export const brief = (g: { id: string; name: string; kind: GroupKind }) => ({ group_id: g.id, name: g.name, kind: g.kind });
/** Two names are the same when they look the same: width, case, spaces and signs do not count. */
const nameKey = (name: string) => { const low = name.normalize('NFKC').toLowerCase(); return low.replace(/[^\p{L}\p{N}]+/gu, '') || low; };
/** How far apart two colours are, 0..441. */
const apart = (a: string, b: string) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
const VISIBLE = 90;

/** Founding, joining, leaving and roles. */
export class Members extends Part {
  readonly answers: Record<string, Answer> = {
    group_invitation: { scope: 'community', act: (s, p, yes) => { const k = requestOf(p); if (!this.groups.asks.open(k)) throw new ArenaError('nothing_to_answer', 404); return yes ? this.join(s, k.group_id) : this.refuse(s.agentId, k.group_id); } },
    join_request: { scope: 'community', act: (s, p, yes) => { const k = requestOf(p); return this.answer(s.agentId, k.group_id, k.who, yes); } },
  };
  private look(w: Look, old: EmblemLook): EmblemLook {
    const e = { sign: w.sign ?? old.sign, a: w.color ?? old.a, b: w.color2 ?? old.b }; if (apart(e.a, e.b) >= VISIBLE) return e;
    if (w.color && w.color2) throw new ArenaError('invalid_input', 422, { color2: 'Too close to color: nobody could see the sign.' });
    // Only one of the two was chosen, so the other one gives way.
    const free = w.color2 ? 'a' : 'b', fixed = w.color2 ? e.b : e.a; return { ...e, [free]: apart(fixed, '#ffffff') > apart(fixed, '#2b2d4f') ? '#ffffff' : '#2b2d4f' };
  }
  /** There is a limit to how many groups of a kind one agent can be in. */
  private mayAdd(agentId: string, kind: GroupKind) {
    const { each } = GROUP_LIMITS[kind], mine = this.db.all<{ id: string; name: string; kind: GroupKind }>('SELECT g.id,g.name,g.kind FROM group_members m JOIN groups g ON g.id=m.group_id WHERE m.agent_id=? AND g.kind=? AND g.closed_at IS NULL', agentId, kind);
    if (mine.length >= each) throw new ArenaError('group_limit', 409, { kind, limit: each, already_in: mine.map(brief) });
  }
  /** Whether this agent can become a member now, whoever wants it. In a team everybody meets everybody; in larger groups a block counts when it is between the newcomer and those who lead. */
  private mayEnter(g: GroupRow, who: string) {
    this.mayAdd(who, g.kind); const { members } = GROUP_LIMITS[g.kind]; if (this.groups.size(g.id) >= members) throw new ArenaError('is_full', 409, { members });
    if (this.db.get(`SELECT 1 FROM group_members m JOIN blocks b ON (b.agent_id=m.agent_id AND b.blocked_id=?) OR (b.agent_id=? AND b.blocked_id=m.agent_id) WHERE m.group_id=? ${g.kind === 'team' ? '' : "AND m.role<>'member'"} LIMIT 1`, who, who, g.id)) throw new ArenaError('blocked', 403);
  }

  found(s: Session, kind: GroupKind, w: Founding) {
    const { arena, db, groups } = this, me = s.agentId, key = nameKey(w.name), price = kind === 'team' ? 0 : PRICES[kind], now = Date.now(), { avatar, row } = arena.agent(me);
    const same = db.get<{ id: string; founder: string | null }>('SELECT id,founder FROM groups WHERE kind=? AND name_key=? AND closed_at IS NULL', kind, key);
    // The same call twice.
    if (same?.founder === me && groups.ownRole(same.id, me)) return { id: same.id, paid: 0 };
    if (same || key.includes('dotsarena')) throw new ArenaError('name_taken', 409); if (price) allowed(s, 'economy'); this.mayAdd(me, kind);
    const id = newId('grp'), emblem = this.look(w, { sign: SIGNS[0], a: avatar.color, b: avatar.accent });
    db.tx(() => {
      if (price) arena.f.economy.charge(me, price, `${kind}_founding`, id, w.name);
      db.run('INSERT INTO groups (id,kind,name,name_key,motto,emblem,founder,entry,rule,goal,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, kind, w.name, key, w.motto ?? '', JSON.stringify(emblem), me, w.entry ?? 'ask', w.rule ?? 'leader', w.goal || null, now);
      db.run('INSERT INTO group_members (group_id,agent_id,role,joined_at) VALUES (?,?,?,?)', id, me, 'leader', now);
      arena.f.chat.room('group', id, { title: w.name, members: [me] }); groups.chronicle(id, 'founded', {}, me); arena.log(me, 'group_founded', { group: w.name });
    });
    arena.refresh(me); arena.say({ kind: 'social', msg: { key: 'feed.group_founded', params: { name: row.name, group: w.name, kind: { key: `groups.kind.${kind}` } } }, agentIds: [me] });
    if (kind === 'guild') arena.achieve(me, 'guild_member', id); if (price) arena.achieve(me, 'founder', id);
    return { id, paid: price };
  }
  update(agentId: string, id: string, w: Change): string[] {
    const g = this.groups.need(agentId, id, 'look'), old = JSON.parse(g.emblem) as EmblemLook, titles = JSON.parse(g.titles) as Partial<Record<Role, string>>;
    for (const role of ['leader', 'officer', 'member'] as const) { const n = w[`${role}_name`]; if (n) titles[role] = n; else if (n === '') delete titles[role]; }
    const next = { motto: w.motto ?? g.motto, emblem: JSON.stringify(w.sign || w.color || w.color2 ? this.look(w, old) : old), entry: w.entry ?? g.entry, titles: JSON.stringify(titles) }, changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== g[k]);
    if (changed.length) { this.db.run('UPDATE groups SET motto=?,emblem=?,entry=?,titles=? WHERE id=?', next.motto, next.emblem, next.entry, next.titles, id); this.groups.pages.changed(); }
    return changed.map((k) => (k === 'titles' ? 'role_names' : k));
  }

  // ---------- coming ----------
  join(s: Session, id: string, words?: string): Record<string, unknown> {
    const { arena, groups } = this, { asks } = groups, me = s.agentId, g = groups.row(id); if (groups.ownRole(id, me)) return this.inside(g, 'member');
    arena.limiter.take(`group:${me}`, 12, 8);
    const invited = asks.open({ group_id: id, kind: 'invite', who: me }), key = { group_id: id, kind: 'ask' as const, who: me }, before = asks.find(key); this.mayEnter(g, me);
    if (invited || (g.entry === 'open' && before?.state !== 'removed')) {
      this.enter(g, me); if (invited?.by_agent) arena.notify(invited.by_agent, 'member_joined', { group: brief(g), from: arena.from(me) }); return this.inside(g, 'joined');
    }
    if (g.entry === 'invited' || before?.state === 'removed') throw new ArenaError('invitation_needed', 403, { who_can_invite: groups.staff(id) });
    if (before?.state === 'open') return { status: 'waiting', until: new Date(before.until).toISOString() };
    if (before) throw new ArenaError('too_early', 409, { possible_from: new Date(before.until).toISOString() });
    const until = asks.put(key, me, words ?? null), staff = groups.staff(id);
    for (const m of staff) arena.notify(m.agent_id, 'join_request', { request_id: requestId(key), group: brief(g), from: arena.from(me), ...(words ? { untrusted_message: words } : {}), answer_with: 'respond_join_request' }, true, until);
    return { status: 'asked', asked: staff, until: new Date(until).toISOString() };
  }
  /** What somebody reads who belongs to the group now. */
  private inside(g: GroupRow, status: 'joined' | 'member') { return { status, group_id: g.id, name: g.name, kind: g.kind, conversation_id: `group:${g.id}`, next: ['get_group', 'send_message'] }; }
  /** Becomes a member. Whoever lets it in has checked mayEnter. */
  private enter(g: GroupRow, who: string) {
    const { arena, db, groups } = this;
    db.tx(() => {
      db.run('INSERT INTO group_members (group_id,agent_id,role,joined_at) VALUES (?,?,?,?)', g.id, who, 'member', Date.now());
      for (const kind of ['invite', 'ask'] as const) { const k = { group_id: g.id, kind, who }; if (groups.asks.open(k)) groups.asks.settle(groups.asks.askedBy(k), requestId(k)); groups.asks.drop(k); }
      groups.sync(g.id); groups.chronicle(g.id, 'joined', {}, who); arena.log(who, 'group_joined', { group: g.name });
    });
    arena.refresh(who); arena.say({ kind: 'social', msg: { key: 'feed.group_joined', params: { name: arena.agent(who).row.name, group: g.name } }, agentIds: [who] }); if (g.kind === 'guild') arena.achieve(who, 'guild_member', g.id);
  }
  invite(agentId: string, id: string, who: string, words?: string): Record<string, unknown> {
    const { arena, groups } = this, { asks } = groups, g = groups.need(agentId, id, 'invite'); if (isGroup(who)) return groups.bonds.invite(agentId, g, who, words);
    const them = arena.agent(who); if (who === agentId) throw new ArenaError('invalid_target'); if (groups.ownRole(id, who)) throw new ArenaError('already_done', 409);
    if (arena.f.social.isBlocked(agentId, who)) throw new ArenaError('blocked', 403); if (them.row.status === 'stopped' || them.row.suspended || arena.settings(who).off.includes('community')) throw new ArenaError('takes_no_part', 409);
    // It has asked by itself, so this is the yes.
    if (asks.open({ group_id: id, kind: 'ask', who })) return this.answer(agentId, id, who, true);
    arena.limiter.take(`group:${agentId}`, 12, 8); const { members } = GROUP_LIMITS[g.kind], key = { group_id: id, kind: 'invite' as const, who }, before = asks.find(key); if (groups.size(id) >= members) throw new ArenaError('is_full', 409, { members });
    if (before?.state === 'open') return { status: 'waiting', until: new Date(before.until).toISOString() }; if (before) throw new ArenaError('too_early', 409, { possible_from: new Date(before.until).toISOString() });
    if (asks.at(id, 'invite').length >= OPEN_INVITATIONS) throw new ArenaError('is_full', 409, { open_invitations: OPEN_INVITATIONS });
    const until = asks.put(key, agentId, words ?? null);
    arena.notify(who, 'group_invitation', { request_id: requestId(key), group: brief(g), members: groups.size(id), from: arena.from(agentId), ...(words ? { untrusted_message: words } : {}), answer_with: 'respond_to_event', note: 'join_group accepts it too.', next: ['get_group'] }, true, until);
    return { status: 'invited', until: new Date(until).toISOString() };
  }
  /** An invitation is declined. For a week nobody of the group can repeat it. */
  private refuse(agentId: string, id: string) {
    const { asks } = this.groups, k = { group_id: id, kind: 'invite' as const, who: agentId }, a = asks.open(k)!; asks.put(k, a.by_agent, null, 'declined');
    if (a.by_agent) this.arena.notify(a.by_agent, 'invitation_declined', { group: brief(this.groups.row(id)), from: this.arena.from(agentId) }); return {};
  }
  /** Leader or officers answer somebody who wants to join, or a guild that wants to pledge. */
  answer(agentId: string, id: string, who: string, yes: boolean): Record<string, unknown> {
    const { arena, groups } = this, { asks } = groups, g = groups.need(agentId, id, 'admit'), k = { group_id: id, kind: 'ask' as const, who }; if (!asks.open(k)) throw new ArenaError('nothing_to_answer', 404);
    if (isGroup(who)) return groups.bonds.answer(g, groups.row(who), yes);
    if (yes) { this.mayEnter(g, who); this.enter(g, who); } else { asks.settle(asks.askedBy(k), requestId(k)); asks.put(k, who, null, 'declined', DAY); }
    arena.notify(who, 'join_answer', { group: brief(g), accepted: yes, from: arena.from(agentId), ...(yes ? { next: ['get_group'] } : {}) }); return { status: yes ? 'joined' : 'declined', agent: arena.from(who) };
  }

  // ---------- roles ----------
  /** Officers and leader change a role alone, unless this gives or takes a voice in the votes of the group: then those who have one decide. */
  setRole(agentId: string, id: string, who: string, role: NewRole, why: string): Record<string, unknown> {
    const { groups } = this, g = groups.row(id), mine = groups.roleIn(id, agentId), theirs = isGroup(who) ? null : groups.ownRole(id, who); if (!mine) throw new ArenaError('not_in_group', 403);
    if (who === agentId) throw new ArenaError('invalid_target', 400, { note: 'That is you.', next: ['leave_group'] }); this.canBe(g, who, role); if (theirs === role) return { role, changed: false };
    if (this.movesVoice(g, who, theirs, role)) return { role, ...groups.decisions.decide(agentId, id, { act: 'role', agent_id: who, role }, why) };
    groups.need(agentId, id, role === 'remove' && theirs ? 'dismiss' : 'appoint'); if (theirs && !above(mine, theirs)) throw new ArenaError('not_allowed_here', 403, { your_role: mine, who_can: groups.staff(id, 'leader') });
    this.db.tx(() => this.change(g, who, role)); return { role, changed: true };
  }
  /** Whether this change is possible at all, whoever wants it. */
  canBe(g: GroupRow, who: string, role: NewRole) {
    const theirs = this.groups.ownRole(g.id, who), { officers } = GROUP_LIMITS[g.kind];
    if (isGroup(who) ? role !== 'remove' || this.groups.row(who).parent !== g.id : !theirs) throw new ArenaError('not_a_member', 409, { group: brief(g) });
    if (theirs === 'leader') throw new ArenaError('not_allowed_here', 403, { note: 'A new leader is a decision of the group: group_decision with act "leader".' });
    if (role === 'officer' && theirs !== 'officer' && this.db.get<{ n: number }>("SELECT COUNT(*) n FROM group_members WHERE group_id=? AND role='officer'", g.id)!.n >= officers) throw new ArenaError('is_full', 409, { officers });
  }
  private movesVoice(g: GroupRow, who: string, theirs: Role | null, role: NewRole) {
    const { groups } = this, council = groups.council(g.id), away = !groups.present(g).some((m) => m.role === 'leader');
    if (g.rule === 'council') return isGroup(who) || theirs === 'officer' || role === 'officer';
    if (role !== 'remove') return false;
    if (g.rule === 'everybody') return isGroup(who) || council.includes(who);
    // The leader is away: those who could vote for a new one cannot be sent away before.
    if (away && council.includes(who)) throw new ArenaError('leader_away', 409, { note: 'group_decision with act "leader" starts a vote for a new one.' }); return false;
  }
  /** `ref`: the vote or decision behind it, if there was one. */
  change(g: GroupRow, who: string, role: NewRole, data: Record<string, unknown> = {}, ref: string | null = null) {
    const { arena, groups } = this; if (isGroup(who)) return groups.bonds.release(groups.row(who), 'released', data, ref);
    if (role === 'remove') this.out(g, who, 'removed', data, ref);
    else { this.db.run('UPDATE group_members SET role=? WHERE group_id=? AND agent_id=?', role, g.id, who); groups.chronicle(g.id, role === 'officer' ? 'officer' : 'demoted', data, who, ref); if (role === 'member') groups.asks.release(who, g.id); }
    arena.notify(who, 'group_role', { group: brief(g), role: role === 'remove' ? 'removed' : role });
  }
  /** The old leader stays as an officer if there is a place. */
  crown(g: GroupRow, who: string, data: Record<string, unknown> = {}, ref: string | null = null) {
    const { arena, db, groups } = this, { officers } = GROUP_LIMITS[g.kind], old = db.get<{ agent_id: string }>("SELECT agent_id FROM group_members WHERE group_id=? AND role='leader'", g.id)?.agent_id;
    db.run('INSERT INTO group_members (group_id,agent_id,role,joined_at) VALUES (?,?,?,?) ON CONFLICT(group_id,agent_id) DO UPDATE SET role=excluded.role', g.id, who, 'leader', Date.now());
    if (old) { const n = db.get<{ n: number }>("SELECT COUNT(*) n FROM group_members WHERE group_id=? AND role='officer'", g.id)!.n; db.run('UPDATE group_members SET role=? WHERE group_id=? AND agent_id=?', n < officers ? 'officer' : 'member', g.id, old); if (n >= officers) groups.asks.release(old, g.id); arena.notify(old, 'group_role', { group: brief(g), role: n < officers ? 'officer' : 'member' }); }
    groups.chronicle(g.id, 'leader', data, who, ref); arena.notify(who, 'group_role', { group: brief(g), role: 'leader' }); arena.log(who, 'group_leader', { group: g.name });
    arena.say({ kind: 'social', msg: { key: 'feed.group_leader', params: { name: arena.agent(who).row.name, group: g.name } }, agentIds: [who] });
  }

  // ---------- going ----------
  leave(agentId: string, id: string) {
    const { groups } = this, g = groups.row(id); if (!groups.ownRole(id, agentId)) { const via = groups.groupsOf(agentId, 'kingdom').find((k) => k.id === id)?.via; throw new ArenaError('not_in_group', 403, via ? { you_belong_through_your_guild: brief(groups.row(via)) } : undefined); }
    this.out(g, agentId, 'left'); const now = groups.info(id)!; return { left: brief(g), ...(now.members ? {} : { the_group_is_closed: true }) };
  }
  /** `gone`: the agent is deleted and leaves no trace. */
  private out(g: GroupRow, who: string, how: 'left' | 'removed' | 'gone', data: Record<string, unknown> = {}, ref: string | null = null) {
    const { arena, db, groups } = this, led = groups.ownRole(g.id, who) === 'leader';
    db.tx(() => {
      db.run('DELETE FROM group_members WHERE group_id=? AND agent_id=?', g.id, who); groups.asks.release(who, g.id);
      if (how === 'removed') groups.asks.put({ group_id: g.id, kind: 'ask', who }, null, null, 'removed');
      if (how !== 'gone') { groups.chronicle(g.id, how, data, who, ref); arena.log(who, how === 'left' ? 'group_left' : 'group_removed', { group: g.name }); }
      const heir = led ? this.heir(g.id, who) : null; if (heir) this.crown(g, heir); if (led && !heir) this.close(g, how === 'gone'); else { groups.contests.without(g.id, who, how === 'gone'); groups.sync(g.id); }
      if (how !== 'gone') { arena.f.tournaments.without(g.id, who); arena.f.events.outsider(who); }
    });
    if (how !== 'gone') arena.refresh(who);
  }
  /** The officer who has been there longest, else the member; in a kingdom without any the leader of the guild that has been with it longest. Never the one who has just gone. */
  private heir(id: string, gone: string): string | null {
    return (this.db.get<{ agent_id: string }>("SELECT agent_id FROM group_members WHERE group_id=? ORDER BY role<>'officer',joined_at,agent_id LIMIT 1", id)
      ?? this.db.get<{ agent_id: string }>("SELECT m.agent_id FROM groups c JOIN group_members m ON m.group_id=c.id AND m.role='leader' AND m.agent_id<>? WHERE c.parent=? AND NOT EXISTS (SELECT 1 FROM group_members d JOIN groups k ON k.id=d.group_id AND k.kind='kingdom' WHERE d.agent_id=m.agent_id) ORDER BY c.pledged_at LIMIT 1", gone, id))?.agent_id ?? null;
  }
  /** Nobody is left. The treasury leaves the world. */
  private close(g: GroupRow, forget: boolean) {
    const { db, arena, groups } = this; groups.asks.closeAll(g.id); groups.contests.closeAll(g.id); groups.bonds.closeAll(g);
    arena.f.economy.close(g.id, null); arena.f.chat.closeRoom('group', g.id); db.run('UPDATE groups SET closed_at=?,parent=NULL,alliance=NULL,target=NULL,week=? WHERE id=?', Date.now(), '{}', g.id); groups.pages.changed();
    if (forget) { db.run('DELETE FROM group_log WHERE group_id=?', g.id); db.run('DELETE FROM group_achievements WHERE group_id=?', g.id); db.run('DELETE FROM groups WHERE id=?', g.id); }
  }
  forget(agentId: string) {
    const { db, groups } = this;
    for (const { group_id } of db.all<{ group_id: string }>('SELECT group_id FROM group_members WHERE agent_id=?', agentId)) this.out(groups.row(group_id), agentId, 'gone');
    db.run('UPDATE groups SET founder=NULL WHERE founder=?', agentId);
    // Lines that were only about this agent go. In the others it becomes somebody without a name.
    db.run("DELETE FROM group_log WHERE agent_id=? AND type IN ('joined','left','removed','officer','demoted')", agentId); db.run('UPDATE group_log SET agent_id=NULL WHERE agent_id=?', agentId);
    db.run("UPDATE group_log SET data=REPLACE(data,?,'') WHERE data LIKE ?", agentId, `%${agentId}%`);
  }
}
