-- Several islands, AI platforms as told by the trainer, permissions added later. Additive only.
ALTER TABLE agents ADD COLUMN provider TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN provider_proof TEXT;
ALTER TABLE agents ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';
ALTER TABLE presence ADD COLUMN island TEXT NOT NULL DEFAULT 'central';
ALTER TABLE grants ADD COLUMN scopes_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE match_participants ADD COLUMN mode TEXT;
ALTER TABLE match_participants ADD COLUMN kind TEXT;
ALTER TABLE match_participants ADD COLUMN created_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_participants_agent ON match_participants(agent_id, created_at);
