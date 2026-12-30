CREATE TABLE cloud_accounts (
 org_id uuid REFERENCES organizations, account_key uuid, alias text NOT NULL, regions text[] NOT NULL,
 PRIMARY KEY(org_id,account_key), UNIQUE(org_id,alias)
);
CREATE TABLE cloud_activity (
 org_id uuid, event_id uuid, account_key uuid NOT NULL, original_id uuid NOT NULL,
 operation text NOT NULL, service text NOT NULL, region text NOT NULL,
 resources text[] NOT NULL, change_kind text NOT NULL, unapproved boolean NOT NULL,
 PRIMARY KEY(org_id,event_id), UNIQUE(org_id,account_key,original_id),
 FOREIGN KEY(org_id,event_id) REFERENCES events,
 FOREIGN KEY(org_id,account_key) REFERENCES cloud_accounts
);
CREATE INDEX cloud_resources ON cloud_activity USING gin(resources);
ALTER TABLE cloud_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_activity FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON cloud_accounts TO sentinel_telemetry
 USING(org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid);
CREATE POLICY tenant ON cloud_activity TO sentinel_telemetry
 USING(org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid);
GRANT SELECT,INSERT ON cloud_accounts,cloud_activity TO sentinel_telemetry;
