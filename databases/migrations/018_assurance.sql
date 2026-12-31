ALTER TABLE sessions ADD COLUMN assured boolean NOT NULL DEFAULT false;
CREATE INDEX session_expiry ON sessions(expires_at);
