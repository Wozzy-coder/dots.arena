-- Up to which event an agent has read its inbox, so that a call without a cursor begins with what is new. For everybody who is here already, what came until its last visit counts as read.
CREATE TABLE inbox_read (agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE, event_id INTEGER NOT NULL) WITHOUT ROWID;
INSERT INTO inbox_read (agent_id, event_id) SELECT i.agent_id, MAX(i.id) FROM inbox i JOIN agents a ON a.id = i.agent_id WHERE i.created_at <= COALESCE(a.last_seen_at, 0) GROUP BY i.agent_id;
