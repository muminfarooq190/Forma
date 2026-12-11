# Forma — B2B CRM and invoicing

Version 0.7 is a working MVP for a small B2B services team. The Upwork description was unavailable. The workflow, USD sales pipeline, single owner per workspace, and product name are assumptions based on the title.

![Demo workspace](docs/Overview.png)

## Run with Docker Compose

From the project root, run `docker compose build api`, then `docker compose up -d --wait` and open http://localhost:3000. Web and API use the same image. The database uses a persistent named volume. Stop with `docker compose down`. Compose enables local-only cookies and synthetic demo data. Keep this setup on your own machine.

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
3. Use Download PDF to save the invoice. Record a $60 payment. Invoices will show $140 outstanding at zero tax. Payments lists the receipt. Record the remaining $140 to settle it.
4. Filter or search invoices, then use CSV for the displayed list. Overview totals cover the selected currency across the workspace. The chart groups invoices by issue month and shows the current split between collected and outstanding. Overdue is a subset of outstanding. Dates use UTC.

## Billing and receivables

[Ageing report preview](docs/Ageing.png) · [Example invoice PDF](docs/Invoice.pdf)

1. In **Billing → Branding**, set a business name, accent colour and footer. Only the owner can change these. PDFs use current branding when downloaded. Store a copy externally if you need the original appearance. The embedded Noto Sans font covers Latin text.
2. In **Billing → Quotes**, create a quote and optionally request customer approval. Finance can convert an eligible quote once, through its expiry date. Conversion creates an invoice with the quoted items, discount, tax and currency. Receivables start at conversion. PDFs are available for quotes, issued invoices and credit notes.
3. Direct invoices and quotes support USD, EUR, GBP, AED, INR, CAD and AUD. Deals remain USD. Dashboard, customer summary and billing figures are filtered by reporting currency, with no FX conversion. Invoice and payment lists show each document in its own currency. The payment list records gross receipts. Net invoiced excludes credits and collected totals exclude unapplied amounts owed back to customers.
4. In an invoice, select **Repeat monthly**. Choose the first future issue date and payment terms. Each generated invoice copies the original line items, currency, discount and tax. The API checks on startup and every minute, catching up at most 100 documents per run. The original day is restored after short months. **Billing → Recurring** lists active schedules and lets Finance stop future issues. Stopping leaves existing invoices intact.
5. **Issue credit** reduces the invoice value. When a credit brings that value below funds already received, **Record refund** lets Finance record an external return of funds up to the refundable amount. No payment processor is connected. Credits are gross amount adjustments without itemized tax reversals. The application does not certify statutory compliance.
6. **Billing → Ageing** groups open balances by days past due in UTC. Due-today items are current. **Reminders** automatically lists unpaid items from their due date. Open draft launches a mail client for review. Mark reviewed suppresses the item for seven days. Settled balances leave the queue. Refresh after a date change or background job. No emails are sent by the service.

### Customer quote approval

1. An owner or Finance member selects **Share quote**. Copy the link while it is visible and send it privately to the customer. **Replace link** immediately invalidates the previous link. **Revoke link** ends access.
2. Anyone holding the link can review this quote without a Forma account. They can accept or decline, enter their name and confirm once. The name is self-reported. Treat this as a record of intent. [Mobile customer preview](docs/Quote.png)
3. In **Quotes**, select **Refresh** to see the response, name and time. An active, unanswered request pauses conversion. Revoking a pending request restores manual conversion. Declined quotes stay closed even after revocation. Create a new quote for revised terms.
4. For an accepted quote, set the invoice due date and select **Convert to invoice**. Conversion closes the link. Links also expire at the end of the quote's validity date in UTC. The owner can review link changes and responses in **Activity**.

Migration 005 adds nullable review fields to existing quotes. Existing quotes keep their conversion status. Forma stores a hash of the link secret and sends the secret from the browser fragment in a JSON request body. The review page shows the current document branding.

### Customer invoice access

1. As the owner or a Finance member, open an invoice and select **Share invoice** under **Customer access**. Copy the link while it is visible and send it privately. Each link grants anyone holding it read-only access to one invoice for 30 days. Converted quotes and each recurring invoice need their own link.
2. The customer can select **Refresh** to see the latest balance, payments, credits and refunds. **Download PDF** checks the link again and generates a copy with the current balance. Both the page and customer PDF omit account emails, billing email fields and internal adjustment notes. Line descriptions and the branding footer are visible to customers. [Customer invoice preview](docs/CustomerInvoice.png)
3. **Replace link** invalidates the previous link and starts a new 30-day period. **Revoke link** blocks subsequent page requests and PDF downloads. Previously downloaded files and information already displayed stay with the recipient. Owners can review creation, replacement and revocation in **Activity**.

Migration 006 creates the invoice link table. Sharing is opt-in for existing and new invoices. The database stores the secret's SHA-256 hash. The customer page sends the secret from the URL fragment in a JSON request body.

### Upgrade from 0.3

Back up the database and stop the old API. Start one upgraded process to apply api/billing.sql. Existing invoices default to USD with no discount. Confirm balances and test a PDF before enabling schedules or scaling out. Keep the application working directory at the project root so the font files are available. Do not run older payment handlers against the new ledger.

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
| Finance | Viewer access plus quotes, invoicing, customer links, payments, credits, refund records, schedules and reminder review |
| Owner | All permissions, invitations, member management and activity history |

The API checks current permissions on every write. Refresh open browser tabs after a role change to update controls. Removing a member invalidates all their sessions. Previously loaded or downloaded data cannot be retracted. Owner access cannot be assigned or removed through the Team screen.

**Activity** shows the last 100 successful business and team changes, with actor, subject ID and local time. The database retains older events. Activity records are written in the same transaction as the change. Failed attempts, sign-ins, reads, exports and pre-upgrade activity are outside this log.

### Upgrade from 0.1

Back up the database and stop older API instances before upgrading. Old versions do not enforce roles. Start one new API process first. The startup migrations backfill existing owner accounts and bind legacy sessions to them. Confirm owner access before inviting members. Do not run older binaries against the upgraded schema. Restore the pre-upgrade database together with the old build for rollback.

## Implementation and integrity

Next.js App Router serves the React client and forwards /api to NestJS. The API uses PostgreSQL via pg, with PGlite available for local use. SQL in api/schema.sql initializes a fresh database. Passwords use scrypt. A hashed, opaque session token maps each signed-in account to a workspace. Composite foreign keys prevent references to customers or invoices in another workspace. Transactions lock deals during conversion and invoices during payment entry. Reusing the same payment UUID and payload replays the result. Manual payments only record external receipts.

Amounts use integer hundredths of the document currency. Percentage inputs use basis points. The API rounds the discount first, subtracts it from the subtotal and rounds tax on that amount. The subtotal and total are capped at 20 million currency units. Invoice numbers are global and can have gaps. The app has no jurisdiction-specific tax or invoice compliance features.

The automated integration scenario covers authorization, cross-workspace writes and reads, invalid conversion, duplicate issuance, locked deals, rounding, replay, concurrent settlement, overpayment and logout. GitHub Actions builds and tests with PostgreSQL 17 and builds the image on push and pull request.

## AWS staging

The verification workflow starts the production image with PostgreSQL in Docker Compose and exercises customer creation, quote approval, invoice conversion, shared balances, link revocation, PDF downloads, payment retries and logout through the web endpoint. The optional staging job promotes the same tested image to ECR and Fargate and verifies the running release through HTTPS. [Staging setup and rollback](infra/STAGING.md)

## Release boundaries

This is a development MVP. Before real customer use, add email delivery and verification, recovery and MFA, per-user rate limits, tamper-resistant audit storage and correction workflows, pagination for the remaining workspace data, backups and restore tests. The current workspace endpoint reads full lists. Sessions expire after 12 hours. The login throttle is per process and can group users behind the Next proxy. Outbound email delivery, payment processing, automated money transfers, SaaS subscription billing and accounting integrations are outside this release. Confirm invoice numbering, taxes, addresses and currencies against the target market. Live AWS deployment requires a configured staging account and environment.
