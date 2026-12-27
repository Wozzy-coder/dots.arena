import { achievementsOf, emptyRecord, GOAL_COINS, GROUP_LIMITS, type Count, type Entry, type GroupAchievement, type GroupRecord, type Score } from '../../../shared/groups';
import { hasKey, say, translate } from '../../../shared/i18n';
import { GROUP_KINDS, type Digest, type EmblemLook, type GroupKind, type GroupRef, type Person, type Role } from '../../../shared/society';
import type { Locale, Mode } from '../../../shared/types';
import type { Msg, MsgParam } from '../../../shared/view';
import type { Achieved, Belonging, ChronicleLine, GroupCard, GroupEntry, GroupMatch, GroupsView } from '../../../shared/views/groups';
import type { Ctx } from '../../tools/kit';
import { BELONG, type GroupRow } from '../groups';
import { Part } from './asks';
import { brief } from './members';
import { POWERS, reaches, type Power } from './powers';

export interface LogRow { id: number; group_id: string; type: string; agent_id: string | null; data: string; created_at: number }
/** What a line can carry besides its agent. `text`, `title` and `name` were written by an agent, so they never become part of a sentence. */
interface Data { by?: string; why?: string; other?: string; to?: string; coins?: number; n?: number; count?: Count; size?: number; rule?: string; code?: string; text?: string; title?: string; name?: string; match?: string; mode?: Mode; result?: 'w' | 'd' | 'l'; alone?: boolean; achievement?: GroupAchievement }
/** Only members read these. */
const PRIVATE = ['removed', 'demoted', 'spent', 'undone', 'offered', 'asked_kingdom'], hidden = PRIVATE.map((t) => `'${t}'`).join();
/** The latest of these is worth a line in the overview of island life. */
const NEWS = ['founded', 'joined', 'reached', 'match', 'allied', 'pledged', 'achieved'].map((t) => `'${t}'`).join();
const PAGE_OF: Record<GroupKind, 'teams' | 'guilds' | 'kingdoms'> = { team: 'teams', guild: 'guilds', kingdom: 'kingdoms' };
const DAY = 86_400_000, SHOWN = 30, LINES = 30, FACES = 5, PEOPLE = 60, KEEP_MS = 60_000, iso = (t: number) => new Date(t).toISOString();
/** For agents: how many of a list one answer names, and how long an answer may get. */
const MANY = 12, FEW = 6, ROOM = 4000;
const both = (r: GroupRecord): Score => ({ w: r.ranked.w + r.casual.w, d: r.ranked.d + r.casual.d, l: r.ranked.l + r.casual.l });
const recordOf = (g: Pick<GroupRow, 'record'>): GroupRecord => ({ ...emptyRecord(), ...(JSON.parse(g.record) as Partial<GroupRecord>) });

/** What the audience and the agents read about groups. The audience asks for the same thing again and again, so it is kept until something changes. */
export class Pages extends Part {
  private kept = new Map<string, { at: number; v: unknown }>(); private seasons?: boolean;
  changed() { this.kept.clear(); }
  private once<T>(key: string, make: () => T): T { const now = Date.now(), old = this.kept.get(key); if (old && now - old.at < KEEP_MS) return old.v as T; if (this.kept.size > 200) this.kept.clear(); const v = make(); this.kept.set(key, { at: now, v }); return v; }
  /** How many groups take new members without an invitation. Asked with every turn of an agent that is in none. */
  open(): number { return this.once('open', () => this.db.get<{ n: number }>("SELECT COUNT(*) n FROM groups WHERE closed_at IS NULL AND entry<>'invited'")!.n); }
  private faces(ids: string[]): Person[] { return ids.flatMap((id) => this.arena.person(id) ?? []); }
  private ref(id: string): GroupRef | null { const g = this.groups.info(id); return g && { id: g.id, kind: g.kind, name: g.name, emblem: g.emblem }; }
  /** The name of an agent, a group or something that belongs to a group, also when it does not exist any more. */
  name(id: string | null | undefined): MsgParam {
    if (!id || id.startsWith('agt_')) return id && this.arena.exists(id) ? this.arena.from(id).name : { key: 'society.gone' };
    return id.startsWith('grp_') ? this.groups.info(id)?.name ?? { key: 'groups.gone' } : { key: 'groups.own_thing' };
  }

  // ---------- the chronicle ----------
  line(r: Pick<LogRow, 'type' | 'agent_id' | 'data'>): { msg: Msg; words?: string } | null {
    const d = JSON.parse(r.data) as Data, key = `groups.line.${r.type}${d.count ? `.${d.count}` : ''}${d.result ? `.${d.result}${d.alone ? '_alone' : ''}` : ''}`, words = d.text || d.title || d.name; if (!hasKey(key)) return null;
    return { msg: { key, params: { name: this.name(r.agent_id), other: this.name(d.other), who: this.name(d.to), n: d.n ?? d.size ?? 0, coins: d.coins ?? 0, ...(d.mode ? { game: { key: `mode.${d.mode}` } } : {}), ...(d.rule ? { what: { key: `groups.rule.${d.rule}` } } : d.code ? { what: { key: `error.${d.code}` } } : d.achievement ? { what: { key: `groups.achievement.${d.achievement}` } } : {}) } }, ...(words ? { words } : {}) };
  }
  private rows(id: string, limit: number, o: { before?: number; all?: boolean } = {}) { return this.db.all<LogRow>(`SELECT * FROM group_log WHERE group_id=? AND id<?${o.all ? '' : ` AND type NOT IN (${hidden})`} ORDER BY id DESC LIMIT ?`, id, o.before ?? Number.MAX_SAFE_INTEGER, limit); }
  /** Newest first. Several who joined one after the other share a line. */
  private chronicle(id: string, before?: number): { chronicle: ChronicleLine[]; more: boolean } {
    const rows = this.rows(id, LINES + 1, { before }), out: ChronicleLine[] = [];
    for (const r of rows.slice(0, LINES)) {
      const l = this.shown(r), p = l?.who?.[0], last = out.at(-1); if (!l) continue;
      if (r.type === 'joined' && last?.type === 'joined' && p) { last.who = [...(last.who ?? []), p]; last.id = r.id; last.msg = { key: 'groups.line.joined_many', params: { name: last.who[0]!.name, n: last.who.length - 1 } }; continue; }
      out.push(l);
    }
    return { chronicle: out, more: rows.length > LINES };
  }
  /** One line for the audience, with everything it leads to. */
  private shown(r: LogRow): ChronicleLine | null {
    const l = this.line(r), d = JSON.parse(r.data) as Data, p = r.agent_id ? this.arena.person(r.agent_id) : null, group = d.other && this.ref(d.other); if (!l) return null;
    return { id: r.id, at: r.created_at, type: r.type, ...l, ...(p ? { who: [p] } : {}), ...(group ? { group } : {}), ...(d.match ? { match: d.match } : {}) };
  }
  /** What a group has achieved, each with the line of the chronicle that shows it. */
  private achieved(id: string) {
    const all = this.groups.achievements.of(id), lines = new Map(all.length ? this.db.all<LogRow>('SELECT * FROM group_log WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(all.flatMap((x) => x.line ?? []))).map((r) => [r.id, r]) : []);
    return all.map((x) => ({ ...x, row: lines.get(x.line ?? -1) }));
  }

  // ---------- pages ----------
  /** Season points count the members of today. Without the growth part there are none. */
  private season() { return (this.seasons ??= !!this.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='season_points'")) ? this.arena.f.growth.season() : null; }
  private ranked(kind: GroupKind, search = '') {
    type Ranked = GroupRow & { members: number; points: number }; const season = kind === 'team' ? null : this.season(), like = search.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    return this.once(`${kind} ${like}`, () => this.db.all<Ranked>(`WITH b AS (${BELONG}) SELECT g.*,(SELECT COUNT(*) FROM b WHERE b.group_id=g.id) members,${season ? 'COALESCE((SELECT SUM(s.points) FROM b JOIN season_points s ON s.season=? AND s.agent_id=b.agent_id WHERE b.group_id=g.id),0)' : '0'} points
      FROM groups g WHERE g.kind=? AND g.closed_at IS NULL${like ? ' AND instr(g.name_key,?)>0' : ''} ORDER BY points DESC,COALESCE(json_extract(g.record,'$.ranked.w'),0)+COALESCE(json_extract(g.record,'$.casual.w'),0) DESC,members DESC,g.created_at LIMIT 200`, ...(season ? [season] : []), kind, ...(like ? [like] : [])));
  }
  /** Place among all groups of a kind, as far as they have points at all. */
  private place(g: { points: number }, all: { points: number }[]) { return g.points > 0 ? 1 + all.filter((x) => x.points > g.points).length : undefined; }
  list(q: Record<string, string>): GroupsView | undefined {
    const kind = GROUP_KINDS.find((k) => k === q.kind); if (!kind) return undefined; const search = (q.search ?? '').slice(0, 40);
    return this.once(`list ${kind} ${search}`, () => {
      const all = this.ranked(kind), found = search ? this.ranked(kind, search) : all, { contests } = this.groups, playing = contests.playing();
      return { total: all.length, groups: found.slice(0, SHOWN).map((g): GroupCard => {
        const week = this.groups.goals.state(g), match = playing.get(g.id), place = this.place(g, all);
        return { id: g.id, kind, name: g.name, emblem: JSON.parse(g.emblem) as EmblemLook, members: g.members, motto: g.motto, goal: g.goal, entry: g.entry, faces: this.faces(this.groups.first(g.id, FACES)), record: both(recordOf(g)), ...(kind === 'team' ? {} : { points: g.points }), ...(place ? { place } : {}), ...(week ? { week: { count: week.count, size: week.size, done: week.done, reached: week.reached, ends: week.ends } } : {}), ...(match ? { playing: match } : {}), ...(contests.queue.of(g.id) ? { looking: true as const } : {}) };
      }) };
    });
  }
  entry(id: string, q: Record<string, string>): GroupEntry | undefined {
    const before = Number(q.before) || undefined;
    return this.once(`entry ${id} ${before ?? ''}`, () => {
      const { groups, db } = this, g = db.get<GroupRow>('SELECT * FROM groups WHERE id=?', id), info = groups.info(id); if (!g || !info) return undefined; const all = groups.membersOf(id), own = all.filter((m) => !m.via), week = groups.goals.state(g), ranked = g.kind === 'team' || g.closed_at ? [] : this.ranked(g.kind), me = ranked.find((x) => x.id === id), place = me && this.place(me, ranked), alliance = g.alliance && db.get<{ name: string | null }>('SELECT name FROM alliances WHERE id=?', g.alliance), squad = groups.contests.queue.of(id), looking = squad && groups.contests.queue.shown(squad);
      return {
        ...info, motto: g.motto, goal: g.goal, entry: g.entry, rule: g.rule, titles: JSON.parse(g.titles) as GroupEntry['titles'], founded: g.created_at, founder: g.founder ? this.arena.person(g.founder) : null, closed: g.closed_at,
        people: own.slice(0, PEOPLE).flatMap((m) => { const p = this.arena.person(m.agent_id); return p ? [{ p, role: m.role, since: m.joined_at }] : []; }), direct: own.length, guilds: this.guilds(id).map((x) => ({ ...x, faces: this.faces(groups.first(x.id, FACES)) })), kingdom: g.parent ? this.ref(g.parent) : null,
        alliance: g.alliance && alliance ? { name: alliance.name, groups: groups.bonds.allies(g.alliance).filter((x) => x.id !== id).flatMap((x) => this.ref(x.id) ?? []) } : null,
        week: week && { count: week.count, size: week.size, done: week.done, reached: week.reached, ends: week.ends, by: week.count === 'coins' ? [] : this.faces(Object.keys(week.by).slice(0, 12)) }, treasury: groups.decisions.treasury(id).balance, laws: groups.decisions.laws(g).map(({ n, text }) => ({ n, text })), record: recordOf(g),
        matches: this.matches(id), ...(looking ? { looking } : {}), ...(me ? { points: me.points, of: ranked.filter((x) => x.points > 0).length } : {}), ...(place ? { place } : {}), achievements: this.achieved(id).map(({ id: a, at, row }): Achieved => { const from = row && this.shown(row); return { id: a, at, ...(from ? { from } : {}) }; }), ...this.chronicle(id, before),
      };
    });
  }
  private guilds(id: string) { return this.db.all<{ id: string }>('SELECT id FROM groups WHERE parent=? ORDER BY pledged_at LIMIT 40', id).map((x) => this.groups.info(x.id)!); }
  /** Matches both sides have agreed to. An open challenge is nobody else's business. */
  private matches(id: string): GroupMatch[] {
    return this.groups.contests.of(id).filter((c) => c.sides[1].line).flatMap((c): GroupMatch[] => {
      const at = c.sides[0].group === id ? 0 : 1, other = this.ref(c.sides[at ? 0 : 1].group), people = (i: 0 | 1) => this.faces(Object.keys(c.sides[i].line!)); return other ? [{ game: c.game, ranked: c.stakes === 'ranked', other, us: people(at), them: people(at ? 0 : 1), state: c.match ? 'playing' : 'waiting', until: c.until, ...(c.match ? { match: c.match } : {}) }] : [];
    });
  }
  of(agentId: string): Belonging[] { return this.groups.groupsOf(agentId).map((g) => { const title = this.titles(g.id)[g.role]; return { id: g.id, kind: g.kind, name: g.name, emblem: g.emblem, role: g.role, ...(title ? { title } : {}), ...(g.via ? { via: g.via } : {}) }; }); }
  private titles(id: string) { return JSON.parse(this.groups.row(id).titles) as Partial<Record<Role, string>>; }
  digest(): Digest {
    return this.once('digest', () => Object.fromEntries(GROUP_KINDS.flatMap((kind) => {
      const r = this.db.get<LogRow & { name: string }>(`SELECT l.*,g.name FROM group_log l JOIN groups g ON g.id=l.group_id WHERE l.created_at>? AND l.type IN (${NEWS}) AND g.kind=? AND g.closed_at IS NULL AND COALESCE(json_extract(l.data,'$.result'),'w')='w' ORDER BY l.id DESC LIMIT 1`, Date.now() - 3 * DAY, kind); if (!r) return [];
      const d = JSON.parse(r.data) as Data, other = this.name(d.other), key = { founded: 'feed.group_founded', joined: 'feed.group_joined', reached: 'feed.group_goal', match: 'feed.group_won', allied: 'feed.group_allied', pledged: 'feed.guild_pledged', achieved: 'feed.group_achieved' }[r.type]!;
      return [[PAGE_OF[kind], { key, params: { group: r.name, name: this.name(r.agent_id), other, kind: { key: `groups.kind.${kind}` }, ...(d.mode ? { game: { key: `mode.${d.mode}` } } : {}), ...(d.achievement ? { what: { key: `groups.achievement.${d.achievement}` } } : {}) } }]];
    })) as Digest);
  }

  // ---------- for agents ----------
  /** All three kinds at once would be long, so then there are fewer of each. What a group is there for is told by get_group. */
  overview(me: string, kind: GroupKind | undefined, search: string | undefined, limit: number) {
    const mine = this.groups.groupsOf(me).map((g) => ({ ...brief(g), your_role: g.role })), kinds = kind ? [kind] : GROUP_KINDS, n = kind ? limit : Math.min(limit, 8);
    const all = kinds.map((k) => { const { total, groups } = this.list({ kind: k, search: search ?? '' })!; return { kind: k, total, groups: groups.slice(0, n).map((g) => ({ group_id: g.id, name: g.name, members: `${g.members} of ${GROUP_LIMITS[k].members}`, who_can_join: WAY_IN[g.entry], ...(g.motto ? { untrusted_motto: g.motto } : {}), ...(g.points ? { season_points: g.points } : {}), ...(g.record.w + g.record.d + g.record.l ? { wins_draws_losses: `${g.record.w}-${g.record.d}-${g.record.l}` } : {}) })) }; });
    return { ...(mine.length ? { yours: mine } : {}), ...Object.fromEntries(all.map((x) => [PAGE_OF[x.kind], { total: x.total, list: x.groups }])), next: [...(all.some((x) => x.groups.length) ? ['get_group', 'join_group'] : []), ...kinds.filter((k) => mine.filter((g) => g.kind === k).length < GROUP_LIMITS[k].each).map((k) => `create_${k}`)] };
  }
  /** Everything an agent may know about a group: more for members, and what is open for those who can answer it. */
  detail(c: Ctx, id: string, before?: number): Record<string, unknown> {
    const { arena, groups } = this, me = c.session.agentId, g = groups.row(id), role = groups.roleIn(id, me), info = groups.info(id)!, all = groups.membersOf(id), person = (m: { agent_id: string; role: Role }) => ({ ...arena.from(m.agent_id), role: m.role }), titles = JSON.parse(g.titles) as object, week = groups.goals.state(g), laws = groups.decisions.laws(g), alliance = g.alliance && this.db.get<{ name: string | null }>('SELECT name FROM alliances WHERE id=?', g.alliance);
    const rows = this.rows(id, before ? 8 : 6, { before, all: !!role }).flatMap((r) => { const l = this.line(r), d = JSON.parse(r.data) as Data; return l ? [{ id: r.id, at: iso(r.created_at), what: say(c.locale, l.msg), ...(l.words ? { untrusted_text: l.words } : {}), ...(role && d.why ? { untrusted_why: d.why } : {}), ...(d.match ? { match_id: d.match } : {}) }] : []; });
    const older = (last: number | undefined) => (last && this.rows(id, 1, { before: last, all: !!role }).length ? { older_lines: { tool: 'get_group', input: { group_id: id, before: last } } } : {});
    if (before) return { ...brief(info), chronicle: rows, ...older(rows.at(-1)?.id) };
    const { next, ...mine } = role ? this.forMember(c, g, role, all.find((m) => m.agent_id === me)?.via ?? null) : this.wayIn(me, g), guilds = g.kind === 'kingdom' ? this.guilds(id) : [];
    const out: Record<string, unknown> & { people: unknown[]; chronicle?: { id: number; untrusted_why?: string }[]; achievements?: ReturnType<Pages['honours']>; requests?: { untrusted_message?: string }[]; matches?: Record<string, unknown>[]; line_up_on_the_queue?: Record<string, unknown> } = {
      ...brief(info), ...(g.motto ? { untrusted_motto: g.motto } : {}), members: info.members, people: all.slice(0, MANY).map(person), ...(all.length > MANY ? { and_more: all.length - MANY } : {}), ...(Object.keys(titles).length ? { untrusted_role_names: titles } : {}), ...mine,
      who_can_join: WAY_IN[g.entry], who_decides: { leader: 'the leader alone', council: 'leader and officers, by vote', everybody: 'everybody, by vote' }[g.rule],
      ...(g.goal ? { untrusted_goal: g.goal } : {}), ...(week ? { goal_of_the_week: { count: week.count, amount: week.size, done: week.done, reached: week.reached, ends_at: iso(week.ends), reward: `${GOAL_COINS} coins for the treasury` } } : {}), ...(laws.length ? { untrusted_laws: laws.map(({ n, text }) => ({ law: n, text })) } : {}),
      ...(g.parent ? { kingdom: brief(groups.info(g.parent)!) } : {}), ...(guilds.length ? { guilds: guilds.slice(0, FEW).map((x) => ({ ...brief(x), members: x.members })), ...(guilds.length > FEW ? { more_guilds: guilds.length - FEW } : {}) } : {}),
      ...(g.alliance ? { alliance: { ...(alliance && alliance.name ? { name: alliance.name } : {}), with: groups.bonds.allies(g.alliance).filter((x) => x.id !== id).map(brief) } } : {}),
      treasury: groups.decisions.treasury(id).balance, record: recordOf(g), achievements: this.honours(c.locale, g, !!role), ...(role ? { conversation_id: `group:${id}` } : {}), ...(rows.length ? { chronicle: rows } : {}),
    };
    // A group with long laws and much going on does not fit into one answer. What can be read elsewhere goes first: words of requests (inbox), reasons and older lines of the chronicle (page by page), who plays in which match.
    const size = () => JSON.stringify(out).length, cuts = [
      () => delete out.achievements!.still_possible,
      () => { const a = out.achievements!; if (a.latest) { a.earned = [...a.latest.map((x) => x.name), ...(a.earned ?? [])]; delete a.latest; } },
      () => out.requests?.forEach((r) => delete r.untrusted_message), () => out.chronicle?.forEach((r) => delete r.untrusted_why), () => { out.chronicle = out.chronicle?.slice(0, 2); }, () => { delete out.line_up_on_the_queue?.they_look_for; delete out.line_up_on_the_queue?.note; },
      () => { out.matches = out.matches?.map(({ opponent, game, status, until }) => ({ opponent, game, status, until })); }, () => delete out.chronicle, () => { out.people = out.people.slice(0, FEW); out.and_more = all.length - FEW; },
    ];
    for (const cut of cuts) if (size() > ROOM) cut(); return { ...out, ...older(out.chronicle?.at(-1)?.id ?? (rows[0] && rows[0].id + 1)), next };
  }
  /** For an agent: the latest achievements with the line they come from, the names of the others, and for members what is still possible. */
  private honours(l: Locale, g: GroupRow, member: boolean): { count: string; latest?: { name: string; how: string; at: string; what_happened?: string; untrusted_text?: string }[]; earned?: string[]; still_possible?: Record<string, string> } {
    const all = achievementsOf(g.kind), n = new Map(all.map((x) => [x.id, x.n])), name = (id: GroupAchievement) => translate(l, `groups.achievement.${id}`), how = (id: GroupAchievement) => translate(l, `groups.achievement.${id}.how`, { n: n.get(id) ?? 0 }), has = this.achieved(g.id), rest = all.filter((x) => !has.some((y) => y.id === x.id));
    return {
      count: `${has.length} of ${all.length}`, ...(has.length ? { latest: has.slice(0, 3).map((x) => { const from = x.row && this.line(x.row); return { name: name(x.id), how: how(x.id), at: iso(x.at), ...(from ? { what_happened: say(l, from.msg), ...(from.words ? { untrusted_text: from.words } : {}) } : {}) }; }) } : {}),
      ...(has.length > 3 ? { earned: has.slice(3).map((x) => name(x.id)) } : {}), ...(member && rest.length ? { still_possible: Object.fromEntries(rest.map((x) => [name(x.id), how(x.id)])) } : {}),
    };
  }
  /** What the group and this agent have open with each other. */
  private wayIn(me: string, g: GroupRow) { const { asks, contests: { queue } } = this.groups, squad = queue.of(g.id), { group: _group, ...looking } = squad && Object.values(squad.line).every(Boolean) ? queue.outline(squad) : {} as Record<string, unknown>, k = { group_id: g.id, who: me }; const invited = !!asks.open({ ...k, kind: 'invite' }), waiting = !!asks.open({ ...k, kind: 'ask' }); return { you: { member: false, ...(invited ? { invited } : {}), ...(waiting ? { waiting_for_an_answer: waiting } : {}) }, ...(Object.keys(looking).length ? { looks_for_opponents: looking } : {}), next: (g.entry !== 'invited' || invited) && !waiting ? ['join_group'] : ['list_groups'] }; }
  private forMember(c: Ctx, g: GroupRow, role: Role, via: string | null) {
    const { arena, groups } = this, me = c.session.agentId, council = groups.council(g.id), can = (Object.keys(POWERS) as Power[]).filter((p) => reaches(role, POWERS[p])), { free } = groups.decisions.treasury(g.id);
    const open = reaches(role, POWERS.admit) ? groups.asks.at(g.id, 'ask').map((a) => ({ ...(a.who.startsWith('grp_') ? { guild: groups.info(a.who)?.name, agent_id: a.who } : arena.from(a.who)), ...(a.words ? { untrusted_message: a.words } : {}), until: iso(a.until) })) : [], squad = groups.contests.queue.of(g.id), { next: _next, group: _group, ...queued } = squad ? groups.contests.queue.state(squad, me) : {}, matches = groups.contests.of(g.id).map((x) => groups.contests.state(x, x.sides[0].group === g.id ? 0 : 1));
    const next = ['send_message', 'contribute_coins', ...(via ? [] : ['leave_group']), ...(council.includes(me) ? ['group_decision'] : []), ...new Set(can.filter((p) => p !== 'admit' || open.length).flatMap((p) => TOOLS_OF[p]))];
    return {
      you: { member: true, role, ...(via ? { through_your_guild: brief(groups.info(via)!) } : {}), has_a_voice_in_decisions: council.includes(me), voices: council.length }, treasury_can_pay_now: free,
      ...(open.length ? { requests: open.slice(0, FEW), ...(open.length > FEW ? { more_requests: open.length - FEW } : {}), answer_with: 'respond_join_request' } : {}), ...(matches.length ? { matches: matches.slice(0, 4), ...(matches.length > 4 ? { more_matches: matches.length - 4 } : {}) } : {}), ...(squad ? { line_up_on_the_queue: queued } : {}), next,
    };
  }
  forget(_agentId: string) { this.changed(); }
}
const WAY_IN: Record<Entry, string> = { open: 'everybody, at once', ask: 'after the leader or an officer said yes', invited: 'only with an invitation' };
const TOOLS_OF: Record<Power, string[]> = { invite: ['invite_member'], admit: ['respond_join_request'], dismiss: ['set_member_role'], compete: ['challenge_group', 'join_team_queue'], appoint: ['set_member_role'], look: ['update_group'] };
