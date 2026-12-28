-- One cluster role for the telemetry data path. The migration account owns DDL.
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sentinel_telemetry') THEN
   CREATE ROLE sentinel_telemetry NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
 ELSIF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sentinel_telemetry'
    AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreatedb OR rolcreaterole)) THEN
   RAISE EXCEPTION 'Unsafe pre-existing telemetry role';
 END IF;
END $$;

CREATE TABLE identities (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 external_id text NOT NULL, department text, PRIMARY KEY(org_id,id), UNIQUE(org_id,external_id)
);
CREATE TABLE assets (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 external_id text NOT NULL, owner_id uuid, criticality smallint CHECK(criticality BETWEEN 1 AND 5),
 PRIMARY KEY(org_id,id), UNIQUE(org_id,external_id),
 FOREIGN KEY(org_id,owner_id) REFERENCES identities
);
CREATE TABLE sources (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 name text NOT NULL, last_seen timestamptz, PRIMARY KEY(org_id,id), UNIQUE(org_id,name)
);
CREATE TABLE events (
 org_id uuid REFERENCES organizations, event_id uuid,
 version smallint NOT NULL DEFAULT 1 CHECK(version=1),
 source_id uuid NOT NULL, occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 identity_id uuid, asset_id uuid, severity smallint NOT NULL CHECK(severity BETWEEN 0 AND 5),
 category text NOT NULL, provenance text NOT NULL CHECK(provenance IN ('synthetic','authorized')),
 run_id uuid, payload jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(payload)='object'),
 PRIMARY KEY(org_id,event_id),
 CHECK(provenance <> 'synthetic' OR run_id IS NOT NULL),
 FOREIGN KEY(org_id,source_id) REFERENCES sources,
 FOREIGN KEY(org_id,identity_id) REFERENCES identities,
 FOREIGN KEY(org_id,asset_id) REFERENCES assets
);
CREATE INDEX events_time ON events(org_id,occurred_at DESC,event_id DESC);
CREATE INDEX events_feed ON events(org_id,received_at,event_id);
CREATE INDEX events_source ON events(org_id,source_id,occurred_at);
CREATE INDEX events_identity ON events(org_id,identity_id,occurred_at);
CREATE INDEX events_asset ON events(org_id,asset_id,occurred_at);
CREATE TABLE rules (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(), version integer CHECK(version>0),
 definition jsonb NOT NULL, PRIMARY KEY(org_id,id,version)
);
CREATE TABLE cases (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(), title text NOT NULL,
 status text NOT NULL DEFAULT 'open', assigned_to uuid, PRIMARY KEY(org_id,id),
 FOREIGN KEY(org_id,assigned_to) REFERENCES memberships
);
CREATE TABLE alerts (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 rule_id uuid NOT NULL, version integer NOT NULL, event_id uuid NOT NULL, case_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,id),
 UNIQUE(org_id,rule_id,version,event_id),
 FOREIGN KEY(org_id,rule_id,version) REFERENCES rules,
 FOREIGN KEY(org_id,event_id) REFERENCES events,
 FOREIGN KEY(org_id,case_id) REFERENCES cases
);
CREATE TABLE risks (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 asset_id uuid, identity_id uuid, policy text NOT NULL, score smallint NOT NULL CHECK(score BETWEEN 0 AND 100),
 factors jsonb NOT NULL, assessed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,id),
 CHECK(num_nonnulls(asset_id,identity_id)=1),
 FOREIGN KEY(org_id,asset_id) REFERENCES assets,
 FOREIGN KEY(org_id,identity_id) REFERENCES identities
);
CREATE TABLE evidence (
 org_id uuid REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL, event_id uuid, storage_key text, hold boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,id),
 CHECK(event_id IS NOT NULL OR storage_key IS NOT NULL),
 FOREIGN KEY(org_id,case_id) REFERENCES cases,
 FOREIGN KEY(org_id,event_id) REFERENCES events
);
CREATE INDEX evidence_by_case ON evidence(org_id,case_id);
CREATE TABLE retention (
 org_id uuid PRIMARY KEY REFERENCES organizations,
 event_days integer NOT NULL CHECK(event_days>0),
 evidence_days integer NOT NULL CHECK(evidence_days>0)
);

CREATE FUNCTION prevent_held_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.hold THEN RAISE EXCEPTION 'Evidence under hold' USING ERRCODE='23514'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER hold_evidence BEFORE DELETE ON evidence
FOR EACH ROW EXECUTE FUNCTION prevent_held_delete();

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['identities','assets','sources','events','rules','cases','alerts','risks','evidence','retention']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format($policy$CREATE POLICY tenant ON %I TO sentinel_telemetry
   USING (org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid)
   WITH CHECK (org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid)$policy$,t);
  EXECUTE format('GRANT SELECT ON %I TO sentinel_telemetry',t);
 END LOOP;
END $$;
GRANT INSERT ON identities,assets,sources,events,rules,cases,alerts,risks,evidence TO sentinel_telemetry;
GRANT UPDATE(last_seen) ON sources TO sentinel_telemetry;
GRANT DELETE ON evidence TO sentinel_telemetry;
