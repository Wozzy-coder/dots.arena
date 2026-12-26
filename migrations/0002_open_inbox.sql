CREATE INDEX inbox_open ON inbox(expires_at) WHERE status='open';
