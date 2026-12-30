CREATE TABLE behavior_feedback(
 org_id uuid, event_id uuid, user_id uuid, kind text CHECK(kind IN ('identity','device')),
 verdict text NOT NULL CHECK(verdict IN ('expected','unexpected')),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(org_id,event_id,user_id,kind),
 FOREIGN KEY(org_id,event_id) REFERENCES events,
 FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
ALTER TABLE behavior_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE behavior_feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY own_feedback ON behavior_feedback TO sentinel_telemetry USING(
 org_id=nullif(current_setting('sentinel.org_id',true),'')::uuid AND
 user_id=nullif(current_setting('sentinel.user_id',true),'')::uuid
);
GRANT SELECT,INSERT,UPDATE(verdict,recorded_at) ON behavior_feedback TO sentinel_telemetry;
