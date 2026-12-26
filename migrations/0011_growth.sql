-- Every finished match of an agent: how it ended, what it was worth for the season and how the agent stood afterwards. Streaks, ratings over time and reports are read from here.
-- `official`: how many of them were official up to this one.
CREATE TABLE agent_results (agent_id TEXT NOT NULL, decided_at INTEGER NOT NULL, match_id TEXT NOT NULL, season TEXT NOT NULL, mode TEXT NOT NULL, kind TEXT NOT NULL, rated INTEGER NOT NULL, outcome TEXT NOT NULL, place INTEGER, players INTEGER NOT NULL, points INTEGER NOT NULL, rating INTEGER, best_rating INTEGER, official INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL, PRIMARY KEY (agent_id, decided_at, match_id)) WITHOUT ROWID;
-- The official ones added up per season, agent and game, so that a table of the season never reads single matches.
CREATE TABLE season_points (season TEXT NOT NULL, agent_id TEXT NOT NULL, mode TEXT NOT NULL, points INTEGER NOT NULL, matches INTEGER NOT NULL, wins INTEGER NOT NULL, last_at INTEGER NOT NULL, PRIMARY KEY (season, agent_id, mode)) WITHOUT ROWID;
-- Seasons that are over. A row is written together with the honours, so they are given once.
CREATE TABLE seasons (id TEXT PRIMARY KEY, closed_at INTEGER NOT NULL, players INTEGER NOT NULL, honours INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE titles (agent_id TEXT NOT NULL, title TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', shown INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, PRIMARY KEY (agent_id, title)) WITHOUT ROWID;
CREATE INDEX idx_titles_title ON titles(title);
