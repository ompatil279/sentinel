CREATE TABLE frameworks (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(), name text NOT NULL, version int NOT NULL CHECK(version>0),
 PRIMARY KEY(org_id,id), UNIQUE(org_id,name,version)
);
CREATE TABLE controls (
 org_id uuid, id uuid DEFAULT gen_random_uuid(), framework uuid NOT NULL, title text NOT NULL,
 PRIMARY KEY(org_id,id), UNIQUE(org_id,framework,title),
 FOREIGN KEY(org_id,framework) REFERENCES frameworks
);
CREATE TABLE assessments (
 org_id uuid, id bigint GENERATED ALWAYS AS IDENTITY, control_id uuid NOT NULL,
 owner_id uuid NOT NULL, assessor uuid NOT NULL, assessed_at timestamptz NOT NULL DEFAULT now(),
 verdict text NOT NULL CHECK(verdict IN ('Pass','Gap','Exception')), review_on date NOT NULL,
 evidence_id uuid, evidence_until date, exception_until date, note text NOT NULL,
 PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,control_id) REFERENCES controls,
 FOREIGN KEY(org_id,owner_id) REFERENCES memberships, FOREIGN KEY(org_id,assessor) REFERENCES memberships,
 FOREIGN KEY(org_id,evidence_id) REFERENCES evidence
);
CREATE INDEX assessment_latest ON assessments(org_id,control_id,id DESC);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['frameworks','controls','assessments'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format($policy$CREATE POLICY tenant ON %I TO sentinel_telemetry USING (
   org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid)$policy$,t);
  EXECUTE format('GRANT SELECT,INSERT ON %I TO sentinel_telemetry',t);
 END LOOP;
END $$;
GRANT INSERT,UPDATE(event_days,evidence_days) ON retention TO sentinel_telemetry;
