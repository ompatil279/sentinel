CREATE TABLE labs (
 org_id uuid PRIMARY KEY, user_id uuid UNIQUE NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
 runs int NOT NULL DEFAULT 0 CHECK(runs BETWEEN 0 AND 30),
 scenario text, run_id uuid, position int NOT NULL DEFAULT 0,
 paused boolean NOT NULL DEFAULT true, speed integer NOT NULL DEFAULT 1,
 FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE INDEX lab_expiry ON labs(expires_at);

-- The migration account also runs the gateway. Limit cleanup to the selected demo.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sage_history','case_history','alert_events','alerts','cases','feed','event_outbox','events','assets','identities','sources','rules']
 LOOP
  EXECUTE format($policy$CREATE POLICY lab_read ON %I FOR SELECT TO CURRENT_USER USING (
   org_id=nullif(current_setting('sentinel.cleanup',true),'')::uuid AND org_id IN (SELECT org_id FROM labs))$policy$,t);
  EXECUTE format($policy$CREATE POLICY lab_reset ON %I FOR DELETE TO CURRENT_USER USING (
   org_id=nullif(current_setting('sentinel.cleanup',true),'')::uuid AND org_id IN (SELECT org_id FROM labs))$policy$,t);
 END LOOP;
END $$;
