CREATE TABLE IF NOT EXISTS workspace(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text UNIQUE NOT NULL, password text NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
 digest text PRIMARY KEY, tenant uuid REFERENCES workspace NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS clients(
 tenant uuid REFERENCES workspace NOT NULL, id uuid DEFAULT gen_random_uuid(), name text NOT NULL, contact text NOT NULL,email text NOT NULL, created timestamptz DEFAULT now(), PRIMARY KEY(tenant,id), UNIQUE(tenant,email));
CREATE TABLE IF NOT EXISTS deals(
 tenant uuid NOT NULL,id uuid DEFAULT gen_random_uuid(), client uuid NOT NULL,title text NOT NULL, amount integer NOT NULL CHECK(amount>0),stage text NOT NULL CHECK(stage IN ('Lead','Qualified','Proposal','Won','Lost')),created timestamptz DEFAULT now(), PRIMARY KEY(tenant,id), FOREIGN KEY(tenant,client) REFERENCES clients);
CREATE TABLE IF NOT EXISTS invoices(
 tenant uuid NOT NULL,id uuid DEFAULT gen_random_uuid(), number integer GENERATED ALWAYS AS IDENTITY (START 1001),client uuid NOT NULL,deal uuid,items jsonb NOT NULL,tax integer NOT NULL,total integer NOT NULL CHECK(total>0),issued date DEFAULT (now() at time zone 'UTC')::date, due date NOT NULL,created timestamptz DEFAULT now(), PRIMARY KEY(tenant,id), UNIQUE(tenant,deal), FOREIGN KEY(tenant,client) REFERENCES clients, FOREIGN KEY(tenant,deal) REFERENCES deals);
CREATE TABLE IF NOT EXISTS payments(
 tenant uuid NOT NULL,invoice uuid NOT NULL,id uuid NOT NULL,amount integer NOT NULL CHECK(amount>0),created timestamptz DEFAULT now(),PRIMARY KEY(tenant,id),FOREIGN KEY(tenant,invoice) REFERENCES invoices);
