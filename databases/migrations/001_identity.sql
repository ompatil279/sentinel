CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120)
);
CREATE TABLE teams (
  org_id uuid REFERENCES organizations NOT NULL,
  id uuid DEFAULT gen_random_uuid(),
  name text NOT NULL,
  PRIMARY KEY (org_id,id),
  UNIQUE (org_id,name)
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email=lower(email)),
  password_hash text,
  issuer text,
  subject text,
  UNIQUE (issuer,subject),
  CHECK ((issuer IS NULL) = (subject IS NULL)),
  CHECK (password_hash IS NOT NULL OR issuer IS NOT NULL)
);
CREATE TYPE organization_role AS ENUM ('Owner','Admin','Analyst','Auditor','Viewer');
CREATE TABLE memberships (
  org_id uuid REFERENCES organizations,
  user_id uuid REFERENCES users,
  role organization_role NOT NULL,
  team_id uuid,
  PRIMARY KEY (org_id,user_id),
  FOREIGN KEY (org_id,team_id) REFERENCES teams(org_id,id)
);
CREATE TABLE sessions (
  digest text PRIMARY KEY,
  org_id uuid NOT NULL,
  user_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  FOREIGN KEY (org_id,user_id) REFERENCES memberships ON DELETE CASCADE
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE invitations (
  digest text PRIMARY KEY,
  org_id uuid NOT NULL,
  invited_by uuid NOT NULL,
  email text NOT NULL,
  role organization_role NOT NULL CHECK (role <> 'Owner'),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  FOREIGN KEY (org_id,invited_by) REFERENCES memberships
);
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations,
  actor uuid NOT NULL REFERENCES users,
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_by_org ON audit_logs(org_id,occurred_at DESC,id DESC);
