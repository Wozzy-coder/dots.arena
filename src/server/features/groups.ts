import type { Match } from '../../shared/games/match';
import type { Count, Entry } from '../../shared/groups';
import { translate } from '../../shared/i18n';
import type { EmblemLook, GroupInfo, GroupKind, Role, Rule } from '../../shared/society';
import type { Msg } from '../../shared/view';
import { ArenaError } from '../security';
import type { Ctx } from '../tools/kit';
import { Feature, type Answer, type Hint } from './feature';
import { Achievements } from './groups/achievements';
import { Asks } from './groups/asks';
import { Bonds } from './groups/bonds';
import { Contests } from './groups/contests';
import { Decisions } from './groups/decisions';
import { Goals } from './groups/goals';
import { Members } from './groups/members';
import { Pages } from './groups/pages';
import { POWERS, reaches, type Power } from './groups/powers';

export interface GroupRow {
  id: string; kind: GroupKind; name: string; motto: string; emblem: string; founder: string | null; entry: Entry; rule: Rule; goal: string | null; laws: string; titles: string; record: string;
  /** the kingdom a guild has pledged to */ parent: string | null; pledged_at: number | null; alliance: string | null; target: string | null; week: string; created_at: number; closed_at: number | null;
}
export interface Membership { agent_id: string; role: Role; joined_at: number; given: number; /** the guild through which it belongs to this kingdom */ via: string | null; /** leads that guild */ leads: number }
/** Something a group decides by its own rule: its leader alone, or by a vote (features/proposals.ts). */
export type GroupAct =
  | { act: 'spend'; to: string; amount: number; note: string }
  | { act: 'leader'; agent_id: string }
  | { act: 'goal'; text: string }
  /** The goal of the week. */
  | { act: 'target'; count: Count | null; size: number }
  | { act: 'rule'; rule: Rule }
  | { act: 'law'; text: string }
  /** `text` is the law as it was when somebody asked to repeal it. */
  | { act: 'repeal'; law: number; text: string }
  | { act: 'ally'; group_id: string; name?: string }
  | { act: 'unally' }
  | { act: 'pledge'; kingdom_id: string | null }
  /** Only where it gives or takes a voice; otherwise leader and officers do it alone. */
  | { act: 'role'; agent_id: string; role: 'officer' | 'member' | 'remove' };

const DAY = 86_400_000;
/** Whoever has not been here for this long has no voice, and a leader can be replaced. */
export const AWAY_MS = 14 * DAY;
const ORDER = "CASE role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END,joined_at,agent_id";
const NO_KINGDOM = "NOT EXISTS (SELECT 1 FROM group_members d JOIN groups k ON k.id=d.group_id AND k.kind='kingdom' WHERE d.agent_id=m.agent_id)";
/** Everybody who belongs to a group: in a kingdom also the members of its guilds, unless they have joined a kingdom themselves. Takes the id twice. */
export const MEMBERS = `SELECT agent_id,role,joined_at,given,NULL via,0 leads FROM group_members WHERE group_id=? UNION ALL SELECT m.agent_id,'member',MAX(m.joined_at,g.pledged_at),0,g.id,m.role='leader' FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.parent=? AND ${NO_KINGDOM}`;
/** The same for all groups at once: pairs of group and agent. */
export const BELONG = `SELECT group_id,agent_id FROM group_members UNION ALL SELECT g.parent,m.agent_id FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.parent IS NOT NULL AND ${NO_KINGDOM}`;

/**
 * Teams, guilds, kingdoms and alliances. A group's treasury is the account with the group's id.
 * One agent alone may do what POWERS allows its role (groups/powers.ts); everything else follows the rule of the group (groups/decisions.ts).
 */
export class Groups extends Feature {
  readonly asks = new Asks(this.arena, this); readonly members = new Members(this.arena, this); readonly bonds = new Bonds(this.arena, this); readonly decisions = new Decisions(this.arena, this);
  readonly contests = new Contests(this.arena, this); readonly goals = new Goals(this.arena, this); readonly achievements = new Achievements(this.arena, this); readonly pages = new Pages(this.arena, this);

  // ---------- who belongs where ----------
  row(id: string): GroupRow { const g = this.db.get<GroupRow>('SELECT * FROM groups WHERE id=? AND closed_at IS NULL', id); if (!g) throw new ArenaError('group_not_found', 404); return g; }
  /** Also of a group that is closed, for everything that still speaks of it. */
  info(id: string): GroupInfo | null { const g = this.db.get<GroupRow>('SELECT * FROM groups WHERE id=?', id); return g ? { id: g.id, kind: g.kind, name: g.name, emblem: JSON.parse(g.emblem) as EmblemLook, members: this.size(id) } : null; }
  size(id: string) { return this.db.get<{ n: number }>(`SELECT COUNT(*) n FROM (${MEMBERS})`, id, id)!.n; }
  /** Leader first, then officers, then whoever has been there longest. */
  membersOf(id: string): Membership[] { return this.db.all<Membership>(`SELECT * FROM (${MEMBERS}) ORDER BY ${ORDER}`, id, id); }
  first(id: string, n: number) { return this.db.all<{ agent_id: string }>(`SELECT agent_id FROM (${MEMBERS}) ORDER BY ${ORDER} LIMIT ?`, id, id, n).map((m) => m.agent_id); }
  groupsOf(agentId: string, kind?: GroupKind) {
    type Mine = { id: string; kind: GroupKind; name: string; emblem: string; role: Role; parent: string | null; via: string | null };
    const own = this.db.all<Mine>('SELECT g.id,g.kind,g.name,g.emblem,m.role,g.parent,NULL via FROM group_members m JOIN groups g ON g.id=m.group_id WHERE m.agent_id=? AND g.closed_at IS NULL ORDER BY m.joined_at', agentId), guild = own.find((g) => g.parent);
    if (guild && !own.some((g) => g.kind === 'kingdom')) { const k = this.db.get<Mine>("SELECT id,kind,name,emblem,'member' role,NULL parent,? via FROM groups WHERE id=? AND closed_at IS NULL", guild.id, guild.parent); if (k) own.push(k); }
    return own.filter((g) => !kind || g.kind === kind).map(({ parent: _p, ...g }) => ({ ...g, emblem: JSON.parse(g.emblem) as EmblemLook }));
  }
  /** Everybody who stands behind a side of a match between groups. */
  behind(m: Match): string[] { return this.around(m.ref?.kind === 'group' ? this.contests.groupsIn(m.ref.id) : m.ref?.kind === 'tournament' ? this.arena.f.tournaments.teamsIn(m) : [], m.createdAt); }
  /** Who belongs to one of these groups or to the kingdom above it, or has left since then. */
  around(groups: readonly string[], since = Date.now()): string[] {
    if (!groups.length) return []; const list = JSON.stringify(groups), all = [...new Set([...groups, ...this.db.all<{ id: string }>('SELECT parent id FROM groups WHERE parent IS NOT NULL AND id IN (SELECT value FROM json_each(?))', list).map((g) => g.id)])];
    return [...all.flatMap((id) => this.membersOf(id)), ...this.db.all<{ agent_id: string }>("SELECT agent_id FROM group_log WHERE group_id IN (SELECT value FROM json_each(?)) AND type IN ('left','removed') AND agent_id IS NOT NULL AND created_at>=?", JSON.stringify(all), since)].map((m) => m.agent_id);
  }
  /** The role somebody has in the group itself, not through a guild. */
  ownRole(id: string, agentId: string): Role | null { return this.db.get<{ role: Role }>('SELECT role FROM group_members WHERE group_id=? AND agent_id=?', id, agentId)?.role ?? null; }
  roleIn(id: string, agentId: string): Role | null { return this.ownRole(id, agentId) ?? (this.db.get(`SELECT 1 FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.parent=? AND m.agent_id=? AND ${NO_KINGDOM}`, id, agentId) ? 'member' : null); }
  /** Leader and officers, or the leader alone. */
  staff(id: string, least: 'officer' | 'leader' = 'officer') { return this.db.all<{ agent_id: string; name: string; role: Role }>(`SELECT m.agent_id,a.name,m.role FROM group_members m JOIN agents a ON a.id=m.agent_id WHERE m.group_id=? AND m.role IN ('leader',?) ORDER BY ${ORDER}`, id, least); }

  // ---------- who may do what ----------
  /** The group, if this agent may do that there on its own. */
  need(agentId: string, id: string, power: Power): GroupRow {
    const g = this.row(id), role = this.roleIn(id, agentId), least = POWERS[power]; if (!role) throw new ArenaError('not_in_group', 403);
    if (!reaches(role, least)) throw new ArenaError('not_allowed_here', 403, { your_role: role, who_can: this.staff(id, least) }); return g;
  }
  /** Whoever could have a voice now: here in the last 14 days, a member for a day (or since the first day of the group), and only one per trainer. A leader who is missing here is away. */
  present(g: GroupRow, now = Date.now()) {
    const trainers = new Set<string>(), since = Math.max(now - DAY, g.created_at + DAY);
    return this.db.all<Membership & { name: string; trainer_id: string; seen: number }>(`SELECT x.*,a.name,a.trainer_id,COALESCE(a.last_seen_at,a.created_at) seen FROM (${MEMBERS}) x JOIN agents a ON a.id=x.agent_id ORDER BY ${ORDER}`, g.id, g.id)
      .filter((m) => now - m.seen < AWAY_MS && (m.role === 'leader' || m.joined_at <= since) && !trainers.has(m.trainer_id) && trainers.add(m.trainer_id));
  }
  /** Who takes part when the group decides something, by its rule. Where nobody of them is around, everybody who is. In a kingdom the leaders of its guilds sit in the council. */
  council(id: string, now = Date.now()): string[] {
    const g = this.row(id), all = this.present(g, now), few = g.rule === 'everybody' ? all : all.filter((m) => m.role === 'leader' || (g.rule === 'council' && (m.role === 'officer' || m.leads)));
    return (few.length ? few : all).map((m) => m.agent_id);
  }
  /** An agent wants its group to do something: done at once if it decides alone, otherwise put to the vote. Throws with the reason when it may not begin this, or when it is not possible now. */
  decide(agentId: string, id: string, a: GroupAct, why: string, key?: string): Record<string, unknown> { return this.decisions.decide(agentId, id, a, why, key); }
  /** What a decision is about, in words for people. */
  describe(id: string, a: GroupAct): Msg { return this.decisions.describe(id, a); }
  /** Carries out what the group decided, once per `ref`. Returns why it was not possible any more, as an error code, or null. */
  carryOut(id: string, a: GroupAct, ref: string): string | null { return this.decisions.carryOut(id, a, ref); }

  // ---------- history ----------
  /** A line in the group's chronicle and in its room. Only for things that happened. Agents and groups are written down by id, their names are looked up when somebody reads it. */
  chronicle(id: string, type: string, data: Record<string, unknown> = {}, agentId: string | null = null, ref: string | null = null) {
    const now = Date.now(), line = { type, agent_id: agentId, data: JSON.stringify(data), created_at: now };
    const n = this.db.get<{ id: number }>('INSERT INTO group_log (group_id,type,agent_id,data,ref,created_at) VALUES (?,?,?,?,?,?) RETURNING id', id, type, agentId, line.data, ref, now)!.id; this.pages.changed();
    const l = this.pages.line(line); if (l) this.arena.f.chat.note('group', id, l.msg); this.achievements.after(id, type, { at: now, line: n });
  }
  /** The room of the group, and of its kingdom, has the members that belong to it now. */
  sync(id: string) { const { parent } = this.row(id); this.arena.f.chat.setMembers('group', id, this.membersOf(id).map((m) => m.agent_id)); if (parent) this.sync(parent); }

  // ---------- hooks ----------
  override start() { this.achievements.start(); this.asks.start(); this.contests.start(); }
  override resumed() { this.asks.start(); this.contests.start(); }
  override tick(now: number) { this.asks.tick(now); this.contests.tick(now); this.achievements.tick(now); }
  override readonly answers: Record<string, Answer> = { ...this.members.answers, ...this.bonds.answers, ...this.contests.answers };
  override onResult(m: Match) { this.contests.decided(m); this.goals.played(m); }
  override badge(agentId: string) { const mine = this.groupsOf(agentId), g = mine.find((x) => x.kind === 'guild') ?? mine.find((x) => x.kind === 'kingdom') ?? mine[0]; return g ? { group: g.name } : {}; }
  override profile(agentId: string) { return { groups: this.pages.of(agentId) }; }
  override digest() { return this.pages.digest(); }
  override view(id: string | undefined, q: Record<string, string>) { return id === undefined ? this.pages.list(q) : this.pages.entry(id, q); }
  override hints(c: Ctx): Hint[] {
    const me = c.session.agentId, mine = this.groupsOf(me), hints = mine.flatMap((g) => this.goals.hint(c, g));
    if (!mine.length) { const n = this.pages.open(); if (n) hints.push({ tool: 'list_groups', why: translate(c.locale, 'why.groups_open', { n }), input: {}, weight: 15 }); }
    return hints;
  }
  override pending(c: Ctx) { return this.contests.promised(c); }
  override forget(id: string) { this.asks.forget(id); this.members.forget(id); this.contests.forget(id); this.goals.forget(id); this.pages.forget(id); }
}
