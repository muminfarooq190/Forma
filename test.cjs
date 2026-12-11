const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const base = "http://127.0.0.1:4000/api/";
test("workspace isolation and invoice ledger", async (t) => {
  const proc = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      LOCAL_DB: "memory://",
      DATABASE_URL: process.env.TEST_DATABASE_URL || "",
      SEED_DEMO: "0",
      API_HOST: "127.0.0.1",
    },
    stdio: "inherit",
  });
  t.after(() => proc.kill());
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw Error("API exited");
    if (await fetch(base + "health").catch(() => null)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  async function call(path, cookie = "", body, status = body ? 201 : 200) {
    const r = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const value = await r.json();
    assert.equal(r.status, status, JSON.stringify(value));
    return path === "session" && r.ok
      ? r.headers.get("set-cookie").split(";")[0]
      : value;
  }
  const create = () =>
    call("session", "", {
      email: randomUUID() + "@example.org",
      password: randomUUID(),
      name: "Test",
    });
  const a = await create(),
    b = await create();
  const action = (body, status) => call("action", a, body, status);
  await call("workspace", "", undefined, 401);
  const { id: client } = await action({
    type: "client",
    name: "A",
    contact: "Sam",
    email: "sam@example.org",
  });
  const sale = { type: "deal", client, title: "Support", amount: 1000 };
  await call("action", b, sale, 400);
  const { id: deal } = await action(sale);
  const bill = {
    type: "invoice",
    client,
    deal,
    items: [{ description: "Service", qty: 3, rate: 333 }],
    tax: 500,
    due: "2027-01-01",
  };
  await action(bill, 400);
  await action({ type: "stage", id: deal, stage: "Won" });
  const { id: invoice } = await action(bill);
  await action(bill, 409);
  await action({ type: "stage", id: deal, stage: "Lost" }, 400);
  assert.equal((await call("workspace", a)).invoices[0].total, 1049);
  const pay = { type: "payment", invoice, id: randomUUID(), amount: 400 };
  await call("action", b, pay, 400);
  await action(pay);
  await action(pay);
  await action({ ...pay, id: randomUUID(), amount: 650 }, 400);
  const rs = await Promise.all(
    [1, 2].map(() =>
      fetch(base + "action", {
        method: "POST",
        headers: { cookie: a, "content-type": "application/json" },
        body: JSON.stringify({ ...pay, id: randomUUID(), amount: 649 }),
      }),
    ),
  );
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 400]);
  assert.equal((await call("workspace", a)).payments.length, 2);
  assert.equal((await call("workspace", b)).invoices.length, 0);
  await t.test(
    "team access, invitation lifecycle and audit isolation",
    async () => {
      const email = randomUUID() + "@example.org";
      const creds = { email, password: randomUUID() };
      const invite = { type: "invite", email, role: "Sales" };
      const team = (body, status) => call("team", a, body, status);
      const state = () => call("workspace", a);
      const owner = (await state()).members[0];
      await team({ type: "remove", id: owner.id }, 400);
      await team({ ...invite, role: "Owner" }, 400);
      const revoked = await team(invite);
      const pending = (await state()).invites[0];
      await call("team", b, { type: "revoke", id: pending.id }, 400);
      await team({ type: "revoke", id: pending.id });
      await call("session", "", { ...creds, code: revoked.code }, 400);
      const old = await team(invite);
      const { code } = await team(invite);
      await call("session", "", { ...creds, code: old.code }, 400);
      await call(
        "session",
        "",
        { ...creds, email: "wrong@example.test", code },
        400,
      );
      const member = await call("session", "", { ...creds, code });
      await call("session", "", { ...creds, code }, 400);
      const second = await call("session", "", creds);
      const memberState = await call("workspace", member);
      assert.equal(memberState.workspace.role, "Sales");
      assert.equal(memberState.activity, undefined);
      assert.equal(memberState.members, undefined);
      assert.equal(memberState.invites, undefined);
      const id = (await state()).members.find((m) => m.email === email).id;
      await call("team", member, invite, 403);
      await call("team", b, { type: "role", id, role: "Viewer" }, 400);
      const note = {
        type: "interaction",
        kind: "Note",
        body: "Internal handoff",
        client,
      };
      await call("billing", member, { type: "review", invoice }, 403);
      const share = { type: "shareQuote", id: randomUUID(), review_id: null };
      const invoiceLink = { type: "shareInvoice", id: invoice, link_id: null };
      await call("billing", member, share, 403);
      await call("billing", member, invoiceLink, 403);
      await call("crm", member, note);
      await call("action", member, sale);
      await call("action", member, bill, 403);
      await call("action", member, pay, 403);
      await team({ type: "role", id, role: "Viewer" });
      await call("billing", member, share, 403);
      await call("billing", member, invoiceLink, 403);
      await call("crm", member, note, 403);
      await call("action", member, sale, 403);
      await call("action", member, bill, 403);
      await team({ type: "role", id, role: "Finance" });
      const access = await call("billing", member, invoiceLink);
      await call("billing", member, {
        type: "revokeInvoice",
        id: invoice,
        link_id: access.link_id,
      });
      await call("billing", member, {
        type: "quote",
        id: share.id,
        client,
        items: bill.items,
        tax: bill.tax,
        due: "2099-01-01",
      });
      const shared = await call("billing", member, share);
      await call("billing", member, {
        type: "revokeQuote",
        id: share.id,
        review_id: shared.review_id,
      });
      await call("crm", member, note, 403);
      await call("action", member, sale, 403);
      const direct = await call("action", member, { ...bill, deal: undefined });
      await call("action", member, {
        ...pay,
        id: randomUUID(),
        invoice: direct.id,
      });
      await team({ type: "remove", id });
      await call("workspace", member, undefined, 401);
      await call("workspace", second, undefined, 401);
      await call("session", "", creds, 401);
      const { activity } = await state();
      assert.equal(
        activity.filter((e) => e.event === "Payment recorded").length,
        3,
      );
      assert.ok(
        activity.some((e) => e.actor === email && e.event === "Invoice issued"),
      );
      assert.equal(activity[0].event, "Member removed");
      assert.equal(JSON.stringify(activity).includes(code), false);
      assert.equal((await call("workspace", b)).activity.length, 0);
    },
  );
  await t.test(
    "CRM paging, filters, reminders, tenant boundaries and stage concurrency",
    async () => {
      const read = (query, cookie = a) => call("crm?" + query, cookie);
      const note = {
        type: "interaction",
        kind: "Call",
        client,
        body: "Discuss renewal",
      };
      const task = {
        type: "task",
        client,
        body: "Send quote",
        due: "2001-02-01",
      };
      await call("crm", b, note, 409);
      await call("crm", a, { ...task, due: "2028-02-30" }, 400);
      await call("crm", a, { ...note, body: "  " }, 400);
      await call("crm", a, note);
      const { id } = await call("crm", a, task);
      assert.equal((await read("view=history&client=" + client, b)).total, 0);
      assert.equal((await read("view=tasks", b)).total, 0);
      assert.equal(
        (await read("view=history&client=" + client + "&size=1&page=2")).rows[0]
          .body,
        note.body,
      );
      assert.equal(
        (await read("view=tasks&status=Overdue&search=QUOTE")).rows[0].id,
        id,
      );
      assert.equal(
        (await read("view=customers&stage=Won&status=Overdue")).rows[0].next,
        task.due,
      );
      assert.equal((await call("workspace", a)).reminders, 1);
      const change = { type: "complete", id, done: true };
      await call("crm", b, change, 409);
      await call("crm", a, change);
      await call("crm", a, change, 409);
      assert.equal((await read("view=tasks&status=Open")).total, 0);
      assert.equal((await read("view=tasks&status=Completed")).total, 1);
      assert.equal((await call("workspace", a)).reminders, 0);
      await call("crm", a, { ...change, done: false });
      assert.equal((await read("view=tasks&status=Open")).total, 1);
      await call("crm?view=customers&size=51", a, undefined, 400);
      await call("crm?view=history", a, undefined, 400);
      const customer = await action({
        type: "client",
        name: "B",
        email: "second@example.org",
        contact: "K",
      });
      assert.equal(
        (await read("view=customers&page=2&size=1")).rows[0].id,
        client,
      );
      const sale2 = await action({
        ...sale,
        client: customer.id,
        expected_close: "2030-04-10",
      });
      const schedule = { type: "schedule", id: sale2.id, date: "2030-05-11" };
      await call("crm", b, schedule, 409);
      await call("crm", a, schedule);
      assert.equal(
        (await call("workspace", a)).deals.find((x) => x.id === sale2.id)
          .expected_close,
        schedule.date,
      );
      await action({
        type: "stage",
        id: sale2.id,
        previous: "Lead",
        stage: "Qualified",
      });
      await action(
        { type: "stage", id: sale2.id, previous: "Lead", stage: "Lost" },
        400,
      );
      assert.equal(
        (await read("view=customers&stage=Qualified")).rows[0].id,
        customer.id,
      );
      assert.equal(
        (await read("view=customers&stage=Qualified&status=Open")).total,
        0,
      );
    },
  );
  await t.test(
    "quotes, currency, credits, refunds, reminders and documents",
    async () => {
      const write = (body, status) => call("billing", a, body, status);
      const state = () => call("workspace", a);
      const quote = {
        type: "quote",
        id: randomUUID(),
        currency: "INR",
        discount: 1000,
        tax: 1800,
        tax_label: "GST",
        items: [{ description: "Consulting", rate: 10000, qty: 1 }],
        due: "2099-01-01",
        client,
      };
      await call("billing", b, quote, 409);
      await write({ ...quote, currency: "XYZ" }, 400);
      await write({ ...quote, discount: 10000 }, 400);
      await write(quote);
      assert.equal((await state()).quotes[0].total, 10620);
      const convert = { type: "convert", id: quote.id, due: "2001-01-01" };
      await call("billing", b, convert, 409);
      const { id } = await write(convert);
      await write(convert, 409);
      const bill = async () =>
        (await state()).invoices.find((v) => v.id === id);
      assert.equal((await bill()).currency, "INR");
      assert.equal((await bill()).remind, true);
      await write({ type: "review", invoice: id });
      assert.equal((await bill()).remind, false);
      const adjust = {
        type: "adjust",
        id: randomUUID(),
        invoice: id,
        kind: "Credit",
        amount: 1620,
        reason: "Partial cancellation",
      };
      await call("billing", b, adjust, 400);
      await write(adjust);
      await write(adjust);
      assert.equal((await bill()).balance, 9000);
      await action(
        { ...pay, invoice: id, id: randomUUID(), amount: 9001 },
        400,
      );
      await action({ ...pay, invoice: id, id: randomUUID(), amount: 9000 });
      const refund = {
        ...adjust,
        id: randomUUID(),
        amount: 1000,
        kind: "Refund",
      };
      await write(refund, 400);
      await write({ ...adjust, id: randomUUID(), amount: 9001 }, 400);
      await write({ ...adjust, id: randomUUID(), amount: 1000 });
      assert.equal((await bill()).refundable, 1000);
      await write({ ...refund, amount: 1001 }, 400);
      await write(refund);
      await write(refund);
      assert.equal((await bill()).refundable, 0);
      assert.equal((await bill()).balance, 0);
      await write({
        type: "brand",
        name: "Forma Studio",
        color: "#6848e0",
        footer: "Thank you",
      });
      for (const [kind, key] of [
        ["quote", quote.id],
        ["invoice", id],
        ["credit", adjust.id],
      ]) {
        const url = base + "documents/" + kind + "/" + key;
        assert.equal(
          (await fetch(url, { headers: { cookie: b } })).status,
          404,
        );
        const pdf = await fetch(url, { headers: { cookie: a } });
        assert.equal(pdf.status, 200);
        assert.equal(pdf.headers.get("content-type"), "application/pdf");
        assert.equal(
          Buffer.from(await pdf.arrayBuffer())
            .subarray(0, 5)
            .toString(),
          "%PDF-",
        );
      }
      const schedule = {
        type: "repeat",
        invoice: id,
        start: "2099-01-31",
        terms: 15,
      };
      const r = await write(schedule);
      await write(schedule, 409);
      await call("billing", b, { type: "stop", id: r.id }, 409);
      await write({ type: "stop", id: r.id });
      assert.equal((await state()).schedules.length, 0);
    },
  );
  await t.test(
    "private quote links, customer decisions and invoice eligibility",
    async () => {
      const write = (body, status) => call("billing", a, body, status);
      const review = (body, status) => call("quote-review", "", body, status);
      const quote = {
        type: "quote",
        id: randomUUID(),
        client,
        due: "2099-12-31",
        items: [{ description: "Retainer", qty: 2, rate: 2500 }],
        tax: 2000,
        discount: 1000,
        currency: "EUR",
      };
      const share = { type: "shareQuote", id: quote.id, review_id: null };
      const convert = { type: "convert", id: quote.id, due: "2099-12-31" };
      await write(quote);
      await call("billing", b, share, 409);
      const first = await write(share);
      await write(share, 409);
      const rotated = await write({ ...share, review_id: first.review_id });
      await review({ code: first.code }, 404);
      const revoke = {
        type: "revokeQuote",
        id: quote.id,
        review_id: rotated.review_id,
      };
      await call("billing", b, revoke, 409);
      await write({ ...revoke, review_id: first.review_id }, 409);
      await write(revoke);
      await review({ code: rotated.code }, 404);
      const { code, review_id } = await write(share);
      await write(convert, 409);
      const state = await call("workspace", a);
      assert.equal(JSON.stringify(state).includes(code), false);
      const view = await review({ code });
      assert.deepEqual(Object.keys(view).sort(), [
        "amounts",
        "business",
        "color",
        "currency",
        "customer",
        "decided_at",
        "decision",
        "discount",
        "due",
        "footer",
        "issued",
        "items",
        "number",
        "tax",
        "tax_label",
      ]);
      assert.deepEqual(view.amounts, {
        sub: 5000,
        discount: 500,
        tax: 900,
        total: 5400,
      });
      assert.equal(view.customer, "A");
      assert.equal(view.decision, null);
      const accept = { code, name: "Avery Park", decision: "Accepted" };
      await review({ ...accept, name: "   " }, 400);
      await review({ ...accept, id: quote.id }, 400);
      const [one, two] = await Promise.all([review(accept), review(accept)]);
      assert.equal(one.decision, "Accepted");
      assert.deepEqual(one, two);
      assert.deepEqual(await review({ code }), one);
      await review({ ...accept, decision: "Declined" }, 409);
      await write({ ...share, review_id }, 409);
      const answered = await call("workspace", a);
      const record = answered.quotes.find((v) => v.id === quote.id);
      assert.equal(record.respondent, accept.name);
      assert.equal(record.decided_at, one.decided_at);
      assert.equal(answered.invoices.length, state.invoices.length);
      assert.equal(
        answered.activity.filter(
          (v) => v.event === "Quote accepted" && v.subject === quote.id,
        ).length,
        1,
      );
      const invoice = await write(convert);
      assert.equal(
        (await call("workspace", a)).invoices.find((v) => v.id === invoice.id)
          .total,
        5400,
      );
      await write(convert, 409);
      await review({ code }, 404);
      const declined = await write({ ...quote, id: randomUUID() });
      const link = await write({ ...share, id: declined.id });
      await review({ ...accept, code: link.code, decision: "Declined" });
      await write({ ...revoke, id: declined.id, review_id: link.review_id });
      await review({ code: link.code }, 404);
      await write({ ...convert, id: declined.id }, 409);
      await write({ ...share, id: declined.id }, 409);
      const contested = await write({ ...quote, id: randomUUID() });
      const active = await write({ ...share, id: contested.id });
      const replies = await Promise.all(
        ["Accepted", "Declined"].map((decision) =>
          fetch(base + "quote-review", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ...accept, code: active.code, decision }),
          }),
        ),
      );
      assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409]);
      const acceptedReply = await replies.find((r) => r.ok).json();
      assert.equal(
        (await review({ code: active.code })).decision,
        acceptedReply.decision,
      );
    },
  );
  await t.test(
    "invoice links scope access to one live ledger, including the PDF",
    async () => {
      const invoice = await action({
        ...bill,
        deal: undefined,
        currency: "EUR",
        items: [{ description: "Design", qty: 2, rate: 2500 }],
        tax: 2000,
        discount: 1000,
      });
      const share = { type: "shareInvoice", id: invoice.id, link_id: null };
      const write = (body, status) => call("billing", a, body, status);
      const view = (code, status) => call("invoice-view", "", { code }, status);
      const pdf = (code) =>
        fetch(base + "invoice-view/pdf", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        });
      await call("billing", "", share, 401);
      await call("billing", b, share, 409);
      await view("bad", 404);
      const first = await write(share);
      await write(share, 409);
      assert.equal((await view(first.code)).balance, 5400);
      const attempts = await Promise.all(
        [1, 2].map(() =>
          fetch(base + "billing", {
            method: "POST",
            headers: { cookie: a, "content-type": "application/json" },
            body: JSON.stringify({ ...share, link_id: first.link_id }),
          }),
        ),
      );
      assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409]);
      const link = await attempts.find((r) => r.ok).json();
      const { code } = link;
      const revoke = {
        type: "revokeInvoice",
        id: invoice.id,
        link_id: link.link_id,
      };
      await write({ ...revoke, link_id: first.link_id }, 409);
      await call("billing", b, revoke, 409);
      await view(first.code, 404);
      assert.equal((await pdf(first.code)).status, 404);
      await call("invoice-view", "", { code, id: invoice.id }, 404);
      await call("quote-review", "", { code }, 404);
      await view(link.link_id, 404);
      const state = await call("workspace", a);
      assert.equal(JSON.stringify(state).includes(code), false);
      assert.ok(
        state.activity.some(
          (row) =>
            row.event === "Invoice link replaced" && row.subject === invoice.id,
        ),
      );
      assert.equal(
        state.invoices.find((v) => v.id === invoice.id).link_id,
        link.link_id,
      );
      const payment = {
        type: "payment",
        invoice: invoice.id,
        id: randomUUID(),
        amount: 4000,
      };
      await action(payment);
      await action(payment);
      const partial = await view(code);
      assert.equal(partial.number, invoice.number);
      assert.equal(partial.currency, "EUR");
      assert.equal(partial.balance, 1400);
      assert.equal(partial.history.length, 1);
      assert.equal(partial.history[0].kind, "Payment");
      assert.equal(partial.history[0].amount, 4000);
      const adjustment = {
        type: "adjust",
        kind: "Credit",
        id: randomUUID(),
        invoice: invoice.id,
        amount: 2000,
        reason: "Private reconciliation note",
      };
      const credit = await write(adjustment);
      const credited = await view(code);
      assert.deepEqual([credited.balance, credited.refundable], [0, 600]);
      assert.equal(
        credited.history.find((e) => e.kind === "Credit").number,
        credit.number,
      );
      await write({
        ...adjustment,
        kind: "Refund",
        amount: 600,
        id: randomUUID(),
      });
      const settled = await view(code);
      assert.deepEqual(
        [settled.balance, settled.refundable, settled.refunded],
        [0, 0, 600],
      );
      assert.equal(settled.history.length, 3);
      assert.equal(
        settled.history.find((e) => e.kind === "Refund").amount,
        600,
      );
      for (const secret of [
        code,
        link.link_id,
        invoice.id,
        client,
        payment.id,
        adjustment.reason,
        "sam@example.org",
        state.workspace.email,
      ]) {
        assert.equal(JSON.stringify(settled).includes(secret), false);
      }
      const document = await pdf(code);
      assert.equal(document.status, 200);
      assert.equal(document.headers.get("cache-control"), "no-store");
      assert.equal(
        document.headers.get("content-disposition"),
        'attachment; filename="INV-' + invoice.number + '.pdf"',
      );
      assert.equal(
        Buffer.from(await document.arrayBuffer())
          .subarray(0, 5)
          .toString(),
        "%PDF-",
      );
      await write(revoke);
      await view(code, 404);
      assert.equal((await pdf(code)).status, 404);
      assert.equal((await view((await write(share)).code)).refunded, 600);
    },
  );
  await call("logout", a, {});
  await call("workspace", a, undefined, 401);
});

test("upgrade preserves existing owners, sessions and quotes on repeated startup", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const { readFileSync } = require("node:fs");
  const db = new PGlite();
  try {
    await db.exec(readFileSync("api/schema.sql", "utf8"));
    await db.exec(`insert into workspace(name,email,password) values ('Legacy','old@example.org','original');
 insert into sessions select 'fixture',id,now()+interval '1 hour' from workspace;`);
    await db.exec(readFileSync("api/billing.sql", "utf8"));
    await db.exec(`insert into clients(tenant,name,contact,email) select id,'Legacy client','Pat','pat@example.org' from workspace;
      insert into quotes(tenant,client,items,currency,tax,tax_label,discount,total,due)
        select tenant,id,'[{"description":"Support","rate":500,"qty":1}]','USD',0,'Tax',0,500,'2099-12-31' from clients;`);
    const { migrate } = require("./dist/migrations");
    await migrate(db);
    const recorded = await db.query(
      "select * from forma_migrations order by version",
    );
    assert.deepEqual(
      recorded.rows.map((r) => r.version),
      ["001", "002", "003", "004", "005", "006"],
    );
    await migrate(db);
    assert.deepEqual(
      (await db.query("select * from forma_migrations order by version")).rows,
      recorded.rows,
    );
    const { rows } = await db.query(
      "select a.role,w.password from sessions s join accounts a on a.tenant=s.tenant and a.id=s.account_id join workspace w on w.id=a.tenant where digest='fixture'",
    );
    assert.deepEqual(rows, [{ role: "Owner", password: "original" }]);
    const { billing, reviewQuote } = require("./dist/billing");
    const run = async (sql, args) => (await db.query(sql, args)).rows;
    const [legacy] = await run(
      "select tenant,id,total,decision,review_id from quotes",
    );
    assert.deepEqual(
      [legacy.total, legacy.decision, legacy.review_id],
      [500, null, null],
    );
    const owner = {
      id: legacy.tenant,
      role: "Owner",
      actor: "old@example.org",
    };
    const { code } = await billing(run, owner, {
      type: "shareQuote",
      id: legacy.id,
      review_id: null,
    });
    await run("update quotes set due=(now() at time zone 'UTC')::date");
    assert.equal((await reviewQuote(run, { code })).amounts.total, 500);
    await run("update quotes set due=due-1");
    await assert.rejects(reviewQuote(run, { code }), /expired/);
    await assert.rejects(
      reviewQuote(run, { code, name: "Pat", decision: "Accepted" }),
      /expired/,
    );
    const { customerInvoice } = require("./dist/invoice-view");
    const [invoice] =
      await run(`insert into invoices(tenant,client,items,tax,total,due)
      select tenant,client,items,tax,total,due from quotes returning id`);
    const shared = await billing(run, owner, {
      type: "shareInvoice",
      id: invoice.id,
      link_id: null,
    });
    const read = () => customerInvoice(run, { code: shared.code });
    assert.equal((await read()).balance, 500);
    const [stored] = await run(
      "select digest,expires > now()+interval '719 hours' and expires <= now()+interval '720 hours' as valid from invoice_links",
    );
    assert.equal(stored.valid, true);
    assert.equal(stored.digest, require("./dist/team").hash(shared.code));
    await run("update invoice_links set expires=now()");
    await assert.rejects(read(), /expired/);
  } finally {
    await db.close();
  }
});

test("monthly worker catches up once and preserves the month-end anchor", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const { readFileSync } = require("node:fs");
  const { issueNext } = require("./dist/billing");
  const db = new PGlite();
  try {
    for (const file of ["schema", "team", "billing", "billing"])
      await db.exec(readFileSync("api/" + file + ".sql", "utf8"));
    await db.exec(`insert into workspace(name,email,password) values('Demo','test@example.org','fixture');
 insert into clients(tenant,name,contact,email) select id,'Customer','Pat','pat@example.org' from workspace;
 insert into invoices(tenant,client,items,tax,total,due,currency) select tenant,id,'[]',0,1200,'2028-01-01','EUR' from clients;
 insert into schedules(tenant,source,anchor,next_date,terms) select tenant,id,'2028-01-31','2028-01-31',14 from invoices;`);
    const tick = () =>
      db.transaction((tx) =>
        issueNext(async (s, a) => (await tx.query(s, a)).rows, "2028-03-31"),
      );
    assert.deepEqual(await Promise.all([tick(), tick(), tick(), tick()]), [
      true,
      true,
      true,
      false,
    ]);
    assert.equal(await tick(), false);
    const rows = (
      await db.query(
        "select issued::text,due::text,currency from invoices where schedule is not null order by issued",
      )
    ).rows;
    assert.deepEqual(
      rows.map((r) => r.issued),
      ["2028-01-31", "2028-02-29", "2028-03-31"],
    );
    assert.equal(rows[2].due, "2028-04-14");
    assert.equal(rows[2].currency, "EUR");
  } finally {
    await db.close();
  }
});

test(
  "PostgreSQL workers cannot both issue one scheduled period",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    const { issueNext } = require("./dist/billing");
    const tenant = randomUUID();
    const connections = await Promise.all([pool.connect(), pool.connect()]);
    try {
      await pool.query(
        "insert into workspace(id,name,email,password) values($1,'Scheduler test',$2,'fixture')",
        [tenant, tenant + "@example.com"],
      );
      const {
        rows: [customer],
      } = await pool.query(
        "insert into clients(tenant,name,email,contact) values($1,'Test','test@example.com','Test') returning id",
        [tenant],
      );
      const {
        rows: [bill],
      } = await pool.query(
        "insert into invoices(tenant,client,items,tax,total,due) values($1,$2,'[]',0,100,'2000-01-01') returning id",
        [tenant, customer.id],
      );
      await pool.query(
        "insert into schedules(tenant,source,anchor,next_date,terms) values($1,$2,'2000-01-31','2000-01-31',7)",
        [tenant, bill.id],
      );
      await Promise.all(connections.map((c) => c.query("begin")));
      const next = (c) =>
        issueNext(async (s, a) => (await c.query(s, a)).rows, "2000-01-31");
      assert.equal(await next(connections[0]), true);
      assert.equal(await next(connections[1]), false);
      await Promise.all(connections.map((c) => c.query("commit")));
      assert.equal(
        (
          await pool.query(
            "select count(*)::int as n from invoices where tenant=$1 and schedule is not null",
            [tenant],
          )
        ).rows[0].n,
        1,
      );
    } finally {
      for (const c of connections) {
        await c.query("rollback");
        c.release();
      }
      await pool.query("delete from schedules where tenant=$1", [tenant]);
      await pool.end();
    }
  },
);

test("staging database configuration verifies TLS and rejects conflicting URL options", () => {
  const { databaseConfig } = require("./dist/database-config");
  const url = "postgres://example.invalid/app";
  assert.deepEqual(databaseConfig(url), { connectionString: url });
  assert.deepEqual(databaseConfig(url, "test CA", true).ssl, {
    ca: "test CA",
    rejectUnauthorized: true,
  });
  assert.throws(() => databaseConfig(url, "", true), /DATABASE_CA_PEM/);
  assert.throws(
    () => databaseConfig(url + "?sslmode=no-verify", "test CA", true),
    /URL hostname/,
  );
});

test(
  "two PostgreSQL processes can initialize a fresh schema concurrently",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const { Pool } = require("pg");
    const { migrate } = require("./dist/migrations");
    const schema = "forma_ci_" + randomUUID().replaceAll("-", "");
    const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    const replicas = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      options: "-c search_path=" + schema,
      max: 2,
    });
    try {
      await admin.query("create schema " + schema);
      await Promise.all([migrate(replicas), migrate(replicas)]);
      assert.equal(
        (
          await replicas.query(
            "select count(*)::int as n from forma_migrations",
          )
        ).rows[0].n,
        6,
      );
      await replicas.query(
        "update forma_migrations set checksum='changed' where version='002'",
      );
      await assert.rejects(migrate(replicas), /002.*differs/);
    } finally {
      await replicas.end();
      try {
        await admin.query("drop schema if exists " + schema + " cascade");
      } finally {
        await admin.end();
      }
    }
  },
);
