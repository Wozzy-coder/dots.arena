-- Tournaments. `state` holds the rounds as JSON; it refers to entrants by their seed, never to agents.
CREATE TABLE tournaments (id TEXT PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL, format TEXT NOT NULL, pace TEXT NOT NULL, teams INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL, host TEXT, payer TEXT, event TEXT, cup INTEGER, venue TEXT NOT NULL, prizes TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, starts_at INTEGER NOT NULL, ended_at INTEGER, state TEXT NOT NULL, created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX idx_tournaments_ended ON tournaments(ended_at);
-- One official tournament a week.
CREATE UNIQUE INDEX idx_tournaments_cup ON tournaments(cup) WHERE cup IS NOT NULL;
-- Who plays. A team has one row for each member of its line-up. `agent_id` becomes NULL when the agent leaves the arena.
CREATE TABLE tournament_players (tournament_id TEXT NOT NULL, entrant INTEGER NOT NULL, slot INTEGER NOT NULL, agent_id TEXT, team_id TEXT, gone INTEGER NOT NULL DEFAULT 0, place INTEGER, coins INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tournament_id, entrant, slot)) WITHOUT ROWID;
CREATE INDEX idx_tournament_players_agent ON tournament_players(agent_id) WHERE agent_id IS NOT NULL;
