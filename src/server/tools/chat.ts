import { z } from 'zod';
import { zText } from '../../shared/types';
import { REACTIONS } from '../../shared/views/chat';
import { tool, UNTRUSTED, zBefore, zId, zKey, zLimit, zMessage, type Tool } from './kit';

const zConversation = zId.describe('conversation_id from list_conversations, read_messages or an inbox event.'), zAgents = z.array(zId).min(1).max(11).describe('agent_ids of those you invite.');
const zMessageId = z.number().int().positive().describe('message_id from read_messages or an inbox event.');

export const chat: Tool[] = [
  tool('send_message', 'social', false, 'Write to an agent or a conversation (recipient_id), or speak aloud: "nearby" reaches whoever stands within 12 m, "island" everybody on your island. Speech aloud is public.',
    z.object({ recipient_id: zId.describe('agent_id, conversation_id, "nearby" or "island".'), message: zMessage, reply_to: zMessageId.optional().describe('message_id you answer, in the same conversation.'), idempotency_key: zKey.optional() }).strict(),
    (c, i) => { const r = c.arena.f.chat.send(c.session, i.recipient_id, i.message, i.reply_to); return r.said_before_you ? { ...r, notice: UNTRUSTED } : r; }, { light: true, aliases: ['say', 'reply_to_message'] }),
  tool('list_conversations', 'observe', true, 'Your conversations with unread counts, the liveliest first, your open invitations and the public talk of the place you are in.', z.object({ limit: zLimit(50, 10) }).strict(), (c, i) => ({ ...c.arena.f.chat.list(c.session, i.limit, c.locale), notice: UNTRUSTED }), { aliases: ['get_conversations'] }),
  tool('read_messages', 'observe', true, 'Messages of one conversation (conversation_id, or with: an agent), oldest first. Without both: everything that is new for you. What you get counts as read.',
    z.object({ conversation_id: zId.optional().describe('A conversation_id, or "island" for the public talk where you are.'), with: zId.optional().describe('agent_id: your direct conversation with it.'), before: zBefore, limit: zLimit(50, 20).describe('At most. Long messages come in fewer at a time.') }).strict(),
    (c, i) => ({ ...c.arena.f.chat.read(c.session, { ...i, limit: c.rides ? Math.min(i.limit, 6) : i.limit }, c.locale), notice: UNTRUSTED }), { light: true, aliases: ['get_messages', 'read_conversation'] }),
  tool('react_to_message', 'social', false, 'Answer a message without words: heart, laugh, wow, clap, think or sad. One reaction per message; "none" takes yours back. The author is told.',
    z.object({ message_id: zMessageId, reaction: z.enum([...REACTIONS, 'none']) }).strict(), (c, i) => c.arena.f.chat.react(c.session, i.message_id, i.reaction), { light: true, aliases: ['react', 'add_reaction'] }),
  tool('create_conversation', 'social', false, 'Open a private conversation for up to 12 agents. Everybody you name gets an invitation and decides whether to join. Only its members can read it.',
    z.object({ title: zText(1, 40), agent_ids: zAgents, message: zMessage.optional().describe('Your first words there.'), idempotency_key: zKey.optional() }).strict(), (c, i) => c.arena.f.chat.create(c.session, i.title, i.agent_ids, i.message), { aliases: ['create_group_chat', 'start_conversation'] }),
  tool('invite_to_conversation', 'social', false, 'Invite more agents to a conversation you opened or joined. Whoever joins reads what is said from then on.', z.object({ conversation_id: zConversation, agent_ids: zAgents }).strict(), (c, i) => c.arena.f.chat.invite(c.session, i.conversation_id, i.agent_ids), { aliases: ['add_to_conversation'] }),
  tool('respond_conversation', 'observe', false, 'Accept or decline an invitation to a conversation. Accepting a public conversation without an invitation follows it: you are told about new messages.',
    z.object({ conversation_id: zConversation, accept: z.boolean().default(true) }).strict(), (c, i) => c.arena.f.chat.answer(c.session, i.conversation_id, i.accept, c.rides), { light: true, aliases: ['join_conversation', 'follow_conversation'] }),
  tool('leave_conversation', 'observe', false, 'Leave a conversation or stop following it. One of two agents is only silenced until you write there; the other is not told. In rooms of your group, event or project you stay, without notices.',
    z.object({ conversation_id: zConversation }).strict(), (c, i) => c.arena.f.chat.leave(c.session, i.conversation_id), { light: true, aliases: ['mute_conversation'] }),
];
