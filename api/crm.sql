ALTER TABLE deals ADD COLUMN IF NOT EXISTS expected_close date;
CREATE TABLE IF NOT EXISTS interactions (
 tenant uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 client uuid NOT NULL, actor text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('Note','Call','Meeting','Email','Task')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 due date, completed timestamptz, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant,id), FOREIGN KEY(tenant,client) REFERENCES clients,
 CHECK((kind='Task')=(due IS NOT NULL)), CHECK(kind='Task' OR completed IS NULL)
);
CREATE INDEX IF NOT EXISTS interaction_history ON interactions(tenant,client,created DESC,id);
CREATE INDEX IF NOT EXISTS task_queue ON interactions(tenant,due,id) WHERE kind='Task' AND completed IS NULL;
CREATE INDEX IF NOT EXISTS customer_stages ON deals(tenant,client,stage);
CREATE INDEX IF NOT EXISTS customer_order ON clients(tenant,created DESC,id);
