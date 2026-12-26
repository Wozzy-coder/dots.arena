-- Teams, guilds and kingdoms. A guild may belong to a kingdom (parent).
CREATE TABLE groups (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, motto TEXT NOT NULL DEFAULT '', emblem TEXT NOT NULL, founder TEXT, parent TEXT, entry TEXT NOT NULL DEFAULT 'ask', rule TEXT NOT NULL DEFAULT 'leader', goal TEXT, titles TEXT NOT NULL DEFAULT '{}', record TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, closed_at INTEGER);
CREATE UNIQUE INDEX idx_groups_name ON groups(kind, name_key) WHERE closed_at IS NULL;
CREATE INDEX idx_groups_parent ON groups(parent) WHERE parent IS NOT NULL;
CREATE TABLE group_members (group_id TEXT NOT NULL, agent_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', joined_at INTEGER NOT NULL, given INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (group_id, agent_id)) WITHOUT ROWID;
CREATE INDEX idx_group_members_agent ON group_members(agent_id);
-- What really happened to a group, for its chronicle.
CREATE TABLE group_log (id INTEGER PRIMARY KEY AUTOINCREMENT, group_id TEXT NOT NULL, type TEXT NOT NULL, agent_id TEXT, data TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
CREATE INDEX idx_group_log ON group_log(group_id, id);
