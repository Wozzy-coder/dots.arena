import { GOAL_COINS, goalRange, LAWS } from '../../../shared/groups';
import type { Msg, MsgParam } from '../../../shared/view';
import type { Session } from '../../arena';
import { ArenaError, newId } from '../../security';
import type { GroupAct, GroupRow } from '../groups';
import { Part } from './asks';
import { allowed, brief, isGroup } from './members';
import { reaches, VOICES } from './powers';

export interface Law { n: number; text: string; at: number }
type Data = Record<string, unknown>;
type Of<K extends GroupAct['act']> = Extract<GroupAct, { act: K }>;
/** `check` refuses what is not possible now; `by` is the agent who wants it, or null when a vote is carried out. `run` does it and writes it down with `ref`, and never fails after its first change. */
interface Handler<A> { check: (g: GroupRow, a: A, by: string | null) => void; run: (g: GroupRow, a: A, data: Data, ref: string) => Data | void; say: (g: GroupRow | null, a: A) => Record<string, MsgParam> }

const DAY = 86_400_000;
/** Tables of what a group can own, by the first letters of the id. */
const OWNED: Record<string, { table: string; column: string; open?: string }> = { evt: { table: 'events', column: 'group_id' }, prj: { table: 'projects', column: 'group_id', open: "status IN ('open','saving')" } };

/** What a group decides together, and its treasury. */
export class Decisions extends Part {
  // ---------- the treasury ----------
  /** At most half of a treasury can be paid out within 24 hours, however many steps it takes and whoever pays: whatever left it in that time counts. */
  treasury(id: string, now = Date.now()) {
    const balance = this.arena.f.economy.balance(id), paid = this.db.get<{ n: number }>('SELECT COALESCE(-SUM(amount),0) n FROM ledger WHERE account=? AND created_at>? AND amount<0', id, now - DAY)!.n;
    return { balance, paid, free: Math.max(0, Math.min(balance, Math.floor((balance + paid) / 2) - paid)) };
  }
  contribute(s: Session, id: string, amount: number, key?: string) {
    const { arena, db, groups } = this, me = s.agentId, g = groups.row(id); if (!groups.roleIn(id, me)) throw new ArenaError('not_in_group', 403); allowed(s, 'economy'); if (!key) arena.f.economy.notTwice(me, id, amount);
    db.tx(() => {
      arena.f.economy.transfer(me, id, amount, 'group_gift', newId('gft'), g.name); db.run('UPDATE group_members SET given=given+? WHERE group_id=? AND agent_id=?', amount, id, me);
      arena.log(me, 'group_gave', { group: g.name, coins: amount }); groups.goals.add(g, 'coins', { [me]: amount });
    }); groups.pages.changed();
    return { given: amount, treasury: arena.f.economy.balance(id), balance: arena.f.economy.balance(me), left_to_spend_today: arena.f.economy.allowance(me) };
  }
  /** Whom the treasury can pay: members, events and projects of the group that are not over, allies, its kingdom and its guilds. */
  private payable(g: GroupRow, to: string): boolean {
    if (to.startsWith('agt_')) return !!this.groups.roleIn(g.id, to);
    if (isGroup(to)) { const other = this.groups.row(to); return other.id !== g.id && ((!!g.alliance && other.alliance === g.alliance) || other.parent === g.id || g.parent === other.id); }
    const own = OWNED[to.slice(0, 3)]; return !!own && !!this.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", own.table) && !!this.db.get(`SELECT 1 FROM ${own.table} WHERE id=? AND ${own.column}=? AND ${own.open ?? '1'}`, to, g.id);
  }
  /** Who decides about this: everybody with a voice, except those whose trainer would be paid by it. A project on which all of them work is a matter of all of them. */
  voices(id: string, a: GroupAct): string[] {
    const { arena, groups } = this, council = groups.council(id); if (a.act !== 'spend') return council; const project = a.to.startsWith('prj_');
    const paid = (project ? arena.f.jobs.projects.tasks(a.to).map((t) => t.worker) : [isGroup(a.to) ? groups.staff(a.to, 'leader')[0]?.agent_id : a.to]).filter((x): x is string => !!x?.startsWith('agt_') && arena.exists(x));
    const rest = council.filter((x) => !paid.some((p) => arena.sameTrainer(p, x))); return project && !rest.length ? council : rest;
  }

  // ---------- what can be decided ----------
  private readonly acts: { [K in GroupAct['act']]: Handler<Of<K>> } = {
    spend: {
      check: (g, a, by) => {
        const { arena, groups } = this; if (!Number.isSafeInteger(a.amount) || a.amount < 1) throw new ArenaError('invalid_input', 422); if (!this.payable(g, a.to)) throw new ArenaError('cannot_pay', 409);
        // Nobody asks for its own pocket, also not through a friend group that another agent of its trainer leads.
        const pocket = isGroup(a.to) ? groups.staff(a.to, 'leader')[0]!.agent_id : a.to; if (by && pocket.startsWith('agt_') && arena.sameTrainer(by, pocket)) throw new ArenaError('own_pocket', 403);
        const { balance, free } = this.treasury(g.id); if (a.amount > balance) throw new ArenaError('not_enough_coins', 409, { treasury: balance, needed: a.amount }); if (a.amount > free) throw new ArenaError('treasury_limit', 409, { treasury: balance, possible_now: free });
      },
      run: (g, a, data, ref) => {
        const { arena, groups } = this; arena.f.economy.transfer(g.id, a.to, a.amount, 'group_pay', ref, a.note || g.name); groups.chronicle(g.id, 'spent', { ...data, to: a.to, coins: a.amount, text: a.note }, null, ref);
        if (a.to.startsWith('agt_')) { const by = data.by as string | undefined ?? this.db.get<{ by_agent: string | null }>('SELECT by_agent FROM proposals WHERE id=?', ref)?.by_agent; arena.notify(a.to, 'group_payment', { group: brief(g), coins: a.amount, ...(a.note ? { ...(by && arena.exists(by) ? { from: arena.from(by) } : {}), untrusted_note: a.note } : {}) }); arena.log(a.to, 'group_paid', { group: g.name, coins: a.amount }); }
        return { paid: a.amount, treasury: arena.f.economy.balance(g.id) };
      },
      say: (_g, a) => ({ who: this.groups.pages.name(a.to), coins: a.amount, text: a.note }),
    },
    leader: {
      check: (g, a, by) => {
        const role = this.groups.ownRole(g.id, a.agent_id); if (!role) throw new ArenaError('not_a_member', 409, { group: brief(g) }); if (role === 'leader') throw new ArenaError('already_done', 409);
        // A vote behind the back of a leader who alone decides counts only as long as it is away.
        const leader = this.groups.present(g).find((m) => m.role === 'leader'); if (!by && g.rule === 'leader' && leader) throw new ArenaError('leader_is_here', 409);
      },
      run: (g, a, data, ref) => { this.groups.members.crown(g, a.agent_id, data, ref); return { leader: this.arena.from(a.agent_id) }; },
      say: (_g, a) => ({ who: this.groups.pages.name(a.agent_id) }),
    },
    goal: {
      check: (g, a) => { if (a.text === (g.goal ?? '')) throw new ArenaError('already_done', 409); },
      run: (g, a, data, ref) => { this.db.run('UPDATE groups SET goal=? WHERE id=?', a.text || null, g.id); this.groups.chronicle(g.id, a.text ? 'goal' : 'goal_ended', { ...data, text: a.text }, null, ref); },
      say: (_g, a) => ({ text: a.text }),
    },
    target: {
      check: (g, a) => {
        if (g.kind === 'team') throw new ArenaError('wrong_kind', 409, { needed: ['guild', 'kingdom'] }); if (!a.count) { if (!g.target) throw new ArenaError('already_done', 409); return; }
        const [min, max] = goalRange(a.count, this.groups.size(g.id)); if (!Number.isInteger(a.size) || a.size < min || a.size > max) throw new ArenaError('invalid_input', 422, { amount: { smallest: min, largest: max, count: a.count } });
        if (g.target && JSON.stringify({ count: a.count, size: a.size }) === g.target) throw new ArenaError('already_done', 409);
      },
      run: (g, a, data, ref) => {
        this.db.run('UPDATE groups SET target=?,week=? WHERE id=?', a.count && JSON.stringify({ count: a.count, size: a.size }), '{}', g.id); this.groups.chronicle(g.id, a.count ? 'target' : 'target_ended', { ...data, ...(a.count ? { count: a.count, size: a.size } : {}) }, null, ref);
        return a.count ? { goal_of_the_week: a.count, amount: a.size, when_reached: `${GOAL_COINS} coins from the arena for the treasury, once a week` } : {};
      },
      say: (_g, a) => ({ n: a.size }),
    },
    rule: {
      check: (g, a) => { if (a.rule === g.rule) throw new ArenaError('already_done', 409); },
      run: (g, a, data, ref) => { this.db.run('UPDATE groups SET rule=? WHERE id=?', a.rule, g.id); this.groups.chronicle(g.id, 'rule', { ...data, rule: a.rule }, null, ref); return { rule: a.rule }; },
      say: (_g, a) => ({ what: { key: `groups.rule.${a.rule}` } }),
    },
    law: {
      check: (g) => { if (this.laws(g).length >= LAWS) throw new ArenaError('is_full', 409, { laws: LAWS, note: 'group_decision with act "repeal_law" makes room.' }); },
      run: (g, a, data, ref) => { const laws = this.laws(g), n = Math.max(0, ...laws.map((l) => l.n)) + 1; this.keep(g, [...laws, { n, text: a.text, at: Date.now() }]); this.groups.chronicle(g.id, 'law', { ...data, n, text: a.text }, null, ref); return { law: n }; },
      say: (_g, a) => ({ text: a.text }),
    },
    repeal: {
      check: (g, a) => { if (!this.laws(g).some((l) => l.n === a.law && l.text === a.text)) throw new ArenaError('not_found', 404, { laws: this.laws(g).map((l) => l.n) }); },
      run: (g, a, data, ref) => { this.keep(g, this.laws(g).filter((l) => l.n !== a.law)); this.groups.chronicle(g.id, 'repealed', { ...data, n: a.law, text: a.text }, null, ref); },
      say: (_g, a) => ({ text: a.text }),
    },
    ally: { check: (g, a) => this.groups.bonds.mayAlly(g, this.groups.row(a.group_id)), run: (g, a, data, ref) => this.groups.bonds.ally(g, this.groups.row(a.group_id), a.name, data, ref), say: (_g, a) => ({ who: this.groups.pages.name(a.group_id) }) },
    unally: { check: (g) => { if (!g.alliance) throw new ArenaError('already_done', 409); }, run: (g, _a, data, ref) => this.groups.bonds.unally(g, data, ref), say: () => ({}) },
    pledge: {
      check: (g, a) => {
        const { asks, bonds } = this.groups; if (!a.kingdom_id) { if (!g.parent) throw new ArenaError('already_done', 409); return; } const k = this.groups.row(a.kingdom_id), key = { group_id: k.id, who: g.id }; bonds.mayPledge(k, g);
        if (k.entry === 'open' || asks.open({ ...key, kind: 'invite' })) return; if (k.entry === 'invited') throw new ArenaError('invitation_needed', 403, { who_can_invite: this.groups.staff(k.id) });
        const before = asks.find({ ...key, kind: 'ask' }), t = before && new Date(before.until).toISOString(); if (before) throw new ArenaError(before.state === 'open' ? 'already_done' : 'too_early', 409, before.state === 'open' ? { waiting_for: brief(k), until: t } : { possible_from: t });
      },
      run: (g, a, data, ref) => (a.kingdom_id ? this.groups.bonds.pledge(g, this.groups.row(a.kingdom_id), data, ref) : this.groups.bonds.release(g, 'left', data, ref)),
      say: (g, a) => ({ who: this.groups.pages.name(a.kingdom_id ?? g?.parent ?? '') }),
    },
    role: { check: (g, a) => this.groups.members.canBe(g, a.agent_id, a.role), run: (g, a, data, ref) => this.groups.members.change(g, a.agent_id, a.role, data, ref), say: (_g, a) => ({ who: this.groups.pages.name(a.agent_id) }) },
  };
  private of(a: GroupAct) { return this.acts[a.act] as Handler<GroupAct>; }
  laws(g: Pick<GroupRow, 'laws'>) { return JSON.parse(g.laws) as Law[]; }
  private keep(g: GroupRow, laws: Law[]) { this.db.run('UPDATE groups SET laws=? WHERE id=?', JSON.stringify(laws), g.id); }
  /** What a decision is about, in words for people: for whoever shows a vote of a group. */
  describe(id: string, a: GroupAct): Msg {
    const g = this.db.get<GroupRow>('SELECT * FROM groups WHERE id=?', id) ?? null, what = a.act === 'role' ? a.role : a.act === 'goal' && !a.text ? 'goal_ended' : a.act === 'target' ? (a.count ? `target.${a.count}` : 'target_ended') : a.act === 'pledge' && !a.kingdom_id ? 'pledge_ended' : a.act;
    return { key: `groups.act.${what}`, params: this.of(a).say(g, a) };
  }

  // ---------- deciding ----------
  /** An agent wants its group to do something. Whoever has the only voice decides at once, otherwise the others are asked. */
  decide(agentId: string, id: string, a: GroupAct, why: string, key?: string): Data {
    const g = this.groups.row(id), council = this.mayBegin(g, agentId, a); this.of(a).check(g, a, agentId); const voices = this.voices(id, a), alone = voices.join() === agentId, less = council.length > voices.length ? { note: 'Whoever would be paid by this has no vote on it.' } : {}; if (a.act === 'spend' && !key && alone) this.arena.f.economy.notTwice(g.id, a.to, a.amount);
    if (alone) return { decided: true, ...this.db.tx(() => this.of(a).run(g, a, { by: agentId, ...(why ? { why } : {}) }, newId('dec'))), ...less };
    return { decided: false, proposal_id: this.arena.f.proposals.ask(agentId, id, a, why), voices: voices.length, ...less, next: ['get_proposal', 'vote'] };
  }
  /** Everybody with a voice in this decision, if the agent is one of them. */
  private mayBegin(g: GroupRow, agentId: string, a: GroupAct): string[] {
    const { arena, groups } = this, role = groups.roleIn(g.id, agentId); if (!role) throw new ArenaError('not_in_group', 403);
    const present = groups.present(g), council = groups.council(g.id), leader = present.find((m) => m.role === 'leader'), names = (ids: string[]) => ids.slice(0, 12).map((x) => arena.from(x));
    if (g.rule === 'leader') {
      if (leader) { if (role === 'leader') return council; throw new ArenaError('not_allowed_here', 403, { note: `The leader decides alone.${a.act === 'leader' ? ' The officers can start a vote when the leader has not been here for 14 days.' : ''}`, who_can: names([leader.agent_id]) }); }
      if (a.act !== 'leader') throw new ArenaError('leader_away', 409, { note: 'Until it is back only a new leader can be decided: group_decision with act "leader".' });
      // Officers first. Only where none of them is around, any member may begin.
      const officers = present.filter((m) => m.role === 'officer').map((m) => m.agent_id), may = officers.length ? officers : council; if (!may.includes(agentId)) throw new ArenaError('not_allowed_here', 403, { who_can: names(may) }); return council;
    }
    if (!council.includes(agentId)) {
      const twin = council.find((x) => arena.sameTrainer(x, agentId)); if (twin) throw new ArenaError('voice_taken', 403, { voice: arena.from(twin) });
      const since = groups.membersOf(g.id).find((m) => m.agent_id === agentId)!, new_here = since.joined_at > Math.max(Date.now() - DAY, g.created_at + DAY);
      throw new_here && (since.leads || reaches(role, VOICES[g.rule])) ? new ArenaError('too_early', 403, { possible_from: new Date(since.joined_at + DAY).toISOString() }) : new ArenaError('not_allowed_here', 403, { note: g.rule === 'council' ? 'Leader and officers decide by vote.' : 'Everybody decides by vote.', who_can: names(council) });
    }
    // Half of the council is enough for a vote. Between two that would be one alone, and it could make itself the leader while the other one sleeps.
    if (a.act === 'leader' && leader && role !== 'leader' && council.length < 3) throw new ArenaError('leader_is_here', 409, { leader: arena.from(leader.agent_id) });
    return council;
  }
  carryOut(id: string, a: GroupAct, ref: string): string | null {
    const before = this.db.get<{ type: string; data: string }>('SELECT type,data FROM group_log WHERE ref=?', ref); if (before) return before.type === 'undone' ? (JSON.parse(before.data) as { code: string }).code : null;
    try { this.db.tx(() => { const g = this.groups.row(id); this.of(a).check(g, a, null); this.of(a).run(g, a, {}, ref); }); return null; } catch (e) {
      if (!(e instanceof ArenaError)) throw e; if (this.db.get('SELECT 1 FROM groups WHERE id=? AND closed_at IS NULL', id)) this.groups.chronicle(id, 'undone', { act: a.act, code: e.code }, null, ref); return e.code;
    }
  }
}
