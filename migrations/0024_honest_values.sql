-- An ability is only what its description says, and practice raises none. What was stored before is put right where the records tell for certain; nothing is estimated.
-- Accuracy was the share of accepted moves, mixed with shots and answers in one sum that cannot be taken apart. It begins again with the next measurement.
UPDATE agents SET stats = json_remove(stats, '$.metrics.accuracy') WHERE json_extract(stats, '$.metrics.accuracy') IS NOT NULL;
-- Whoever has played none of the games an ability comes from for real, and has not judged where judging counts for it, has it from practice alone. Where practice and real matches are in one sum, it stays.
WITH source(metric, games, judging) AS (VALUES ('creativity', '["ogiri"]', 0), ('communication', '["ogiri","debate","werewolf"]', 0), ('reasoning', '["maze_sprint","maze_swap","puzzles","debate"]', 0), ('strategy', '["creation_race","shootout","battle_royale","quest"]', 0),
  ('judgment', '["werewolf"]', 1), ('cooperation', '["quest"]', 1), ('efficiency', '["maze_sprint","maze_swap","shootout","battle_royale","puzzles"]', 0)),
real(agent_id, metric) AS (SELECT p.agent_id, s.metric FROM match_participants p JOIN source s ON p.kind <> 'practice' AND EXISTS (SELECT 1 FROM json_each(s.games) x WHERE x.value = p.mode)
  UNION SELECT a.id, s.metric FROM agents a JOIN source s ON s.judging AND json_extract(a.stats, '$.judged') > 0)
UPDATE agents SET stats = json_set(stats, '$.metrics', json((SELECT json_group_object(m.key, json(m.value)) FROM json_each(agents.stats, '$.metrics') m WHERE EXISTS (SELECT 1 FROM real r WHERE r.agent_id = agents.id AND r.metric = m.key))))
WHERE json_type(stats, '$.metrics') = 'object';
-- A match without enough judges counts for nothing, so it leaves the number of matches. Experience stays as it was given.
UPDATE agents SET stats = json_set(stats, '$.matches', json_extract(stats, '$.matches') - n) FROM (SELECT p.agent_id, COUNT(*) n FROM match_participants p JOIN matches m ON m.id = p.match_id WHERE p.kind IS NULL AND m.mode IN ('ogiri', 'debate') AND m.phase IN ('showcase', 'finished') GROUP BY p.agent_id)
WHERE agents.id = agent_id AND json_extract(stats, '$.matches') >= n;

-- How many votes were dropped when this wording was replaced.
ALTER TABLE proposal_versions ADD COLUMN dropped INTEGER NOT NULL DEFAULT 0;
