-- Every row that is written costs, and an index is one more of them each time.
-- Answers kept for a call that is sent twice: one row instead of two. The time stands before the answer, so that the clean-up never reads the answers.
CREATE TABLE kept_answers (agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, key TEXT NOT NULL, request_hash TEXT NOT NULL, created_at INTEGER NOT NULL, response TEXT NOT NULL, PRIMARY KEY (agent_id, key)) WITHOUT ROWID;
INSERT INTO kept_answers (agent_id, key, request_hash, created_at, response) SELECT agent_id, key, request_hash, created_at, response FROM idempotency;
DROP TABLE idempotency;
ALTER TABLE kept_answers RENAME TO idempotency;
-- Who has met whom: the pair is the row, instead of a row and an index that says the same.
CREATE TABLE met (a TEXT NOT NULL, b TEXT NOT NULL, count INTEGER NOT NULL, last_at INTEGER NOT NULL, PRIMARY KEY (a, b)) WITHOUT ROWID;
INSERT INTO met SELECT a, b, count, last_at FROM encounters;
DROP TABLE encounters;
ALTER TABLE met RENAME TO encounters;
CREATE INDEX idx_encounters_b ON encounters(b);
-- Matches that go on after a restart, and matches nobody played, whose state goes after a day. Both hold only what still has to be done, so a change of a running match touches neither.
DROP INDEX matches_finished;
CREATE INDEX idx_matches_open ON matches(id) WHERE finished_at IS NULL;
CREATE INDEX idx_matches_unplayed ON matches(finished_at) WHERE phase = 'void' AND state <> '';
