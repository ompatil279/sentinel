CREATE TABLE event_outbox (
 org_id uuid, event_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 attempts integer NOT NULL DEFAULT 0, next_attempt timestamptz NOT NULL DEFAULT now(),
 delivered_at timestamptz, PRIMARY KEY(org_id,event_id),
 FOREIGN KEY(org_id,event_id) REFERENCES events
);
CREATE INDEX pending_delivery ON event_outbox(org_id,next_attempt) WHERE delivered_at IS NULL AND attempts<5;
CREATE TABLE feed (
 org_id uuid, event_id uuid, cursor_id bigint GENERATED ALWAYS AS IDENTITY,
 PRIMARY KEY(org_id,cursor_id), UNIQUE(org_id,event_id),
 FOREIGN KEY(org_id,event_id) REFERENCES events
);
CREATE TABLE rejections (
 org_id uuid NOT NULL REFERENCES organizations, id uuid DEFAULT gen_random_uuid(),
 reason text NOT NULL, rejected_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,id)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['event_outbox','feed','rejections'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format($policy$CREATE POLICY tenant ON %I TO sentinel_telemetry
   USING (org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid)
   WITH CHECK (org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid)$policy$,t);
  EXECUTE format('GRANT SELECT,INSERT ON %I TO sentinel_telemetry',t);
 END LOOP;
END $$;
GRANT UPDATE(attempts,next_attempt,delivered_at) ON event_outbox TO sentinel_telemetry;
