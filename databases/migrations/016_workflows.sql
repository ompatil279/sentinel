CREATE TABLE workflows(
 org_id uuid,id uuid,author uuid NOT NULL,approver uuid,
 case_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('assign','review','draft')),
 target uuid NOT NULL, note text NOT NULL, revision int NOT NULL DEFAULT 1,
 state text NOT NULL DEFAULT 'preview' CHECK(state IN ('preview','pending','approved','cancelled','rejected','completed')),
 expires_at timestamptz DEFAULT now()+interval '30 minutes' NOT NULL,
 PRIMARY KEY(org_id,id), CHECK(author<>approver),
 FOREIGN KEY(org_id,case_id) REFERENCES cases,
 FOREIGN KEY(org_id,author) REFERENCES memberships,
 FOREIGN KEY(org_id,target) REFERENCES memberships,
 FOREIGN KEY(org_id,approver) REFERENCES memberships
);
CREATE TABLE workflow_log(
 org_id uuid,id uuid,seq bigint GENERATED ALWAYS AS IDENTITY,
 actor uuid NOT NULL,action text NOT NULL,revision int NOT NULL,at timestamptz DEFAULT now(),preview jsonb NOT NULL,
 PRIMARY KEY(org_id,id,seq),FOREIGN KEY(org_id,id) REFERENCES workflows
);
CREATE TABLE workflow_results(
 org_id uuid,id uuid,kind text NOT NULL,recipient uuid NOT NULL,content text NOT NULL,created_at timestamptz DEFAULT now(),
 PRIMARY KEY(org_id,id),FOREIGN KEY(org_id,id) REFERENCES workflows
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['workflows','workflow_log','workflow_results'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format($policy$CREATE POLICY tenant ON %I TO sentinel_telemetry USING (
   org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid)$policy$,t);
  EXECUTE format('GRANT SELECT,INSERT ON %I TO sentinel_telemetry',t);
 END LOOP;
END $$;
GRANT UPDATE(kind,target,note,revision,state,approver,expires_at) ON workflows TO sentinel_telemetry;
