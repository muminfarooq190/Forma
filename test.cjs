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
    return path === "session"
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
  await call("logout", a, {});
  await call("workspace", a, undefined, 401);
});
