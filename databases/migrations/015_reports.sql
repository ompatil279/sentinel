CREATE TABLE report_jobs(
 org_id uuid, user_id uuid, id uuid DEFAULT gen_random_uuid(), request_id uuid NOT NULL,
 template text NOT NULL, since_at timestamptz, until_at timestamptz, due_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','ready','revoked','failed','expired')),
 PRIMARY KEY(org_id,user_id,id), UNIQUE(org_id,user_id,request_id),
 FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE INDEX report_due ON report_jobs(due_at) WHERE state='queued';
CREATE TABLE report_snapshots(
 org_id uuid,user_id uuid,id uuid, captured_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,
 records jsonb NOT NULL, demo boolean NOT NULL, PRIMARY KEY(org_id,user_id,id),
 FOREIGN KEY(org_id,user_id,id) REFERENCES report_jobs ON DELETE CASCADE
);
ALTER TABLE report_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY private_reports ON report_snapshots TO sentinel_telemetry USING (
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid AND
 user_id=nullif(current_setting('sentinel.user_id',true),'')::uuid
);
GRANT SELECT,INSERT ON report_snapshots TO sentinel_telemetry;
CREATE POLICY report_expiry ON report_snapshots FOR SELECT TO CURRENT_USER USING(expires_at<=now());
CREATE POLICY remove_expired ON report_snapshots FOR DELETE TO CURRENT_USER USING(expires_at<=now());
