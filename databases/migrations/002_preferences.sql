CREATE TABLE dashboard_preferences (
  org_id uuid,
  user_id uuid,
  widgets text[] NOT NULL,
  PRIMARY KEY(org_id,user_id),
  FOREIGN KEY(org_id,user_id) REFERENCES memberships ON DELETE CASCADE
);
