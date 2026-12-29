CREATE INDEX events_category ON events(org_id,category,occurred_at DESC);
CREATE INDEX events_severity ON events(org_id,severity,occurred_at DESC);
CREATE INDEX events_words ON events USING gin(to_tsvector('simple',category || ' ' || payload::text));
CREATE TABLE saved_views (
 org_id uuid, user_id uuid, id uuid DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
 filters jsonb NOT NULL, shared boolean NOT NULL DEFAULT false,
 PRIMARY KEY(org_id,id),
 FOREIGN KEY(org_id,user_id) REFERENCES memberships ON DELETE CASCADE
);
ALTER TABLE saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_views FORCE ROW LEVEL SECURITY;
CREATE POLICY visible_views ON saved_views FOR SELECT TO sentinel_telemetry USING (
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid
 AND (shared OR user_id=nullif(current_setting('sentinel.user_id',true),'')::uuid));
CREATE POLICY enter_views ON saved_views FOR INSERT TO sentinel_telemetry WITH CHECK (
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid
 AND user_id=nullif(current_setting('sentinel.user_id',true),'')::uuid);
GRANT SELECT,INSERT ON saved_views TO sentinel_telemetry;
