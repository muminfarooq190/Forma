# Forma — B2B CRM and invoicing

A working first release for a small B2B services team. The Upwork description was unavailable. The workflow, USD currency, single owner per workspace, and product name are assumptions based on the title.

![Demo workspace](docs/Overview.png)

## Run with Docker Compose

From the extracted folder, run `docker compose up --build` and open http://localhost:3000. The database uses a persistent named volume. Stop with `docker compose down`. Compose enables local-only cookies and synthetic demo data. Keep this setup on your own machine.

Sign in with **demo@forma.test** and **forma-demo-2026**, or select Create a workspace to start empty. All seeded company activity and contacts are fictional.

## Run without Docker

Use Node 24. From the repository root, run `npm ci`, then `npm run build` and `npm test`. Tests start a temporary API on port 4000. Stop any existing Forma API before testing. By default the tests use in-memory PGlite. To exercise PostgreSQL set TEST_DATABASE_URL to a disposable PostgreSQL database. Tests create records.

Start the API from the root in one terminal. The embedded database persists under .local.

```sh
LOCAL_DB=.local SEED_DEMO=1 INSECURE_LOCAL=1 npm run api
```

PowerShell equivalent

```powershell
$env:LOCAL_DB=".local"
$env:SEED_DEMO="1"
$env:INSECURE_LOCAL="1"
npm run api
```

Run `npm start` in a second terminal and open http://localhost:3000. Use DATABASE_URL instead of LOCAL_DB for PostgreSQL. Do not enable SEED_DEMO or INSECURE_LOCAL outside local testing.

## Walkthrough

1. In Customers, create a company with a contact and billing email. Choose New deal beside it.
2. Enter a $200 deal. In Pipeline move it to Won, then choose Create invoice. Review the due date, line items and tax. Issuing locks the associated deal. Direct invoices are also supported.
3. Use Print / PDF to save a copy in your browser. Record a $60 payment. Invoices will show $140 outstanding at zero tax. Payments lists the receipt. Record the remaining $140 to settle it.
4. Filter or search invoices, then use CSV for the displayed list. Overview totals span the entire workspace. The chart groups invoices by issue month and shows the current split between collected and outstanding. Overdue is a subset of outstanding. Dates use UTC.

## Implementation and integrity

Next.js App Router serves the React client and forwards /api to NestJS. The API uses PostgreSQL via pg, with PGlite available for local use. SQL in api/schema.sql initializes a fresh database. Passwords use scrypt. A hashed, opaque session token maps each signed-in owner to a workspace. Composite foreign keys prevent references to customers or invoices in another workspace. Transactions lock deals during conversion and invoices during payment entry. Reusing the same payment UUID and payload replays the result. Manual payments only record external receipts.

Amounts are positive integer USD cents. The API calculates tax in basis points once on the subtotal and rounds to the nearest cent. The maximum invoice total is $20 million. Invoice numbers are global and can have gaps. The app has no jurisdiction-specific tax or invoice compliance features.

The automated integration scenario covers authorization, cross-workspace writes and reads, invalid conversion, duplicate issuance, locked deals, rounding, replay, concurrent settlement, overpayment and logout. GitHub Actions builds and tests with PostgreSQL 17 and builds the image on push and pull request.

## AWS staging template

Build the default Dockerfile for linux/amd64 with its default API_ORIGIN. Push to a private ECR repository and use the digest for Image. The two containers share localhost in one Fargate task. Compose uses a different hostname and a separate web build.

infra/fargate.yaml defines a CloudFormation ECS service, task and log group. It requires an existing ECS cluster, private subnets with egress or endpoints, an HTTPS ALB with an attached IP target group on port 3000 checking /api/health, and a security group allowing port 3000 only from the ALB. Supply an execution role with ECR, logging and secret access. Provide a Secrets Manager secret containing a full PostgreSQL URL. Configure verified database TLS with the appropriate RDS CA trust bundle in the image before staging. Allow database connections only from the task security group. Initialize the schema once before scaling. Review the CloudFormation change set, cost, log retention and rollback plan before deployment. The template starts one task and does not provision the network, ALB or database.

## Release boundaries

This is a development MVP. Before real customer use, add invitations and role-based authorization, email verification, recovery and MFA, per-user rate limits, audit and correction workflows, versioned database migrations, pagination, backups and restore tests. The current workspace endpoint reads full lists. Sessions expire after 12 hours. The login throttle is per process and can group users behind the Next proxy. Invoice email, payment processing, subscription billing, refunds, credit notes and accounting integrations are outside this release. Confirm invoice numbering, taxes, addresses and currencies against the target market. Docker, hosted CI and AWS deployment still require environment validation.
