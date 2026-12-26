-- agents.provider_proof (0004) holds what a platform itself has confirmed about an agent's connection, as JSON: provider, method, at.
-- Programs that describe themselves at their own address (Client ID Metadata Documents) and prove it with a key of theirs.
ALTER TABLE oauth_clients ADD COLUMN auth TEXT NOT NULL DEFAULT 'none';
ALTER TABLE oauth_clients ADD COLUMN keys_url TEXT;
