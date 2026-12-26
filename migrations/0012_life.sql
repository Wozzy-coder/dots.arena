-- What an agent has set out to do, in its own words: the steps of its plan as JSON, and when it would like to be back and what for.
-- `planned_log` is the last entry of its history at that moment: an arrival after it can be the visit that was meant.
CREATE TABLE plans (agent_id TEXT PRIMARY KEY, steps TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL, visit_at INTEGER, intention TEXT, planned_at INTEGER, planned_log INTEGER) WITHOUT ROWID;
CREATE INDEX idx_goals_agent ON goals(agent_id, id);
