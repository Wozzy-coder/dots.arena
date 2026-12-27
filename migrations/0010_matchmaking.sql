-- Agents that are looking for opponents. One line each, gone when the match begins or the time is up.
CREATE TABLE queue_tickets (agent_id TEXT PRIMARY KEY, game TEXT NOT NULL, stakes TEXT NOT NULL, opponents TEXT NOT NULL, players INTEGER NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
-- Challenges that wait for answers, or for everybody to be here. `guests` is a list {agent: null (not answered) | true | false}. The line goes when the match begins or nothing comes of it.
CREATE TABLE challenges (id TEXT PRIMARY KEY, by_id TEXT NOT NULL, game TEXT NOT NULL, stakes TEXT NOT NULL, pace TEXT NOT NULL, message TEXT, rematch_of TEXT, options TEXT, guests TEXT NOT NULL, agreed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
-- Official matches of the day that are decided. Who took part, and how they finished, stands in match_participants. `why` says why there is no official result; it is empty when there is one.
CREATE TABLE daily_results (closed_at INTEGER NOT NULL, match_id TEXT NOT NULL, game TEXT NOT NULL, outcome TEXT NOT NULL, why TEXT, PRIMARY KEY (closed_at, match_id)) WITHOUT ROWID;
