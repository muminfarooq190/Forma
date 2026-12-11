CREATE TABLE invoice_links (
  tenant uuid NOT NULL,
  invoice uuid NOT NULL,
  link_id uuid NOT NULL DEFAULT gen_random_uuid(),
  digest text NOT NULL UNIQUE,
  expires timestamptz NOT NULL DEFAULT (now() + interval '720 hours'),
  PRIMARY KEY (tenant, invoice),
  FOREIGN KEY (tenant, invoice) REFERENCES invoices (tenant, id) ON DELETE CASCADE
);
