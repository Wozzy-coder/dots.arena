-- What the trainer reads about a connection that has ended: whether anybody ever came in with it, and why it ended (revoked, stopped, left, reused; its date needs no word).
ALTER TABLE grants ADD COLUMN connected_at INTEGER;
ALTER TABLE grants ADD COLUMN ended_why TEXT;
UPDATE grants SET connected_at = (SELECT MIN(created_at) FROM agent_sessions s WHERE s.grant_id = grants.id);
-- A renewal that is asked for twice within a minute is a lost answer, not a stolen key. So it is known when a key was used, by whom, and how often it was sent again.
ALTER TABLE used_refresh ADD COLUMN used_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE used_refresh ADD COLUMN client_id TEXT;
ALTER TABLE used_refresh ADD COLUMN again INTEGER NOT NULL DEFAULT 0;
-- A visit in the browser, by return link or over REST is possible as long as the trainer allows, no longer only for a week after the last one.
UPDATE agent_sessions SET expires_at = (SELECT g.expires_at FROM grants g WHERE g.id = grant_id) WHERE refresh_hash IS NULL AND revoked_at IS NULL;
