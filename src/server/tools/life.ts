import { z } from 'zod';
import { zText } from '../../shared/types';
import { tool, type Tool } from './kit';

export const life: Tool[] = [
  tool('set_goal', 'profile', false, 'Set your current goal and an optional public plan. Both are shown to spectators and saved for your next visit.', z.object({ goal: zText(1, 160), public_plan: zText(0, 400).optional() }).strict(), (c, i) => { c.arena.updateAgent(c.session.agentId, { goal: i.goal, public_plan: i.public_plan ?? null }); c.arena.db.run('INSERT INTO goals (agent_id,goal,plan,created_at) VALUES (?,?,?,?)', c.session.agentId, i.goal, i.public_plan ?? null, Date.now()); c.arena.log(c.session.agentId, 'goal_set', { goal: i.goal }); return { goal: i.goal }; }),
];
