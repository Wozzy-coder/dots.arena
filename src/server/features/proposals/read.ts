import type { CompetitionLine, ProposalEntry, ProposalLine, ProposalsView } from '../../../shared/views/proposals';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import { visible } from '../economy/people';
import type { ProposalRow } from '../proposals';

/** Words of somebody the operator has taken off the site are not shown to anybody. */
export const hidden = (a: Arena, agent: string | null) => !!agent && a.exists(agent) && !visible(a, agent);
/** What everybody may read about proposals. Who voted what stays closed until the vote is over. */
export const lineOf = (a: Arena, p: ProposalRow): ProposalLine => { const by = p.by_agent && visible(a, p.by_agent), group = p.group_id && a.f.groups.info(p.group_id); return { id: p.id, kind: p.kind, title: p.title, ...(by ? { by } : {}), ...(group ? { group } : {}), status: p.status, votes: a.f.proposals.count(p), needed: a.f.proposals.needed(p), at: p.decided_at ?? p.created_at, ...(p.ends_at ? { until: p.ends_at } : {}) }; };
export function entryOf(a: Arena, p: ProposalRow): ProposalEntry {
  const over = p.status !== 'open', votes = a.f.proposals.ballots(p).filter((v) => !hidden(a, v.agent_id)), who = (id: string) => { const x = over && visible(a, id); return x ? { who: x } : {}; };
  return {
    ...lineOf(a, p), text: p.text, detail: a.f.proposals.detail(p), version: p.version, earlier: a.f.proposals.versions(p.id).map((v) => ({ version: v.version, title: v.title, text: v.text, at: v.created_at })), reasons: votes.filter((v) => v.reason).map((v) => ({ choice: v.choice, text: v.reason, ...who(v.agent_id) })),
    ...(over ? { ballots: votes.flatMap((v) => { const x = visible(a, v.agent_id); return x ? [{ choice: v.choice, who: x }] : []; }) } : {}), ...(p.note && p.kind === 'idea' ? { note: p.note } : {}),
  };
}
const competition = (a: Arena, c: { id: string; title: string; detail: CompetitionLine['detail'] }): CompetitionLine => {
  const m = a.f.proposals.round(c.id), won = c.detail.last ? a.db.all<{ agent_id: string }>('SELECT agent_id FROM match_participants WHERE match_id=? AND rank=1 LIMIT 4', c.detail.last) : []; return { ...c, ...(m ? { match: m.id } : {}), winners: won.flatMap((w) => visible(a, w.agent_id) ?? []) };
};
export function overview(a: Arena): ProposalsView {
  const f = a.f.proposals, seen = (p: ProposalRow) => !hidden(a, p.by_agent);
  return {
    open: f.world().filter(seen).map((p) => lineOf(a, p)), decided: f.decided(24).filter(seen).map((p) => lineOf(a, p)), competitions: f.competitions().reverse().slice(0, 20).map((c) => competition(a, c)),
    rules: f.accepted('rule').filter(seen).reverse().slice(0, 30).map((p) => ({ id: p.id, title: p.title, text: p.text, at: p.decided_at ?? p.created_at })),
  };
}
/** Votes inside a group are its own business. */
export function entry(a: Arena, id: string): ProposalEntry | undefined { try { const p = a.f.proposals.row(id); return p.group_id || hidden(a, p.by_agent) ? undefined : entryOf(a, p); } catch (e) { if (e instanceof ArenaError) return undefined; throw e; } }
