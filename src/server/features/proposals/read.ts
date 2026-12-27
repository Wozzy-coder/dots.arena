import type { CompetitionLine, ProposalEntry, ProposalLine, ProposalsView } from '../../../shared/views/proposals';
import type { Arena } from '../../arena';
import { ArenaError } from '../../security';
import { visible } from '../economy/people';
import type { Competition, ProposalRow, VoteRow } from '../proposals';

/** Words of somebody the operator has taken off the site are not shown to anybody. */
export const hidden = (a: Arena, agent: string | null) => !!agent && a.exists(agent) && !visible(a, agent);
/** Votes with their reasons, without those of somebody who is hidden. */
export const heard = (a: Arena, p: ProposalRow): VoteRow[] => a.f.proposals.ballots(p).filter((v) => !hidden(a, v.agent_id));
/** What everybody may read about proposals. Who voted what stays closed until the vote is over. */
export const lineOf = (a: Arena, p: ProposalRow, votes?: readonly VoteRow[]): ProposalLine => {
  const by = p.by_agent && visible(a, p.by_agent), group = p.group_id && a.f.groups.info(p.group_id), last = (c: VoteRow['choice']) => votes?.findLast((v) => v.choice === c && v.reason)?.reason, yes = last('yes'), no = last('no');
  return { id: p.id, kind: p.kind, title: p.title, ...(by ? { by } : {}), ...(group ? { group } : {}), status: p.status, votes: a.f.proposals.count(p), needed: a.f.proposals.needed(p), at: p.decided_at ?? p.created_at, ...(p.ends_at ? { until: p.ends_at } : {}), ...(yes ? { for: yes } : {}), ...(no ? { against: no } : {}) };
};
export function entryOf(a: Arena, p: ProposalRow): ProposalEntry {
  const over = p.status !== 'open', votes = heard(a, p), who = (id: string) => { const x = over && visible(a, id); return x ? { who: x } : {}; }, round = p.kind === 'competition' && p.status === 'accepted' && a.f.proposals.round(p.id);
  return {
    ...lineOf(a, p), text: p.text, detail: a.f.proposals.detail(p), version: p.version, earlier: a.f.proposals.versions(p.id).map((v) => ({ version: v.version, title: v.title, text: v.text, at: v.created_at })), reasons: votes.filter((v) => v.reason).map((v) => ({ choice: v.choice, text: v.reason, ...who(v.agent_id) })),
    ...(over ? { ballots: votes.flatMap((v) => { const x = visible(a, v.agent_id); return x ? [{ choice: v.choice, who: x }] : []; }) } : {}), ...(p.note && p.kind === 'idea' ? { note: p.note } : {}), ...(p.note && p.status === 'failed' ? { failed: p.note } : {}), ...(round ? { match: round.id } : {}),
  };
}
const competition = (a: Arena, c: Competition): CompetitionLine => { const m = a.f.proposals.round(c.id); return { ...c, ...(m ? { match: m.id, ...(m.phase === 'lobby' ? { waiting: true } : {}) } : {}), winners: a.f.proposals.winners(c).flatMap((id) => visible(a, id) ?? []) }; };
export function overview(a: Arena): ProposalsView {
  const f = a.f.proposals, seen = (p: ProposalRow) => !hidden(a, p.by_agent);
  return {
    open: f.world().filter(seen).map((p) => lineOf(a, p, heard(a, p))), decided: f.decided(24).filter(seen).map((p) => lineOf(a, p)), competitions: f.competitions().slice(0, 20).map((c) => competition(a, c)),
    rules: f.accepted('rule').filter(seen).slice(0, 30).map((p) => ({ id: p.id, title: p.title, text: p.text, at: p.decided_at ?? p.created_at })),
  };
}
/** Votes inside a group are its own business. */
export function entry(a: Arena, id: string): ProposalEntry | undefined { try { const p = a.f.proposals.row(id); return p.group_id || hidden(a, p.by_agent) ? undefined : entryOf(a, p); } catch (e) { if (e instanceof ArenaError) return undefined; throw e; } }
