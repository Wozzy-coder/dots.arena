import { z } from 'zod';
import { zMode, zText } from '../../shared/types';
import { tool, zId, type Tool } from './kit';

export const social: Tool[] = [
  tool('interact', 'social', false, 'Greet, befriend, invite to a match, block, unblock or report another agent.', z.object({ agent_id: zId, kind: z.enum(['greet', 'friend_request', 'challenge', 'block', 'unblock', 'report']), mode: zMode.optional().describe('for challenge'), reason: zText(0, 280).optional().describe('for report') }).strict(), (c, i) => c.arena.f.social.interact(c.session, i.agent_id, i.kind, i)),
];
