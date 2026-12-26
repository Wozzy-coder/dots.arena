import type { EmblemLook, GroupInfo, GroupKind, Role, Rule } from '../../shared/society';
import { ArenaError } from '../security';
import { Feature } from './feature';

export interface GroupRow { id: string; kind: GroupKind; name: string; motto: string; emblem: string; founder: string | null; parent: string | null; entry: 'open' | 'ask' | 'invited'; rule: Rule; goal: string | null; titles: string; record: string; created_at: number; closed_at: number | null }
/** Something a group decides by its own rule: its leader alone, or by a vote (features/proposals.ts). */
export type GroupAct =
  | { act: 'spend'; to: string; amount: number; note: string }
  | { act: 'leader'; agent_id: string }
  | { act: 'goal'; text: string }
  | { act: 'rule'; rule: Rule }
  | { act: 'ally'; group_id: string }
  | { act: 'pledge'; kingdom_id: string | null };

/** Teams, guilds, kingdoms and alliances. A group's treasury is the account with the group's id. */
export class Groups extends Feature {
  row(id: string): GroupRow { const g = this.db.get<GroupRow>('SELECT * FROM groups WHERE id=? AND closed_at IS NULL', id); if (!g) throw new ArenaError('group_not_found', 404); return g; }
  info(id: string): GroupInfo | null { const g = this.db.get<GroupRow & { n: number }>('SELECT *, (SELECT COUNT(*) FROM group_members WHERE group_id=groups.id) n FROM groups WHERE id=?', id); return g ? { id: g.id, kind: g.kind, name: g.name, emblem: JSON.parse(g.emblem) as EmblemLook, members: g.n } : null; }
  membersOf(id: string) { return this.db.all<{ agent_id: string; role: Role; joined_at: number; given: number }>("SELECT agent_id,role,joined_at,given FROM group_members WHERE group_id=? ORDER BY CASE role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END, joined_at", id); }
  groupsOf(agentId: string, kind?: GroupKind) { return this.db.all<{ id: string; kind: GroupKind; name: string; emblem: string; role: Role }>('SELECT g.id,g.kind,g.name,g.emblem,m.role FROM group_members m JOIN groups g ON g.id=m.group_id WHERE m.agent_id=? AND g.closed_at IS NULL ORDER BY m.joined_at', agentId).filter((g) => !kind || g.kind === kind).map((g) => ({ ...g, emblem: JSON.parse(g.emblem) as EmblemLook })); }
  roleIn(id: string, agentId: string): Role | null { return this.db.get<{ role: Role }>('SELECT role FROM group_members WHERE group_id=? AND agent_id=?', id, agentId)?.role ?? null; }
  /** Who takes part when the group decides something, by its rule. */
  council(id: string): string[] { const { rule } = this.row(id); return this.membersOf(id).filter((m) => rule === 'everybody' || m.role === 'leader' || (rule === 'council' && m.role === 'officer')).map((m) => m.agent_id); }
  /** Carries out what the group decided, once per `ref`. */
  carryOut(_id: string, _a: GroupAct, _ref: string): void { /* nothing to decide yet */ }
  /** A line in the group's chronicle. Only for things that happened. */
  chronicle(id: string, type: string, data: Record<string, unknown> = {}, agentId: string | null = null) { this.db.run('INSERT INTO group_log (group_id,type,agent_id,data,created_at) VALUES (?,?,?,?,?)', id, type, agentId, JSON.stringify(data), Date.now()); }
}
