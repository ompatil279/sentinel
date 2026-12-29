CREATE TABLE alert_events(
 org_id uuid, alert_id uuid, event_id uuid,
 PRIMARY KEY(org_id,alert_id,event_id),
 FOREIGN KEY(org_id,alert_id) REFERENCES alerts,
 FOREIGN KEY(org_id,event_id) REFERENCES events
);
ALTER TABLE alert_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON alert_events TO sentinel_telemetry USING (
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid
);
GRANT SELECT,INSERT ON alert_events TO sentinel_telemetry;
ALTER TABLE alerts ADD COLUMN observed_at timestamptz;
ALTER TABLE alerts ADD COLUMN group_id uuid;
CREATE INDEX detection_scope ON events(org_id,provenance,run_id,occurred_at,event_id);
CREATE INDEX alert_history ON alerts(org_id,rule_id,version,group_id,observed_at);
