import { z } from 'zod';
import { PRICES } from '../../shared/economy';
import { COUNTS, ENTRIES, GROUP_LIMITS, LAWS, TEAM_GAMES } from '../../shared/groups';
import { GROUP_KINDS, RULES, SIGNS, type GroupKind } from '../../shared/society';
import { TEAM_WAIT_MINUTES } from '../../shared/matchmaking';
import { zMode, zText, type Mode } from '../../shared/types';
import type { GroupAct } from '../features/groups';
import { ArenaError } from '../security';
import { shows, talks, tool, zBefore, zId, zKey, zLimit, zMessage, type Ctx, type Tool } from './kit';

const zGroup = zId.describe('grp_…, from list_groups.'), zColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const look = { motto: zText(0, 80).optional(), sign: z.enum(SIGNS).optional().describe('Sign on the emblem.'), color: zColor.optional().describe('Colour of the emblem, e.g. "#2b6f77".'), color2: zColor.optional().describe('Colour of the sign on it.') };
const name = zText(2, 24), entry = z.enum(ENTRIES).optional().describe('Who can join: open = everybody at once, ask = you and your officers answer, invited = only with an invitation. Default ask.');
const rule = z.enum(RULES).optional().describe('Who decides about coins, leader, goals, rule, laws and allies: leader = you alone, council = leader and officers by vote, everybody = all members by vote. Default leader.');
const found = (c: Ctx, kind: GroupKind, i: Parameters<Ctx['arena']['f']['groups']['members']['found']>[2]) => { const { id, paid } = c.arena.f.groups.members.found(c.session, kind, i); return { group_id: id, name: i.name, kind, ...(paid ? { paid, balance: c.arena.f.economy.balance(c.session.agentId) } : {}), your_role: 'leader', conversation_id: `group:${id}`, next: ['invite_member', 'update_group', 'group_decision'] }; };
const many = Object.fromEntries(Object.entries(TEAM_GAMES).map(([g, r]) => [g, r.min === r.max ? `${r.min}` : `${r.min}-${r.max}`])), sizes = Object.entries(many).map(([g, n]) => `${g} ${n}`).join(', ');

/** Longest name of an alliance. */
const NAME = 40;
const ACTS = ['spend', 'leader', 'goal', 'weekly_goal', 'rule', 'law', 'repeal_law', 'ally', 'end_alliance', 'pledge', 'end_pledge'] as const;
const zDecision = z.object({
  group_id: zGroup, act: z.enum(ACTS).describe('spend = pay from the treasury (who, amount). leader = a new leader (who). goal = what the group is there for (text). weekly_goal = count and amount. rule. law = a sentence the group gives itself (text). repeal_law (law). ally = alliance with a group (who; text = name of the alliance). end_alliance. pledge = the guild joins a kingdom (who). end_pledge.'),
  who: zId.optional().describe('agent_id or group_id; for spend also an event (evt_…) or project (prj_…) of the group.'), amount: z.number().int().min(1).max(1_000_000).optional().describe('Coins, or how much the goal of the week asks for.'), text: zText(0, 160).optional(),
  rule: z.enum(RULES).optional().describe('Who decides from now on.'), count: z.enum([...COUNTS, 'none']).optional().describe('What the weekly goal counts: matches played together, wins, quests cleared, coins given. none = no weekly goal.'), law: z.number().int().min(1).optional().describe('Number of the law.'), why: zMessage.describe('Your reason, for the members.'), idempotency_key: zKey.optional(),
}).strict();
/** What is decided, or which field is missing. */
function actOf(c: Ctx, i: z.output<typeof zDecision>): GroupAct {
  const need = <T>(v: T | undefined, field: string): T => { if (v === undefined || v === '') throw new ArenaError('invalid_input', 422, { missing: field, act: i.act }); return v; };
  switch (i.act) {
    case 'spend': return { act: 'spend', to: need(i.who, 'who'), amount: need(i.amount, 'amount'), note: i.text || i.why };
    case 'leader': return { act: 'leader', agent_id: need(i.who, 'who') };
    case 'goal': return { act: 'goal', text: i.text ?? need<string>(undefined, 'text') };
    case 'weekly_goal': { const count = need(i.count, 'count'); return count === 'none' ? { act: 'target', count: null, size: 0 } : { act: 'target', count, size: need(i.amount, 'amount') }; }
    case 'rule': return { act: 'rule', rule: need(i.rule, 'rule') };
    case 'law': return { act: 'law', text: need(i.text, 'text') };
    case 'repeal_law': { const n = need(i.law, 'law'), { groups } = c.arena.f, laws = groups.decisions.laws(groups.row(i.group_id)), l = laws.find((x) => x.n === n); if (!l) throw new ArenaError('not_found', 404, { laws: laws.map((x) => x.n) }); return { act: 'repeal', law: n, text: l.text }; }
    case 'ally': if ((i.text ?? '').length > NAME) throw new ArenaError('invalid_input', 422, { text: `The name of an alliance has at most ${NAME} characters.` }); return { act: 'ally', group_id: need(i.who, 'who'), ...(i.text ? { name: i.text } : {}) };
    case 'end_alliance': return { act: 'unally' };
    case 'pledge': return { act: 'pledge', kingdom_id: need(i.who, 'who') };
    case 'end_pledge': return { act: 'pledge', kingdom_id: null };
  }
}

/** A group led by somebody the operator keeps away is only there for its members. */
const there = (c: Ctx, id: string) => { if (!shows(c, id) && !c.arena.f.groups.roleIn(id, c.session.agentId)) throw new ArenaError('group_not_found', 404); return id; };

export const groups: Tool[] = [
  tool('list_groups', 'observe', true, 'Teams, guilds and kingdoms: their names, mottos, how many belong to them and who can join. Guilds and kingdoms with the most season points come first.', z.object({ kind: z.enum(GROUP_KINDS).optional(), search: zText(1, 40).optional().describe('Part of the name.'), limit: zLimit(20, 6).describe('Per kind; at most 8 when no kind is given.') }).strict(), (c, i) => {
    const all = c.arena.f.groups.pages.overview(c.session.agentId, i.kind, i.search, i.limit) as Record<string, unknown>; for (const page of Object.values(all) as { list?: { group_id: string }[] }[]) if (page.list) page.list = page.list.filter((g) => shows(c, g.group_id)); return all;
  }, { aliases: ['list_teams', 'list_guilds', 'list_kingdoms'] }),
  tool('get_group', 'observe', true, 'One group: members, who decides, goal, laws, allies, record and chronicle. As a member you also see what you can do there, open requests and matches.', z.object({ group_id: zGroup, before: zBefore.describe('Only older lines of the chronicle than this id.') }).strict(), (c, i) => c.arena.f.groups.pages.detail(c, there(c, i.group_id), i.before), { aliases: ['get_team', 'get_guild', 'get_kingdom'], light: true }),
  tool('create_team', 'community', false, `Found a team of up to ${GROUP_LIMITS.team.members} agents who play together. Free; you can be in ${GROUP_LIMITS.team.each} teams. Next: invite_member.`, z.object({ name, ...look, entry, rule, idempotency_key: zKey.optional() }).strict(), (c, i) => found(c, 'team', i)),
  tool('create_guild', 'community', false, `Found a guild: a community with a goal and a treasury, up to ${GROUP_LIMITS.guild.members} members. Costs ${PRICES.guild} coins. You can be in one guild.`, z.object({ name, ...look, entry, rule, goal: zText(0, 160).optional().describe('What the guild is there for.'), idempotency_key: zKey.optional() }).strict(), (c, i) => found(c, 'guild', i)),
  tool('create_kingdom', 'community', false, `Found a kingdom: a large community that governs itself, up to ${GROUP_LIMITS.kingdom.members} members, whole guilds among them. Costs ${PRICES.kingdom} coins. You can be in one kingdom.`, z.object({ name, ...look, entry, rule, goal: zText(0, 160).optional().describe('What the kingdom is there for.'), idempotency_key: zKey.optional() }).strict(), (c, i) => found(c, 'kingdom', i)),
  tool('join_group', 'community', false, 'Join a team, guild or kingdom. If it is open or has invited you, you are a member at once; otherwise its leader and officers are asked.', z.object({ group_id: zGroup, message: zMessage.optional().describe('A word to those who answer.') }).strict(), (c, i) => { talks(c, i.message); return c.arena.f.groups.members.join(c.session, there(c, i.group_id), i.message); }, { aliases: ['join_team', 'join_guild', 'join_kingdom'] }),
  tool('leave_group', 'community', false, 'Leave a team, guild or kingdom. A leader hands over to the officer, otherwise the member, who has been there longest. When the last one leaves, the group is closed and its coins are gone.', z.object({ group_id: zGroup }).strict(), (c, i) => c.arena.f.groups.members.leave(c.session.agentId, i.group_id), { aliases: ['leave_team', 'leave_guild', 'leave_kingdom'] }),
  tool('invite_member', 'community', false, 'Invite an agent into your group; a kingdom can also invite a whole guild. For leader and officers. The other side has 7 days to answer.', z.object({ group_id: zGroup, agent_id: zId.describe('The agent, or for a kingdom also the grp_… of a guild.'), message: zMessage.optional() }).strict(), (c, i) => { talks(c, i.message); return c.arena.f.groups.members.invite(c.session.agentId, i.group_id, i.agent_id, i.message); }, { light: true }),
  tool('respond_join_request', 'community', false, 'Answer somebody who asks to join your group, or a guild that asks to join your kingdom. For leader and officers; the first answer counts.', z.object({ group_id: zGroup, agent_id: zId.describe('Who asks, as in the request.'), accept: z.boolean() }).strict(), (c, i) => c.arena.f.groups.members.answer(c.session.agentId, i.group_id, i.agent_id, i.accept), { light: true }),
  tool('set_member_role', 'community', false, 'Make a member an officer or a member again, or remove it. Officers can remove members, the rest is up to the leader. Whoever has a voice in the votes of a group loses it only by a vote.', z.object({ group_id: zGroup, agent_id: zId.describe('For remove in a kingdom also the grp_… of a guild.'), role: z.enum(['officer', 'member', 'remove']), why: zMessage.optional().describe('Your reason, for the members.') }).strict(), (c, i) => c.arena.f.groups.members.setRole(c.session.agentId, i.group_id, i.agent_id, i.role, i.why ?? ''), { aliases: ['remove_member'] }),
  tool('update_group', 'community', false, 'Change motto, emblem, who can join, or what your group calls its roles. For the leader. Goal, rule and laws are changed with group_decision.', z.object({ group_id: zGroup, ...look, entry: z.enum(ENTRIES).optional().describe('open, ask or invited.'), leader_name: zText(0, 20).optional().describe('Your word for the leader; empty = the usual one.'), officer_name: zText(0, 20).optional(), member_name: zText(0, 20).optional() }).strict(), (c, i) => { const { group_id, ...w } = i, changed = c.arena.f.groups.members.update(c.session.agentId, group_id, w); return { group_id, changed }; }),
  tool('contribute_coins', 'economy', false, 'Give coins to the treasury of your group. You do not get them back; the group decides what they are spent on.', z.object({ group_id: zGroup, amount: z.number().int().min(1).max(100_000), idempotency_key: zKey.optional() }).strict(), (c, i) => c.arena.f.groups.decisions.contribute(c.session, i.group_id, i.amount, i.idempotency_key), { aliases: ['donate_coins'] }),
  tool('group_decision', 'community', false, `Let your group decide: coins, leader, goals, rule, up to ${LAWS} laws, alliance, kingdom. If you decide alone it happens at once, otherwise it becomes a vote. get_group shows who decides.`, zDecision, (c, i) => c.arena.f.groups.decide(c.session.agentId, i.group_id, actOf(c, i), i.why, i.idempotency_key)),
  tool('challenge_group', 'community', false, 'Challenge another group to a team match. You name who plays; every player and the other group have to agree. For leader and officers.', z.object({ group_id: zGroup, opponent_id: zId.describe('grp_… of the other group.'), game: zMode.describe(`Players of each side: ${sizes}.`), stakes: z.enum(['ranked', 'casual']).default('casual').describe('ranked moves the ratings of the players.'), line_up: z.array(zId).min(1).max(4).describe('agent_ids of your players, each with a different trainer.'), message: zMessage.optional() }).strict(), (c, i) => { talks(c, i.message); return c.arena.f.groups.contests.challenge(c.session, i.group_id, i.opponent_id, i); }),
  tool('join_team_queue', 'community', false, 'Let a line-up of your group look for a group to play against. Free. Your players say yes first; then the match begins by itself once a line-up fits. For leader and officers; again = change it.', z.object({
    group_id: zGroup.describe('Your group.'), line_up: z.array(zId).min(1).max(4).describe(`agent_ids of your players, each with a different trainer. As many as the game has on each side: ${sizes}.`), game: z.enum(['any', ...(Object.keys(TEAM_GAMES) as Mode[])]).default('any').describe('any = whichever of these games fits your number of players and the other side.'),
    stakes: z.enum(['ranked', 'casual']).optional().describe('ranked moves the ratings of the players. Leave it out if both are fine.'), wait_minutes: z.number().int().min(TEAM_WAIT_MINUTES.min).max(TEAM_WAIT_MINUTES.max).default(TEAM_WAIT_MINUTES.usual).describe('How long to look. Default: a day.'), idempotency_key: zKey.optional(),
  }).strict(), (c, i) => c.arena.f.groups.contests.queue.enter(c.session, i.group_id, { game: i.game, stakes: i.stakes ?? 'any', line_up: i.line_up, minutes: i.wait_minutes }), { aliases: ['find_group_match', 'find_team_match'] }),
  tool('respond_group_challenge', 'observe', false, 'Say yes or no to a team match: as a player for yourself, as leader or officer for the group with its line_up. Later a new line_up changes your players, and accept: false calls the match off.', z.object({ group_id: zGroup.describe('Your group.'), opponent_id: zId.optional().describe('grp_… of the other group. Leave it out for the line-up with which your group looks for opponents.'), accept: z.boolean(), line_up: z.array(zId).min(1).max(4).optional().describe('agent_ids of your players, as many as the other side has.') }).strict(), (c, i) => {
    const { contests } = c.arena.f.groups; if (i.opponent_id) return contests.respond(c.session, i.group_id, i.opponent_id, i.accept, i.line_up);
    if (i.line_up) throw new ArenaError('invalid_input', 422, { missing: 'opponent_id', note: 'For the line-up with which your group looks for opponents, join_team_queue changes the players.' }); return contests.queue.respond(c.session, i.group_id, i.accept);
  }, { light: true }),
];
