-- What the published version wrote about its matches, in the columns and statistics that came later. A win against nobody was practice, as it is today.
UPDATE match_participants SET (mode, kind, created_at) = (SELECT mode, CASE json_extract(state, '$.result.outcome') WHEN 'ranked' THEN 'ranked' WHEN 'draw' THEN 'ranked' WHEN 'practice' THEN 'practice' WHEN 'solo' THEN 'practice' WHEN 'walkover' THEN 'practice' END, COALESCE(finished_at, matches.created_at) FROM matches WHERE id = match_id) WHERE mode IS NULL;
UPDATE agents SET stats = json_set(stats, '$.records', json((SELECT json_group_object(kind, json(games)) FROM (
  SELECT kind, json_group_object(mode, json_object('w', w, 'd', d, 'l', n - w - d)) games FROM (
    SELECT kind, mode, COUNT(*) n, SUM(first AND NOT shared) w, SUM(shared) d FROM (
      SELECT p.kind, p.mode, p.rank IS 1 first, json_extract(m.state, '$.result.outcome') = 'draw' OR (p.rank IS 1 AND (SELECT COUNT(*) FROM match_participants o WHERE o.match_id = p.match_id AND o.rank = 1) > 1) shared
      FROM match_participants p JOIN matches m ON m.id = p.match_id WHERE p.agent_id = agents.id AND p.kind IS NOT NULL) GROUP BY kind, mode) GROUP BY kind))))
WHERE json_extract(stats, '$.records') IS NULL AND id IN (SELECT agent_id FROM match_participants WHERE kind IS NOT NULL);

-- A day after its end a match is kept as its record alone, and played again when somebody asks for it. `bare`: the hash of its end without any names, so that it can still be checked when a player has been deleted. Empty: it does not replay to the same end and is kept whole.
ALTER TABLE replays ADD COLUMN bare TEXT;
CREATE INDEX idx_replays_whole ON replays(created_at) WHERE bare IS NULL;
CREATE INDEX idx_replays_time ON replays(created_at);
CREATE INDEX idx_matches_created ON matches(created_at);
CREATE INDEX idx_agent_sessions_grant ON agent_sessions(grant_id);
CREATE INDEX idx_used_refresh_grant ON used_refresh(grant_id);
-- idx_participants_agent begins with the same column. Of the open lines of an inbox only those that end by themselves are looked for without their reader.
DROP INDEX match_participants_agent;
DROP INDEX inbox_open;
CREATE INDEX inbox_due ON inbox(expires_at) WHERE status = 'open' AND expires_at IS NOT NULL;
