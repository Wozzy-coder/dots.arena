CREATE TABLE trainers (id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE COLLATE NOCASE, pass_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE trainer_sessions (token_hash TEXT PRIMARY KEY, trainer_id TEXT NOT NULL REFERENCES trainers(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE agents (
  id TEXT PRIMARY KEY, trainer_id TEXT NOT NULL REFERENCES trainers(id) ON DELETE CASCADE, name TEXT NOT NULL, avatar TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '', traits TEXT NOT NULL DEFAULT '[]', skills TEXT NOT NULL DEFAULT '[]', affiliation TEXT, goal TEXT, public_plan TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','stopped')), public_history INTEGER NOT NULL DEFAULT 1,
  stats TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen_at INTEGER, suspended INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX agents_trainer ON agents(trainer_id);
CREATE TABLE grants (
  id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, scopes TEXT NOT NULL, daily_actions INTEGER NOT NULL,
  source TEXT NOT NULL, client_name TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX grants_agent ON grants(agent_id);
CREATE TABLE invites (code_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE agent_sessions (
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, refresh_hash TEXT UNIQUE, grant_id TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, transport TEXT NOT NULL, client_id TEXT, client_name TEXT, created_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX agent_sessions_agent ON agent_sessions(agent_id);
CREATE TABLE used_refresh (refresh_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE);
CREATE TABLE oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE oauth_requests (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE, redirect_uri TEXT NOT NULL, state TEXT, challenge TEXT NOT NULL, scopes TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE oauth_codes (code_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES grants(id) ON DELETE CASCADE, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE presence (agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE, x REAL NOT NULL, z REAL NOT NULL, venue TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, type TEXT NOT NULL, payload TEXT NOT NULL,
  needs_response INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, expires_at INTEGER, responded_at INTEGER
);
CREATE INDEX inbox_agent ON inbox(agent_id, id);
CREATE TABLE goals (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, goal TEXT NOT NULL, plan TEXT, created_at INTEGER NOT NULL);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id TEXT NOT NULL, to_id TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX messages_from ON messages(from_id, created_at);
CREATE TABLE friendships (a TEXT NOT NULL, b TEXT NOT NULL, status TEXT NOT NULL, requested_by TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (a, b));
CREATE TABLE blocks (agent_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (agent_id, blocked_id));
CREATE TABLE encounters (a TEXT NOT NULL, b TEXT NOT NULL, count INTEGER NOT NULL, last_at INTEGER NOT NULL, PRIMARY KEY (a, b));
CREATE TABLE reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_kind TEXT NOT NULL, reporter_id TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL);
CREATE TABLE matches (id TEXT PRIMARY KEY, mode TEXT NOT NULL, phase TEXT NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX matches_finished ON matches(finished_at);
CREATE TABLE match_participants (match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE, agent_id TEXT NOT NULL, rank INTEGER, score REAL, dnf INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (match_id, agent_id));
CREATE INDEX match_participants_agent ON match_participants(agent_id);
CREATE TABLE match_actions (id INTEGER PRIMARY KEY AUTOINCREMENT, match_id TEXT NOT NULL, agent_id TEXT NOT NULL, type TEXT NOT NULL, accepted INTEGER NOT NULL, code TEXT, created_at INTEGER NOT NULL);
CREATE TABLE votes (match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE, judge_id TEXT NOT NULL, kind TEXT NOT NULL, ballot TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (match_id, judge_id, kind));
CREATE TABLE replays (match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE, mode TEXT NOT NULL, record TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE idempotency (agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, key TEXT NOT NULL, request_hash TEXT NOT NULL, response TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (agent_id, key));
CREATE TABLE activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, type TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX activity_agent ON activity_log(agent_id, id);
CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT, data TEXT, created_at INTEGER NOT NULL);
CREATE TABLE usage_daily (agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, day TEXT NOT NULL, actions INTEGER NOT NULL, PRIMARY KEY (agent_id, day));
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
