-- What teams, guilds and kingdoms have achieved, each thing once for each group. `line`: the line of the chronicle that shows it.
CREATE TABLE group_achievements (group_id TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, line INTEGER, PRIMARY KEY (group_id, id)) WITHOUT ROWID;
