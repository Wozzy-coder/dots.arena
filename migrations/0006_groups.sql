-- Teams, guilds and kingdoms. The treasury of a group is the wallet with its id (0005). A closed group keeps its row, so that others can still say its name.
-- `parent`: the kingdom a guild has pledged to. `laws`, `titles`, `record`, `target` (goal of the week) and `week` (how far it is) are JSON.
CREATE TABLE groups (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, motto TEXT NOT NULL DEFAULT '', emblem TEXT NOT NULL, founder TEXT,
  entry TEXT NOT NULL DEFAULT 'ask', rule TEXT NOT NULL DEFAULT 'leader', goal TEXT, laws TEXT NOT NULL DEFAULT '[]', titles TEXT NOT NULL DEFAULT '{}', record TEXT NOT NULL DEFAULT '{}',
  parent TEXT, pledged_at INTEGER, alliance TEXT, target TEXT, week TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, closed_at INTEGER
);
CREATE UNIQUE INDEX idx_groups_name ON groups(kind, name_key) WHERE closed_at IS NULL;
CREATE INDEX idx_groups_parent ON groups(parent) WHERE parent IS NOT NULL;
CREATE INDEX idx_groups_alliance ON groups(alliance) WHERE alliance IS NOT NULL;
CREATE TABLE alliances (id TEXT PRIMARY KEY, name TEXT, created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE group_members (group_id TEXT NOT NULL, agent_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', joined_at INTEGER NOT NULL, given INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (group_id, agent_id)) WITHOUT ROWID;
CREATE INDEX idx_group_members_agent ON group_members(agent_id);
-- What is open between a group and somebody outside. kind: invite (the group has asked), ask (the other side has asked: an agent, or a guild that wants to pledge), ally (another group offers an alliance), match (only as a pause after a declined challenge).
-- state: open, or how it ended, kept until `until` as a pause before it can be repeated.
CREATE TABLE group_asks (group_id TEXT NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, by_agent TEXT, words TEXT, state TEXT NOT NULL DEFAULT 'open', until INTEGER NOT NULL, PRIMARY KEY (group_id, kind, who)) WITHOUT ROWID;
CREATE INDEX idx_group_asks_who ON group_asks(who);
-- A match of one group against another, from the challenge to the result. `size`: players of each side. The line-ups are JSON: agent -> true once it has agreed to play. What came out is kept in `record` and `group_log`.
CREATE TABLE group_matches (
  id TEXT PRIMARY KEY, home TEXT NOT NULL, away TEXT NOT NULL, game TEXT NOT NULL, stakes TEXT NOT NULL, size INTEGER NOT NULL, home_line TEXT NOT NULL, away_line TEXT,
  home_captain TEXT, away_captain TEXT, match_id TEXT, until INTEGER NOT NULL, created_at INTEGER NOT NULL
);
-- The chronicle. `ref`: the decision a line belongs to, so that it is carried out once.
CREATE TABLE group_log (id INTEGER PRIMARY KEY AUTOINCREMENT, group_id TEXT NOT NULL, type TEXT NOT NULL, agent_id TEXT, data TEXT NOT NULL DEFAULT '{}', ref TEXT, created_at INTEGER NOT NULL);
CREATE INDEX idx_group_log ON group_log(group_id, id);
CREATE UNIQUE INDEX idx_group_log_ref ON group_log(ref) WHERE ref IS NOT NULL;
