CREATE TABLE sage_history(
 org_id uuid,user_id uuid,id uuid DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT now(),
 topic text NOT NULL,locale text NOT NULL,mode text NOT NULL,answer text NOT NULL,
 citations uuid[] NOT NULL CHECK(cardinality(citations)<=8),helpful boolean,
 PRIMARY KEY(org_id,id),FOREIGN KEY(org_id,user_id) REFERENCES memberships ON DELETE CASCADE
);
CREATE INDEX sage_recent ON sage_history(org_id,user_id,created_at DESC);
ALTER TABLE sage_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE sage_history FORCE ROW LEVEL SECURITY;
CREATE POLICY own_history ON sage_history TO sentinel_telemetry USING(
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid AND
 user_id=nullif(current_setting('sentinel.user_id',true),'')::uuid
);
GRANT SELECT,INSERT,UPDATE(helpful) ON sage_history TO sentinel_telemetry;
