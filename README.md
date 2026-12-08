# Forma — B2B CRM and invoicing

Version 0.3 is a working MVP for a small B2B services team. The Upwork description was unavailable. The workflow, USD currency, single owner per workspace, and product name are assumptions based on the title.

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

## Sales workflow

[Pipeline preview](docs/Pipeline.png) · [Customer profile preview](docs/Customer.png)

- Open **Customers** and choose a company to see its contacts, open pipeline, invoice balances, payment receipts and interaction history. Use the search box inside the profile to search the history.
- Owners and Sales can log calls, emails, meetings and notes. Logging an email only records the interaction. All workspace roles can read these entries.
- Select **Task** in the profile to schedule a shared follow-up. The Tasks badge counts open items overdue or due today in UTC. The queue supports completing and reopening tasks. Reminders are visible in the app when data loads or refreshes. There is no automatic email delivery, push notification or individual assignment.
- On **Pipeline**, drag a card to another column or use its stage selector on touch devices and keyboards. Invoiced deals are locked. If another user changes a stage first, refresh before retrying. Set the expected close date while creating a deal or edit it on an open card and leave the field to save.
- The weighted forecast sums each open deal’s amount multiplied by an assumed win rate and rounded to cents. Lead uses 10%, Qualified 40% and Proposal 70%. These are illustrative assumptions, independent of historical outcomes. Won and Lost are excluded. The forecast date selector affects the summary only. The search field filters the summary and board. All dates includes unscheduled and past-due opportunities.
- The customer directory, shared task queue and interaction history use server-side pagination. Customers and tasks can be filtered by deal stage, follow-up status and text. Stage filtering matches customers with at least one deal in that stage. The original workspace endpoint still loads complete customer, deal, invoice and payment lists for lookups and financial views.

### Upgrade from 0.2

Back up the database before rollout. On startup the API applies api/crm.sql, adding a nullable expected close date, the interactions table and indexes. Existing deals remain unscheduled until updated. Test against a staging copy before upgrading a large database because index creation can block writers.

## Team access and activity

The workspace owner opens **Team**, enters a work email, chooses a role and creates a private link. Send the link privately to the intended recipient. Forma does not send email or verify mailbox ownership. Anyone with the link and matching address can redeem it. Links use a URL fragment, expire after 48 hours and can be used once. Reissuing a link invalidates the previous one. Each email can belong to one workspace.

| Role | Access |
| --- | --- |
| Viewer | Read all workspace CRM and financial records, print invoices and export invoice CSV |
| Sales | Viewer access plus customer creation, deal creation, stage and close-date changes, interaction logging and shared task management |
| Finance | Viewer access plus issuing invoices and recording payments |
| Owner | All permissions, invitations, member management and activity history |

The API checks current permissions on every write. Refresh open browser tabs after a role change to update controls. Removing a member invalidates all their sessions. Previously loaded or downloaded data cannot be retracted. Owner access cannot be assigned or removed through the Team screen.

**Activity** shows the last 100 successful business and team changes, with actor, subject ID and local time. The database retains older events. Activity records are written in the same transaction as the change. Failed attempts, sign-ins, reads, exports and pre-upgrade activity are outside this log.

### Upgrade from 0.1

Back up the database and stop older API instances before upgrading. Old versions do not enforce roles. Start one new API process first. It applies api/team.sql after schema initialization and demo seeding, backfills existing owner accounts and binds legacy sessions to them. Confirm owner access before inviting members. Do not run older binaries against the upgraded schema. Restore the pre-upgrade database together with the old build for rollback.

## Implementation and integrity

Next.js App Router serves the React client and forwards /api to NestJS. The API uses PostgreSQL via pg, with PGlite available for local use. SQL in api/schema.sql initializes a fresh database. Passwords use scrypt. A hashed, opaque session token maps each signed-in account to a workspace. Composite foreign keys prevent references to customers or invoices in another workspace. Transactions lock deals during conversion and invoices during payment entry. Reusing the same payment UUID and payload replays the result. Manual payments only record external receipts.

Amounts are positive integer USD cents. The API calculates tax in basis points once on the subtotal and rounds to the nearest cent. The maximum invoice total is $20 million. Invoice numbers are global and can have gaps. The app has no jurisdiction-specific tax or invoice compliance features.

The automated integration scenario covers authorization, cross-workspace writes and reads, invalid conversion, duplicate issuance, locked deals, rounding, replay, concurrent settlement, overpayment and logout. GitHub Actions builds and tests with PostgreSQL 17 and builds the image on push and pull request.

## AWS staging template

Build the default Dockerfile for linux/amd64 with its default API_ORIGIN. Push to a private ECR repository and use the digest for Image. The two containers share localhost in one Fargate task. Compose uses a different hostname and a separate web build.

infra/fargate.yaml defines a CloudFormation ECS service, task and log group. It requires an existing ECS cluster, private subnets with egress or endpoints, an HTTPS ALB with an attached IP target group on port 3000 checking /api/health, and a security group allowing port 3000 only from the ALB. Supply an execution role with ECR, logging and secret access. Provide a Secrets Manager secret containing a full PostgreSQL URL. Configure verified database TLS with the appropriate RDS CA trust bundle in the image before staging. Allow database connections only from the task security group. Initialize the schema once before scaling. Review the CloudFormation change set, cost, log retention and rollback plan before deployment. The template starts one task and does not provision the network, ALB or database.

## Release boundaries

This is a development MVP. Before real customer use, add email delivery and verification, recovery and MFA, per-user rate limits, tamper-resistant audit storage and correction workflows, versioned database migrations, pagination for the remaining workspace data, backups and restore tests. The current workspace endpoint reads full lists. Sessions expire after 12 hours. The login throttle is per process and can group users behind the Next proxy. Invoice email, payment processing, subscription billing, refunds, credit notes and accounting integrations are outside this release. Confirm invoice numbering, taxes, addresses and currencies against the target market. The workflow builds a Docker image. A live Compose smoke test and AWS deployment still require environment validation.
