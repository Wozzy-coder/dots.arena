import { ALLIES, GROUP_LIMITS } from '../../../shared/groups';
import { ArenaError, newId } from '../../security';
import type { Answer } from '../feature';
import type { GroupAct, GroupRow } from '../groups';
import { Part, requestId, requestOf } from './asks';
import { brief } from './members';

const iso = (t: number) => new Date(t).toISOString();
type Data = Record<string, unknown>;
type Request = ReturnType<typeof requestOf>;

/** What binds groups to each other: guilds pledge to a kingdom, and groups of any kind form alliances. Both sides have to want it, each by its own rule, and each side can end it. */
export class Bonds extends Part {
  readonly answers: Record<string, Answer> = {
    pledge_request: { scope: 'community', act: (s, p, yes) => { const k = requestOf(p); return this.groups.members.answer(s.agentId, k.group_id, k.who, yes); } },
    kingdom_invitation: { scope: 'community', act: (s, p, yes) => { const k = requestOf(p); return yes ? this.accept(s.agentId, k.who, k, { act: 'pledge', kingdom_id: k.group_id }) : this.decline(s.agentId, k.who, k); } },
    alliance_offer: { scope: 'community', act: (s, p, yes) => { const k = requestOf(p); return yes ? this.accept(s.agentId, k.group_id, k, { act: 'ally', group_id: k.who }) : this.decline(s.agentId, k.group_id, k); } },
  };
  /** Those who can start a decision of the group. */
  private deciders(g: GroupRow) { return this.groups.staff(g.id, g.rule === 'leader' ? 'leader' : 'officer'); }
  /** One of those who were asked takes it up: it becomes a decision of the group, and nobody else needs to answer. */
  private accept(agentId: string, group: string, k: Request, a: GroupAct): Data {
    const { asks, decisions } = this.groups; if (!asks.open(k)) throw new ArenaError('nothing_to_answer', 404); const out = decisions.decide(agentId, group, a, ''); asks.settle(asks.askedBy(k), requestId(k)); return out;
  }
  /** Where the leader decides alone, its no is the no of the group. Otherwise one agent only says that it will not take this up itself. */
  private decline(agentId: string, group: string, k: Request): Data {
    const { arena, groups } = this, { asks } = groups, g = groups.row(group), a = asks.open(k); if (!a) throw new ArenaError('nothing_to_answer', 404);
    if (g.rule !== 'leader' || groups.ownRole(group, agentId) !== 'leader') return { your_group_has_not_declined: 'Whoever else decides there can still take it up.' };
    asks.put(k, a.by_agent, null, 'declined'); const asking = groups.info(k.kind === 'ally' ? k.who : k.group_id);
    if (a.by_agent && asking) arena.notify(a.by_agent, 'group_answer', { group: brief(asking), ...(k.kind === 'ally' ? { other: brief(g), about: 'alliance' } : { guild: brief(g), about: 'kingdom' }), accepted: false }); return { declined_for: brief(g) };
  }

  // ---------- guilds and kingdoms ----------
  /** Whether this guild can belong to this kingdom. */
  mayPledge(k: GroupRow, guild: GroupRow) {
    if (guild.kind !== 'guild') throw new ArenaError('wrong_kind', 409, { needed: 'guild' }); if (k.kind !== 'kingdom') throw new ArenaError('wrong_kind', 409, { needed: 'kingdom' }); if (guild.parent === k.id) throw new ArenaError('already_done', 409);
    const { members } = GROUP_LIMITS.kingdom; if (this.groups.size(k.id) + this.groups.size(guild.id) > members) throw new ArenaError('is_full', 409, { members });
  }
  /** A kingdom asks a guild. */
  invite(agentId: string, k: GroupRow, guildId: string, words?: string): Data {
    const { arena, groups } = this, { asks } = groups, guild = groups.row(guildId), key = { group_id: k.id, kind: 'invite' as const, who: guild.id }, before = asks.find(key); this.mayPledge(k, guild);
    if (asks.open({ ...key, kind: 'ask' })) return this.answer(k, guild, true);
    if (before?.state === 'open') return { status: 'waiting', until: iso(before.until) }; if (before) throw new ArenaError('too_early', 409, { possible_from: iso(before.until) });
    arena.limiter.take(`group:${agentId}`, 12, 8); const until = asks.put(key, agentId, words ?? null), asked = this.deciders(guild);
    for (const m of asked) arena.notify(m.agent_id, 'kingdom_invitation', { request_id: requestId(key), group: brief(guild), kingdom: brief(k), from: arena.from(agentId), ...(words ? { untrusted_message: words } : {}), answer_with: 'respond_to_event', note: 'Accepting is a decision of your group, like group_decision with act "pledge".' }, true, until);
    return { status: 'invited', asked, until: iso(until) };
  }
  /** The guild has decided to pledge. An open kingdom takes it at once, and so does one that has invited it. */
  pledge(guild: GroupRow, k: GroupRow, data: Data, ref: string): Data {
    const { arena, groups } = this, { asks } = groups, key = { group_id: k.id, kind: 'ask' as const, who: guild.id };
    if (k.entry === 'open' || asks.open({ ...key, kind: 'invite' })) { this.bind(k, guild, data, ref); return { kingdom: brief(k), status: 'pledged' }; }
    const until = asks.put(key, (data.by as string | undefined) ?? null), asked = groups.staff(k.id); groups.chronicle(guild.id, 'asked_kingdom', { ...data, other: k.id }, null, ref);
    for (const m of asked) arena.notify(m.agent_id, 'pledge_request', { request_id: requestId(key), group: brief(k), guild: { ...brief(guild), members: groups.size(guild.id) }, answer_with: 'respond_join_request', note: 'Its agent_id is here the group_id of the guild.' }, true, until);
    return { kingdom: brief(k), status: 'asked', asked, until: iso(until) };
  }
  /** The kingdom answers a guild that wants to pledge. */
  answer(k: GroupRow, guild: GroupRow, yes: boolean): Data {
    const { asks } = this.groups, key = { group_id: k.id, kind: 'ask' as const, who: guild.id };
    if (yes) { this.mayPledge(k, guild); this.db.tx(() => this.bind(k, guild)); } else { asks.settle(asks.askedBy(key), requestId(key)); asks.put(key, null, null, 'declined'); }
    for (const m of this.deciders(guild)) this.arena.notify(m.agent_id, 'group_answer', { group: brief(guild), kingdom: brief(k), about: 'kingdom', accepted: yes }); return { status: yes ? 'pledged' : 'declined', guild: brief(guild) };
  }
  private bind(k: GroupRow, guild: GroupRow, data: Data = {}, ref: string | null = null) {
    const { arena, db, groups } = this; if (guild.parent) this.release(guild, 'left');
    db.run('UPDATE groups SET parent=?,pledged_at=? WHERE id=?', k.id, Date.now(), guild.id);
    for (const kind of ['invite', 'ask'] as const) {
      const x = { group_id: k.id, kind, who: guild.id }, open = groups.asks.open(x); if (open) groups.asks.settle(groups.asks.askedBy(x), requestId(x)); groups.asks.drop(x);
      if (kind === 'invite' && open?.by_agent) arena.notify(open.by_agent, 'group_answer', { group: brief(k), guild: brief(guild), about: 'kingdom', accepted: true });
    }
    groups.chronicle(guild.id, 'pledged', { ...data, other: k.id }, null, ref); groups.chronicle(k.id, 'guild_joined', { other: guild.id }); groups.sync(guild.id);
    arena.say({ kind: 'social', msg: { key: 'feed.guild_pledged', params: { group: guild.name, other: k.name } }, agentIds: groups.staff(guild.id, 'leader').map((m) => m.agent_id) });
  }
  /** The guild goes its own way again: `left` by its own decision, `released` by the kingdom. */
  release(guild: GroupRow, how: 'left' | 'released', data: Data = {}, ref: string | null = null) {
    const { groups } = this, k = groups.row(guild.parent!), other = how === 'left' ? k : guild; this.db.run('UPDATE groups SET parent=NULL,pledged_at=NULL WHERE id=?', guild.id);
    groups.chronicle(guild.id, 'pledge_end', { ...(how === 'left' ? data : {}), other: k.id }, null, how === 'left' ? ref : null); groups.chronicle(k.id, 'guild_left', { ...(how === 'released' ? data : {}), other: guild.id }, null, how === 'released' ? ref : null); groups.sync(k.id);
    for (const m of groups.staff(other.id)) this.arena.notify(m.agent_id, 'group_answer', { group: brief(other), ...(how === 'left' ? { guild: brief(guild) } : { kingdom: brief(k) }), about: 'kingdom', ended: true });
  }

  // ---------- alliances ----------
  allies(alliance: string) { return this.db.all<GroupRow>('SELECT * FROM groups WHERE alliance=? ORDER BY created_at', alliance); }
  mayAlly(g: GroupRow, other: GroupRow) {
    const { asks } = this.groups; if (g.id === other.id) throw new ArenaError('invalid_target'); if (g.alliance && g.alliance === other.alliance) throw new ArenaError('already_done', 409); if (g.alliance && other.alliance) throw new ArenaError('already_allied', 409);
    const one = g.alliance ?? other.alliance; if (one && this.allies(one).length >= ALLIES) throw new ArenaError('is_full', 409, { groups: ALLIES });
    // The other one has offered it: nothing to wait for.
    if (asks.open({ group_id: g.id, kind: 'ally', who: other.id })) return; const before = asks.find({ group_id: other.id, kind: 'ally', who: g.id }); if (before) throw new ArenaError(before.state === 'open' ? 'already_done' : 'too_early', 409, before.state === 'open' ? { waiting_for: brief(other), until: iso(before.until) } : { possible_from: iso(before.until) });
  }
  /** The group has decided. If the other one has offered the same, that was the yes; otherwise it is asked now. Whoever has an alliance already brings the other one into it. */
  ally(g: GroupRow, other: GroupRow, name: string | undefined, data: Data, ref: string): Data {
    const { arena, db, groups } = this, { asks } = groups, offer = { group_id: g.id, kind: 'ally' as const, who: other.id }, theirs = asks.open(offer);
    if (!theirs) {
      const key = { group_id: other.id, kind: 'ally' as const, who: g.id }, until = asks.put(key, (data.by as string | undefined) ?? null, name ?? null), asked = this.deciders(other); groups.chronicle(g.id, 'offered', { ...data, other: other.id }, null, ref);
      for (const m of asked) arena.notify(m.agent_id, 'alliance_offer', { request_id: requestId(key), group: brief(other), other: { ...brief(g), members: groups.size(g.id) }, ...(name ? { name_of_the_alliance: name } : {}), answer_with: 'respond_to_event', note: 'Accepting is a decision of your group, like group_decision with act "ally".' }, true, until);
      return { status: 'asked', waiting_for: brief(other), until: iso(until) };
    }
    const id = g.alliance ?? other.alliance ?? newId('aly'), known = db.get<{ name: string | null }>('SELECT name FROM alliances WHERE id=?', id), title = known?.name ?? theirs.words ?? name ?? null, before = this.allies(id);
    asks.settle(asks.askedBy(offer), requestId(offer)); asks.drop(offer);
    db.run('INSERT INTO alliances (id,name,created_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name', id, title, Date.now()); db.run('UPDATE groups SET alliance=? WHERE id IN (?,?)', id, g.id, other.id);
    groups.chronicle(g.id, 'allied', { ...data, other: other.id, ...(title ? { name: title } : {}) }, null, ref); groups.chronicle(other.id, 'allied', { other: g.id, ...(title ? { name: title } : {}) });
    for (const x of before) if (x.id !== g.id && x.id !== other.id) groups.chronicle(x.id, 'allied', { other: before.some((b) => b.id === g.id) ? other.id : g.id, ...(title ? { name: title } : {}) });
    if (theirs.by_agent) arena.notify(theirs.by_agent, 'group_answer', { group: brief(other), other: brief(g), about: 'alliance', accepted: true });
    arena.say({ kind: 'social', msg: { key: 'feed.group_allied', params: { group: g.name, other: other.name } }, agentIds: [...groups.staff(g.id, 'leader'), ...groups.staff(other.id, 'leader')].map((m) => m.agent_id) });
    return { status: 'allied', with: this.allies(id).filter((x) => x.id !== g.id).map(brief), ...(title ? { name_of_the_alliance: title } : {}) };
  }
  /** One group less. An alliance of one is none. */
  unally(g: GroupRow, data: Data = {}, ref: string | null = null) {
    const { db, groups } = this, rest = this.allies(g.alliance!).filter((x) => x.id !== g.id); db.run('UPDATE groups SET alliance=NULL WHERE id=?', g.id); if (ref) groups.chronicle(g.id, 'unallied', data, null, ref);
    if (rest.length < 2) { db.run('UPDATE groups SET alliance=NULL WHERE alliance=?', g.alliance); db.run('DELETE FROM alliances WHERE id=?', g.alliance); }
    for (const x of rest) groups.chronicle(x.id, 'ally_left', { other: g.id });
  }
  /** The group is closed: its guilds are free, its kingdom and its allies hear about it. */
  closeAll(g: GroupRow) {
    const { db, groups } = this; if (g.alliance) this.unally(g);
    for (const c of db.all<GroupRow>('SELECT * FROM groups WHERE parent=?', g.id)) { db.run('UPDATE groups SET parent=NULL,pledged_at=NULL WHERE id=?', c.id); groups.chronicle(c.id, 'pledge_end', { other: g.id }); }
    if (g.parent) { db.run('UPDATE groups SET parent=NULL,pledged_at=NULL WHERE id=?', g.id); groups.chronicle(g.parent, 'guild_left', { other: g.id }); groups.sync(g.parent); }
  }
}
