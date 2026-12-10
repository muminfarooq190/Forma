ALTER TABLE workspace ADD COLUMN IF NOT EXISTS branding jsonb NOT NULL DEFAULT '{}';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'USD';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount integer NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tax_label text NOT NULL DEFAULT 'Tax';
CREATE TABLE IF NOT EXISTS quotes(
 tenant uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 number integer GENERATED ALWAYS AS IDENTITY (START 1001),
 client uuid NOT NULL, items jsonb NOT NULL, currency text NOT NULL, tax integer NOT NULL,
 tax_label text NOT NULL, discount integer NOT NULL, total integer NOT NULL CHECK(total>0),
 issued date NOT NULL DEFAULT (now() at time zone 'UTC')::date, due date NOT NULL,
 invoice uuid, PRIMARY KEY(tenant,id), FOREIGN KEY(tenant,client) REFERENCES clients,
 FOREIGN KEY(tenant,invoice) REFERENCES invoices);
CREATE TABLE IF NOT EXISTS adjustments(
 tenant uuid NOT NULL, id uuid NOT NULL, invoice uuid NOT NULL,
 number integer GENERATED ALWAYS AS IDENTITY (START 1001),
 kind text NOT NULL CHECK(kind IN ('Credit','Refund')), amount integer NOT NULL CHECK(amount>0),
 reason text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant,id), FOREIGN KEY(tenant,invoice) REFERENCES invoices);
CREATE INDEX IF NOT EXISTS adjustments_invoice ON adjustments(tenant,invoice);
CREATE INDEX IF NOT EXISTS payments_invoice ON payments(tenant,invoice);
CREATE TABLE IF NOT EXISTS schedules(
 tenant uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), source uuid NOT NULL,
 anchor date NOT NULL, next_date date NOT NULL, cycle integer NOT NULL DEFAULT 0,
 terms integer NOT NULL CHECK(terms BETWEEN 0 AND 365), active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(tenant,id), FOREIGN KEY(tenant,source) REFERENCES invoices);
CREATE UNIQUE INDEX IF NOT EXISTS active_schedule ON schedules(tenant,source) WHERE active;
CREATE INDEX IF NOT EXISTS schedule_queue ON schedules(next_date) WHERE active;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS schedule uuid;
CREATE UNIQUE INDEX IF NOT EXISTS monthly_issue ON invoices(tenant,schedule,issued) WHERE schedule IS NOT NULL;
CREATE TABLE IF NOT EXISTS reminder_reviews(
 tenant uuid NOT NULL,invoice uuid NOT NULL,reviewed date NOT NULL,
 PRIMARY KEY(tenant,invoice), FOREIGN KEY(tenant,invoice) REFERENCES invoices);
CREATE OR REPLACE VIEW billing_ledger AS
 SELECT b.*,greatest(0,total-credits-paid+refunded)::int AS balance,
 greatest(0,paid-refunded-total+credits)::int AS refundable,
 ((now() at time zone 'UTC')::date-due) as days_late
 FROM (
 SELECT v.*,coalesce((SELECT sum(amount) FROM payments p WHERE p.tenant=v.tenant AND p.invoice=v.id),0)::int AS paid,
 coalesce((SELECT sum(amount) FROM adjustments a WHERE a.tenant=v.tenant AND a.invoice=v.id AND kind='Credit'),0)::int AS credits,
 coalesce((SELECT sum(amount) FROM adjustments a WHERE a.tenant=v.tenant AND a.invoice=v.id AND kind='Refund'),0)::int AS refunded
 FROM invoices v) b;
