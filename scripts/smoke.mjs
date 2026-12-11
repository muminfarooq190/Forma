// Read-only probes can target staging. The billing exercise uses the disposable local database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
const exercise = process.argv.includes("--exercise");
assert(
  ["http:", "https:"].includes(base.protocol) &&
    !base.username &&
    !base.password,
);
if (exercise)
  assert(
    ["127.0.0.1", "localhost"].includes(base.hostname),
    "The billing exercise requires a local stack",
  );

async function request(path, status, { cookie, body } = {}) {
  const response = await fetch(new URL(path, base), {
    method: body ? "POST" : "GET",
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  assert.equal(response.status, status, `${path} returned ${response.status}`);
  return response;
}

async function probe() {
  assert.match(await (await request("/", 200)).text(), /<title>Forma/);
  const health = await (await request("/api/health", 200)).json();
  assert.equal(health.ok, true);
  if (process.env.EXPECTED_RELEASE_DIGEST)
    assert.equal(
      health.release,
      process.env.EXPECTED_RELEASE_DIGEST,
      "The staging URL is serving another release",
    );
  await request("/api/workspace", 401);
}

for (let attempt = 1; ; attempt++) {
  try {
    await probe();
    break;
  } catch (error) {
    if (attempt === 10) throw error;
    await delay(1500);
  }
}
console.log("Web page, proxied database health and signed-out access passed.");
if (exercise) {
  const session = await request("/api/session", 201, {
    body: {
      name: "Smoke test",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  const sessionCookie = session.headers
    .getSetCookie()
    .find((c) => c.startsWith("forma="));
  assert.ok(sessionCookie && /httponly/i.test(sessionCookie));
  const cookie = sessionCookie.split(";")[0];
  const create = async (body) =>
    (await request("/api/action", 201, { cookie, body })).json();
  const customer = await create({
    type: "client",
    name: "Example Co",
    contact: "Test",
    email: "customer@example.test",
  });
  const billing = async (body) =>
    (await request("/api/billing", 201, { cookie, body })).json();
  const due = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const quote = await billing({
    type: "quote",
    id: randomUUID(),
    client: customer.id,
    currency: "EUR",
    discount: 1000,
    tax: 2000,
    due,
    items: [{ description: "Consulting", qty: 2, rate: 2500 }],
  });
  const { code } = await billing({
    type: "shareQuote",
    id: quote.id,
    review_id: null,
  });
  await request("/quote", 200);
  const review = await request("/api/quote-review", 201, { body: { code } });
  assert.equal((await review.json()).amounts.total, 5400);
  await request("/api/quote-review", 201, {
    body: { code, name: "Test recipient", decision: "Accepted" },
  });
  const invoice = await billing({ type: "convert", id: quote.id, due });
  await request("/api/quote-review", 404, { body: { code } });
  const link = await billing({
    type: "shareInvoice",
    id: invoice.id,
    link_id: null,
  });
  const access = { body: { code: link.code } };
  await request("/invoice", 200);
  const shared = async () =>
    (await request("/api/invoice-view", 201, access)).json();
  assert.equal((await shared()).balance, 5400);
  const pdf = await request("/api/documents/invoice/" + invoice.id, 200, {
    cookie,
  });
  assert.match(pdf.headers.get("content-type"), /^application\/pdf/);
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  const payment = {
    type: "payment",
    id: randomUUID(),
    invoice: invoice.id,
    amount: 1400,
  };
  await create(payment);
  await create(payment);
  const state = await (await request("/api/workspace", 200, { cookie })).json();
  const entry = state.invoices.find((v) => v.id === invoice.id);
  assert.deepEqual(
    [entry.currency, entry.total, entry.balance],
    ["EUR", 5400, 4000],
  );
  assert.equal(state.payments.length, 1);
  const current = await shared();
  assert.equal(current.balance, 4000);
  assert.equal(current.history.length, 1);
  const customerPdf = await request("/api/invoice-view/pdf", 200, access);
  assert.match(customerPdf.headers.get("content-type"), /^application\/pdf/);
  assert.equal(
    Buffer.from(await customerPdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  await billing({
    type: "revokeInvoice",
    id: invoice.id,
    link_id: link.link_id,
  });
  await request("/api/invoice-view", 404, access);
  await request("/api/invoice-view/pdf", 404, access);
  await request("/api/logout", 201, { cookie, body: {} });
  await request("/api/workspace", 401, { cookie });
  console.log(
    "Sign-up, quote approval, invoice conversion, customer balance, PDF downloads, payment replay, link revocation and sign-out passed.",
  );
}
