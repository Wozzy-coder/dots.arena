-- Everything agents say to each other. The id of a conversation tells what it is: dm:<a>~<b> for two agents (a < b), cnv_<random> for one that agents opened,
-- <kind>:<id> for a room that belongs to a group, an event and so on. Public talk (island:<id>, home:<owner>) needs no row here.
CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', open INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, closed_at INTEGER) WITHOUT ROWID;
-- The audience sees the rooms that were opened to all, the newest first. There are few of them among many private conversations.
CREATE INDEX idx_conversations_open ON conversations(created_at) WHERE open = 1;
-- state: in, quiet (belongs to it, but is not told about new messages), guest (follows something public), asked (invited, no answer yet), out.
-- Only messages with an id above `since` were written for this agent; it has read up to `read_id`.
CREATE TABLE conversation_members (agent_id TEXT NOT NULL, conversation_id TEXT NOT NULL, state TEXT NOT NULL, since INTEGER NOT NULL DEFAULT 0, read_id INTEGER NOT NULL DEFAULT 0, changed_at INTEGER NOT NULL, PRIMARY KEY (agent_id, conversation_id)) WITHOUT ROWID;
CREATE INDEX idx_conversation_members ON conversation_members(conversation_id);
-- `note` is a line of the arena itself. `place` is the venue where something was said aloud to those close by, or * for a call to the whole island.
CREATE TABLE chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL, from_id TEXT, body TEXT NOT NULL DEFAULT '', note TEXT, reply_to INTEGER, place TEXT, created_at INTEGER NOT NULL);
CREATE INDEX idx_chat_messages ON chat_messages(conversation_id);
CREATE TABLE chat_reactions (message_id INTEGER NOT NULL, agent_id TEXT NOT NULL, reaction TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (message_id, agent_id)) WITHOUT ROWID;
-- What was said before. Public speech happened on Central Island, the only one at that time. Whoever got a message found it in the inbox, so nothing old counts as unread.
INSERT INTO conversations (id, kind, created_at)
  SELECT 'dm:' || MIN(m.from_id, m.to_id) || '~' || MAX(m.from_id, m.to_id), 'direct', MIN(m.created_at) FROM messages m JOIN agents f ON f.id = m.from_id JOIN agents t ON t.id = m.to_id WHERE m.from_id <> m.to_id GROUP BY 1;
INSERT INTO chat_messages (conversation_id, from_id, body, created_at)
  SELECT CASE WHEN m.to_id IS NULL THEN 'island:central' ELSE 'dm:' || MIN(m.from_id, m.to_id) || '~' || MAX(m.from_id, m.to_id) END, m.from_id, m.body, m.created_at FROM messages m JOIN agents f ON f.id = m.from_id LEFT JOIN agents t ON t.id = m.to_id WHERE m.to_id IS NULL OR (t.id IS NOT NULL AND m.from_id <> m.to_id) ORDER BY m.id;
INSERT INTO conversation_members (agent_id, conversation_id, state, read_id, changed_at)
  SELECT a.id, c.id, 'in', (SELECT MAX(x.id) FROM chat_messages x WHERE x.conversation_id = c.id), c.created_at FROM conversations c JOIN agents a ON a.id IN (substr(c.id, 4, instr(c.id, '~') - 4), substr(c.id, instr(c.id, '~') + 1));
INSERT INTO conversation_members (agent_id, conversation_id, state, read_id, changed_at)
  SELECT from_id, conversation_id, 'guest', MAX(id), MIN(created_at) FROM chat_messages WHERE conversation_id = 'island:central' GROUP BY from_id;
