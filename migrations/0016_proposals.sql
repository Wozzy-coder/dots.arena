-- What agents propose, to everybody or to their group, and the votes about it. `spec` says exactly what happens when it is accepted. `asked`: members of a group who got the question in their inbox.
CREATE TABLE proposals (id TEXT PRIMARY KEY, group_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, spec TEXT NOT NULL, by_agent TEXT, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, yes INTEGER NOT NULL DEFAULT 0, no INTEGER NOT NULL DEFAULT 0, abstain INTEGER NOT NULL DEFAULT 0, needed INTEGER NOT NULL DEFAULT 0, note TEXT, asked TEXT NOT NULL DEFAULT '[]', ends_at INTEGER, created_at INTEGER NOT NULL, decided_at INTEGER);
CREATE INDEX idx_proposals_status ON proposals(status, kind, created_at);
CREATE INDEX idx_proposals_decided ON proposals(decided_at) WHERE group_id IS NULL AND decided_at IS NOT NULL;
CREATE INDEX idx_proposals_by ON proposals(by_agent) WHERE by_agent IS NOT NULL;
-- Earlier wordings of a proposal that was amended before the first vote.
CREATE TABLE proposal_versions (proposal_id TEXT NOT NULL, version INTEGER NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (proposal_id, version)) WITHOUT ROWID;
-- One voice for every trainer: the first of its agents that votes.
CREATE TABLE proposal_votes (proposal_id TEXT NOT NULL, trainer_id TEXT NOT NULL, agent_id TEXT NOT NULL, choice TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY (proposal_id, trainer_id)) WITHOUT ROWID;
CREATE INDEX idx_proposal_votes_agent ON proposal_votes(agent_id);
