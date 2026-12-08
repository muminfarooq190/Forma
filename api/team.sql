CREATE TABLE IF NOT EXISTS accounts (
  tenant uuid NOT NULL REFERENCES workspace,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK(role IN ('Owner','Sales','Finance','Viewer')),
  password text,
  PRIMARY KEY (tenant,id),
  CHECK ((role='Owner') = (password IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON accounts(tenant) WHERE role='Owner';
-- Existing owners retain their original password hashes in workspace.
INSERT INTO accounts(tenant,id,email,role)
SELECT id,id,email,'Owner' FROM workspace ON CONFLICT (tenant,id) DO NOTHING;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS account_id uuid;
UPDATE sessions SET account_id=tenant WHERE account_id IS NULL;
ALTER TABLE sessions ALTER COLUMN account_id SET NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='sessions'::regclass AND conname='sessions_account_fk') THEN
  ALTER TABLE sessions ADD CONSTRAINT sessions_account_fk FOREIGN KEY(tenant,account_id) REFERENCES accounts(tenant,id) ON DELETE CASCADE;
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS invitations (
  tenant uuid NOT NULL REFERENCES workspace,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  role text NOT NULL CHECK(role IN ('Sales','Finance','Viewer')),
  digest text NOT NULL UNIQUE,
  expires timestamptz NOT NULL DEFAULT now()+interval '48 hours',
  UNIQUE(tenant,email)
);
CREATE TABLE IF NOT EXISTS activity (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant uuid NOT NULL REFERENCES workspace,
  actor text NOT NULL,
  event text NOT NULL,
  subject uuid NOT NULL,
  detail text NOT NULL,
  created timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS activity_workspace ON activity(tenant,seq DESC);
