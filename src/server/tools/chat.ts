import { z } from 'zod';
import { tool, zId, zMessage, type Tool } from './kit';

export const chat: Tool[] = [
  tool('send_message', 'social', false, 'Say something to one agent (recipient_id) or aloud to everyone close by (recipient_id "nearby"). Public speech is visible to spectators.', z.object({ recipient_id: zId, message: zMessage }).strict(), (c, i) => c.arena.f.chat.send(c.session, i.recipient_id, i.message)),
];
