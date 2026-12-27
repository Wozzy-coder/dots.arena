import { achievementsOf, GROUP_ACHIEVEMENTS, weekOf, WEEK_MS, type GroupAchievement } from '../../../shared/groups';
import { MEMBERS, type GroupRow } from '../groups';
import { Part } from './asks';

/** Since when, and the line of the chronicle that shows it, as long as that line is still there. */
interface Proof { at: number; line: number | null }
export interface Achieved extends Proof { id: GroupAchievement }
/** `after`: the lines of the chronicle that can complete it. `old` looks also where only the past needs a look: every event there has been. */
interface Rule { after: readonly string[]; find: (g: GroupRow, n: number, old: boolean) => Proof | undefined }

const HOUR = 3_600_000, YEAR = 365 * 24 * HOUR;
/** Both sides have played, so nobody has won against an empty chair, and no demo program was among them: that is practice, which only older chronicles have. */
const PLAYED = "type='match' AND json_extract(group_log.data,'$.alone') IS NULL AND NOT EXISTS (SELECT 1 FROM match_participants p JOIN agents a ON a.id=p.agent_id WHERE p.match_id=json_extract(group_log.data,'$.match') AND a.provider='demo')", WON = `${PLAYED} AND json_extract(data,'$.result')='w'`;

/**
 * What a group has achieved. There is no counter for it: every one of them is read off the chronicle and the records, so the same question
 * gives the same answer on the day it happens and later. None can be had with the agents of one trainer alone, and where trainers are counted, demo programs are left out.
 */
export class Achievements extends Part {
  private due = 0;
  private readonly rules: Record<GroupAchievement, Rule> = {
    first_win: { after: ['match'], find: (g) => this.nth(g, WON, 1) },
    far_and_wide: { after: ['match'], find: (g, n) => this.db.get<Proof>(`SELECT MIN(id) line,created_at at FROM group_log WHERE group_id=? AND ${WON} GROUP BY json_extract(data,'$.other') ORDER BY 1 LIMIT 1 OFFSET ?`, g.id, n - 1) },
    rivals: { after: ['match'], find: (g, n) => this.db.get<Proof>(`SELECT id line,at FROM (SELECT id,created_at at,ROW_NUMBER() OVER (PARTITION BY json_extract(data,'$.other') ORDER BY id) n FROM group_log WHERE group_id=? AND ${PLAYED}) WHERE n=? ORDER BY id LIMIT 1`, g.id, n) },
    // The arena pays for a goal only when agents of two trainers have contributed, and at most once a week.
    first_goal: { after: ['reached'], find: (g) => this.nth(g, "type='reached'", 1) },
    steady: { after: ['reached'], find: (g, n) => { let run = 0, last = 0; for (const r of this.db.all<Proof>("SELECT id line,created_at at FROM group_log WHERE group_id=? AND type='reached' ORDER BY id", g.id)) { const week = weekOf(r.at); run = week === last + WEEK_MS ? run + 1 : week === last ? run : 1; last = week; if (run >= n) return r; } return undefined; } },
    company: { after: ['joined', 'guild_joined'], find: (g, n) => { const m = this.trainer(g, n); return m && { at: m.at, line: this.arrival(g, m) }; } },
    full_house: { after: ['event'], find: (g, n, old) => this.nth(g, `type='event' AND json_extract(data,'$.guests')>=${n}`, 1) ?? (old ? this.oldEvent(g, n) : undefined) },
    monument: { after: ['project_done'], find: (g) => { const p = this.db.get<{ at: number }>('SELECT built_at at FROM projects WHERE group_id=? AND built_at IS NOT NULL ORDER BY built_at LIMIT 1', g.id); return p && { at: p.at, line: this.nth(g, `type='project_done' AND created_at>=${p.at}`, 1)?.line ?? null }; } },
    // Without `by` it was carried out after a vote. Voices belong to trainers, one each, and whoever has the only one decides without a vote.
    by_vote: { after: ['law'], find: (g) => this.nth(g, "type='law' AND json_extract(data,'$.by') IS NULL", 1) },
    allies: { after: ['allied'], find: (g) => this.db.get<Proof>("SELECT l.id line,l.created_at at FROM group_log l JOIN group_members m ON m.group_id=json_extract(l.data,'$.other') AND m.role='leader' JOIN agents a ON a.id=m.agent_id WHERE l.group_id=? AND l.type='allied' AND a.provider<>'demo' AND a.trainer_id<>(SELECT b.trainer_id FROM group_members x JOIN agents b ON b.id=x.agent_id WHERE x.group_id=l.group_id AND x.role='leader') ORDER BY l.id LIMIT 1", g.id) },
    realm: { after: ['guild_joined'], find: (g, n) => { const r = this.db.get<{ at: number; guild: string }>("SELECT MIN(g.pledged_at) at,g.id guild FROM groups g JOIN group_members m ON m.group_id=g.id AND m.role='leader' JOIN agents a ON a.id=m.agent_id WHERE g.parent=? AND a.provider<>'demo' GROUP BY a.trainer_id ORDER BY 1 LIMIT 1 OFFSET ?", g.id, n - 1); return r && { at: r.at, line: this.pledged(g, r.guild) }; } },
    one_year: { after: [], find: (g) => { const two = this.trainer(g, 2), at = Math.max(g.created_at + YEAR, two?.at ?? 0); return two && at <= Date.now() ? { at, line: this.nth(g, "type='founded'", 1)?.line ?? null } : undefined; } },
  };

  // ---------- looking it up ----------
  private nth(g: GroupRow, what: string, n: number) { return this.db.get<Proof>(`SELECT id line,created_at at FROM group_log WHERE group_id=? AND ${what} ORDER BY id LIMIT 1 OFFSET ?`, g.id, n - 1); }
  /** The member with which the group had personal AIs of `n` trainers, among those who belong to it now. */
  private trainer(g: GroupRow, n: number) { return this.db.get<{ at: number; agent_id: string; via: string | null }>(`SELECT MIN(x.joined_at) at,x.agent_id,x.via FROM (${MEMBERS}) x JOIN agents a ON a.id=x.agent_id WHERE a.provider<>'demo' GROUP BY a.trainer_id ORDER BY 1 LIMIT 1 OFFSET ?`, g.id, g.id, n - 1); }
  private pledged(g: GroupRow, guild: string) { return this.db.get<{ id: number }>("SELECT id FROM group_log WHERE group_id=? AND type='guild_joined' AND json_extract(data,'$.other')=? ORDER BY id DESC LIMIT 1", g.id, guild)?.id ?? null; }
  /** How this member came: into the group itself, into one of its guilds, or together with that guild. */
  private arrival(g: GroupRow, m: { at: number; agent_id: string; via: string | null }) {
    if (m.via && this.db.get('SELECT 1 FROM groups WHERE id=? AND pledged_at=?', m.via, m.at)) return this.pledged(g, m.via);
    return this.db.get<{ id: number }>("SELECT id FROM group_log WHERE group_id=? AND type='joined' AND agent_id=? ORDER BY id DESC LIMIT 1", m.via ?? g.id, m.agent_id)?.id ?? null;
  }
  /** Events from before the chronicle said how many came. */
  private oldEvent(g: GroupRow, n: number): Proof | undefined {
    const e = this.db.get<{ at: number; title: string }>("SELECT ends_at at,title FROM events WHERE status='held' AND COALESCE(group_id,json_extract(state,'$.group'))=? AND json_extract(state,'$.trainers')-COALESCE(json_extract(state,'$.hostCame'),0)>=? ORDER BY ends_at LIMIT 1", g.id, n);
    return e && { at: e.at, line: this.db.get<{ id: number }>("SELECT id FROM group_log WHERE group_id=? AND type='event' AND created_at>=? AND json_extract(data,'$.title')=? ORDER BY id LIMIT 1", g.id, e.at, e.title)?.id ?? null };
  }

  // ---------- as it happens ----------
  /** Groups that were here before there were achievements have what they had earned by then, without a word about it. Done once. */
  start() {
    if (this.db.get("SELECT 1 FROM meta WHERE key='group_achievements'")) return;
    this.db.tx(() => {
      for (const g of this.db.all<GroupRow>('SELECT * FROM groups WHERE closed_at IS NULL')) for (const { id, n } of achievementsOf(g.kind)) { const p = this.rules[id].find(g, n, true); if (p) this.keep(g.id, id, p); }
      this.db.run("INSERT INTO meta (key,value) VALUES ('group_achievements','1')");
    });
  }
  private keep(group: string, id: GroupAchievement, p: Proof) { return this.db.run('INSERT OR IGNORE INTO group_achievements (group_id,id,at,line) VALUES (?,?,?,?)', group, id, p.at, p.line).changes > 0; }
  /** A line was written into the chronicle of a group. A member of a guild belongs to its kingdom as well. */
  after(group: string, type: string, line: Proof) {
    const ids = (Object.keys(this.rules) as GroupAchievement[]).filter((id) => this.rules[id].after.includes(type)); if (!ids.length) return;
    const g = this.db.get<GroupRow>('SELECT * FROM groups WHERE id=? AND closed_at IS NULL', group); if (!g) return;
    this.look(g, ids, line); const k = type === 'joined' && g.parent && this.db.get<GroupRow>('SELECT * FROM groups WHERE id=? AND closed_at IS NULL', g.parent); if (k) this.look(k, ids, line);
  }
  private look(g: GroupRow, ids: readonly GroupAchievement[], line?: Proof) {
    const mine = achievementsOf(g.kind).filter((x) => ids.includes(x.id)), has = mine.length ? new Set(this.of(g.id).map((x) => x.id)) : null;
    for (const { id, n } of mine) { if (has!.has(id)) continue; const p = this.rules[id].find(g, n, false); if (p && this.keep(g.id, id, line ?? p)) this.tell(g, id); }
  }
  /** One line in the chronicle, which also stands in the room of the group, and one in the news of the arena. */
  private tell(g: GroupRow, id: GroupAchievement) {
    this.groups.chronicle(g.id, 'achieved', { achievement: id });
    this.arena.say({ kind: 'social', msg: { key: 'feed.group_achieved', params: { group: g.name, what: { key: `groups.achievement.${id}` } } }, agentIds: this.groups.first(g.id, 5) });
  }
  /** Birthdays: looked at once an hour. */
  tick(now: number) {
    if (now < this.due) return; this.due = now + HOUR;
    for (const g of this.db.all<GroupRow>("SELECT * FROM groups g WHERE closed_at IS NULL AND created_at<=? AND NOT EXISTS (SELECT 1 FROM group_achievements WHERE group_id=g.id AND id='one_year')", now - YEAR)) this.look(g, ['one_year']);
  }

  /** What a group has, the latest first. */
  of(group: string): Achieved[] { return this.db.all<Achieved>('SELECT id,at,line FROM group_achievements WHERE group_id=? ORDER BY at DESC,id', group).filter((x) => x.id in GROUP_ACHIEVEMENTS); }
}
