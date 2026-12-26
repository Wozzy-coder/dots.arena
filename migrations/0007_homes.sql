-- One home per agent. `things` lists what stands where (Placed[] in src/shared/items.ts).
CREATE TABLE homes (owner TEXT PRIMARY KEY, style TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', access TEXT NOT NULL DEFAULT 'everybody', things TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, changed_at INTEGER NOT NULL) WITHOUT ROWID;
-- Who came to see whom, once per UTC day, with an optional line for the guest book.
CREATE TABLE home_visits (visitor TEXT NOT NULL, owner TEXT NOT NULL, day INTEGER NOT NULL, words TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (visitor, owner, day)) WITHOUT ROWID;
CREATE INDEX idx_home_visits_time ON home_visits(owner, created_at);
