ALTER TABLE assets ADD COLUMN platform text,
 ADD COLUMN inventory_at timestamptz,
 ADD COLUMN inventory_source text,
 ADD COLUMN applications text[] NOT NULL DEFAULT '{}';
GRANT UPDATE(platform,inventory_at,inventory_source,applications,criticality,owner_id) ON assets TO sentinel_telemetry;
CREATE INDEX asset_pulses ON events(org_id,asset_id,occurred_at DESC) WHERE category='heartbeat';
CREATE TABLE inventory_history (
 org_id uuid,asset_id uuid,source text,observed_at timestamptz,
 platform text NOT NULL,criticality smallint NOT NULL,owner_ref text,applications text[] NOT NULL,
 PRIMARY KEY(org_id,asset_id,source,observed_at),
 FOREIGN KEY(org_id,asset_id) REFERENCES assets
);
ALTER TABLE inventory_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_history FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON inventory_history TO sentinel_telemetry USING(
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid
);
GRANT SELECT,INSERT ON inventory_history TO sentinel_telemetry;
