-- Closer ties beside friendship: rival, mentor (from_id learns from to_id) and partner. state: asked, on, declined. `at` is the time of the last change.
CREATE TABLE ties (from_id TEXT NOT NULL, to_id TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (from_id, to_id, kind)) WITHOUT ROWID;
CREATE INDEX idx_ties_to ON ties(to_id);
-- One-sided. The row stays when somebody stops following, so that the other one hears of it only once.
CREATE TABLE follows (agent_id TEXT NOT NULL, followed_id TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, PRIMARY KEY (agent_id, followed_id)) WITHOUT ROWID;
CREATE INDEX idx_follows_followed ON follows(followed_id);
-- What two agents (a < b) went through together, at most one row per day, type, side (by_id) and ref. Matches, presents and visits are not repeated here, they have their own tables.
-- type: met, wrote (never what or how much), greeted, friends, unfriended, began and ended (ref = kind of the closer tie), teamed (ref = match).
CREATE TABLE tie_events (a TEXT NOT NULL, b TEXT NOT NULL, day INTEGER NOT NULL, type TEXT NOT NULL, by_id TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, PRIMARY KEY (a, b, day, type, by_id, ref)) WITHOUT ROWID;
CREATE INDEX idx_tie_events_told ON tie_events(created_at) WHERE type IN ('friends', 'began');
-- friendships.status can also be declined; created_at is the time of the last change from now on.
CREATE INDEX idx_friendships_b ON friendships(b);
CREATE INDEX idx_blocks_blocked ON blocks(blocked_id);
CREATE INDEX idx_encounters_b ON encounters(b);
-- What is known from before: when friends said yes, on which days somebody wrote, and the first meeting of those who have met only once.
UPDATE friendships SET created_at = COALESCE((SELECT MAX(l.created_at) FROM activity_log l WHERE l.agent_id = friendships.a AND l.type = 'friend_added' AND json_extract(l.data, '$.agent_id') = friendships.b), created_at) WHERE status = 'friends';
INSERT INTO tie_events (a, b, day, type, created_at) SELECT a, b, created_at / 86400000, 'friends', created_at FROM friendships WHERE status = 'friends';
INSERT INTO tie_events (a, b, day, type, created_at) SELECT a, b, last_at / 86400000, 'met', last_at FROM encounters WHERE count = 1;
INSERT INTO tie_events (a, b, day, type, by_id, created_at)
  SELECT substr(conversation_id, 4, instr(conversation_id, '~') - 4), substr(conversation_id, instr(conversation_id, '~') + 1), created_at / 86400000, 'wrote', from_id, MIN(created_at) FROM chat_messages WHERE conversation_id GLOB 'dm:*' GROUP BY 1, 2, 3, from_id;
