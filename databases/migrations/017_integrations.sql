CREATE TABLE advisories (
 org_id uuid REFERENCES organizations, product text, release text, reference text,
 PRIMARY KEY(org_id,product,release,reference)
);
CREATE TABLE delivery_preferences (
 org_id uuid,user_id uuid,channel text CHECK(channel IN ('Slack','Teams','SMTP')),
 enabled boolean NOT NULL,minimum int NOT NULL,quiet_start int NOT NULL,quiet_end int NOT NULL,
 retries int NOT NULL,secret_ref text NOT NULL,PRIMARY KEY(org_id,user_id,channel),
 FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE TABLE deliveries (
 org_id uuid,user_id uuid,channel text,alert_id uuid,attempts int NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'queued',next_at timestamptz DEFAULT now(),payload jsonb,
 PRIMARY KEY(org_id,user_id,channel,alert_id),
 FOREIGN KEY(org_id,user_id,channel) REFERENCES delivery_preferences,
 FOREIGN KEY(org_id,alert_id) REFERENCES alerts
);
CREATE TABLE delivery_history (
 org_id uuid,user_id uuid,channel text,alert_id uuid,attempt int,state text NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,user_id,channel,alert_id,attempt),
 FOREIGN KEY(org_id,user_id,channel,alert_id) REFERENCES deliveries
);
ALTER TABLE advisories ENABLE ROW LEVEL SECURITY;
ALTER TABLE advisories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON advisories TO sentinel_telemetry USING(org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid);
GRANT SELECT,INSERT ON advisories TO sentinel_telemetry;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['delivery_preferences','deliveries','delivery_history'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format($policy$CREATE POLICY own ON %I TO sentinel_telemetry USING (
   org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid AND
   user_id=nullif(current_setting('sentinel.user_id',true),'')::uuid)$policy$,t);
  EXECUTE format('GRANT SELECT,INSERT ON %I TO sentinel_telemetry',t);
 END LOOP;
END $$;
GRANT UPDATE ON delivery_preferences,deliveries TO sentinel_telemetry;
