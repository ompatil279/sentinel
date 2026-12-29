ALTER TABLE cases ADD COLUMN opened_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN due_at timestamptz NOT NULL DEFAULT (now()+interval '4 hours'),
 ADD COLUMN resolved_at timestamptz,
 ADD COLUMN correlation text,
 ADD COLUMN root_cause text,
 ADD COLUMN correction text,
 ADD UNIQUE(org_id,correlation);
CREATE INDEX cases_opened ON cases(org_id,opened_at DESC);
CREATE INDEX case_alerts ON alerts(org_id,case_id);
ALTER TABLE evidence ADD COLUMN content bytea CHECK(octet_length(content)<=65536),
 ADD COLUMN sha256 text;
CREATE TABLE case_history(
 org_id uuid, case_id uuid, seq bigint GENERATED ALWAYS AS IDENTITY,
 actor uuid NOT NULL REFERENCES users, action text NOT NULL, details jsonb NOT NULL,
 at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,case_id,seq), FOREIGN KEY(org_id,case_id) REFERENCES cases
);
ALTER TABLE case_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_history FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON case_history TO sentinel_telemetry USING (
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid
);
GRANT SELECT,INSERT ON case_history TO sentinel_telemetry;
GRANT UPDATE(case_id) ON alerts TO sentinel_telemetry;
GRANT UPDATE(status,assigned_to,due_at,resolved_at,root_cause,correction) ON cases TO sentinel_telemetry;
