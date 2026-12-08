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
      await call("crm", member, note);
      await call("action", member, sale);
      await call("action", member, bill, 403);
      await call("action", member, pay, 403);
      await team({ type: "role", id, role: "Viewer" });
      await call("crm", member, note, 403);
      await call("action", member, sale, 403);
      await call("action", member, bill, 403);
      await team({ type: "role", id, role: "Finance" });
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
  await call("logout", a, {});
  await call("workspace", a, undefined, 401);
});

test("upgrade preserves existing owners and sessions on repeated startup", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const { readFileSync } = require("node:fs");
  const db = new PGlite();
  try {
    await db.exec(readFileSync("api/schema.sql", "utf8"));
    await db.exec(`insert into workspace(name,email,password) values ('Legacy','old@example.org','original');
 insert into sessions select 'fixture',id,now()+interval '1 hour' from workspace;`);
    const migration = readFileSync("api/team.sql", "utf8");
    await db.exec(migration);
    await db.exec(readFileSync("api/crm.sql", "utf8"));
    await db.exec(migration);
    await db.exec(readFileSync("api/crm.sql", "utf8"));
    const { rows } = await db.query(
      "select a.role,w.password from sessions s join accounts a on a.tenant=s.tenant and a.id=s.account_id join workspace w on w.id=a.tenant where digest='fixture'",
    );
    assert.deepEqual(rows, [{ role: "Owner", password: "original" }]);
  } finally {
    await db.close();
  }
});
