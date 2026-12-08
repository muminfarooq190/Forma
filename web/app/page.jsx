"use client";
import { Team, Activity } from "./team";
import { useState, useEffect, useRef } from "react";
import {
  UsersRound,
  History,
  LayoutGrid,
  Users,
  Columns3,
  ReceiptText,
  Wallet,
  Search,
  Plus,
  ArrowRight,
  ChevronRight,
  LogOut,
  X,
  Printer,
  Building2,
  Banknote,
  Clock3,
  CircleAlert,
  Menu,
  Layers,
  Download,
} from "lucide-react";
const nav = {
  Overview: LayoutGrid,
  Customers: Users,
  Pipeline: Columns3,
  Invoices: ReceiptText,
  Payments: Wallet,
  Team: UsersRound,
  Activity: History,
};
const stages = ["Lead", "Qualified", "Proposal", "Won", "Lost"];
const colors = ["#7155ed", "#ae9bff", "#46b7bd", "#18a67a", "#e05764"];
const money = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: n % 100 ? 2 : 0,
  }).format(n / 100);
const date = (s) =>
  new Date(s).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const day = (n = 0) =>
  new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const cents = (n) => Math.round(Number(n) * 100);
const sum = (a, k) => a.reduce((s, i) => s + i[k], 0);
async function api(path, data) {
  const r = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  if (r.status === 401 && path !== "session") {
    if (path !== "workspace") location.reload();
    return null;
  }
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).message || "Service unavailable",
    );
  return r.json();
}
function Brand() {
  return (
    <strong className="brand">
      <Layers size={29} strokeWidth={2.6} />
      forma
    </strong>
  );
}
function Field({ label, ...props }) {
  return (
    <label>
      {label}
      <input required {...props} />
    </label>
  );
}
function Badge({ s }) {
  return <span className={"badge " + s}>{s}</span>;
}
function Customer({ c }) {
  return (
    <span className="customer">
      <b
        style={{
          background: ["#292638", "#6355e9", "#197969", "#3853a0", "#ba5f34"][
            c.name.charCodeAt(0) % 5
          ],
        }}
      >
        {c.name[0]}
      </b>
      {c.name}
    </span>
  );
}
function Chart({ invoices }) {
  const [period, set] = useState(6);
  const now = new Date();
  const bars = Array.from({ length: period }, (_, i) => {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - period + i + 1, 1),
    );
    const list = invoices.filter((v) =>
      v.issued.startsWith(d.toISOString().slice(0, 7)),
    );
    return {
      month: d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
      paid: sum(list, "paid"),
      balance: sum(list, "balance"),
      total: sum(list, "total"),
    };
  });
  const max = Math.max(100, ...bars.map((b) => b.total)),
    unit = 10 ** Math.floor(Math.log10(max / 4)),
    ceil = Math.ceil(max / 4 / unit) * unit * 4;
  return (
    <section className="chart">
      <header>
        <h2>Invoice volume</h2>
        <select
          aria-label="Chart period"
          value={period}
          onChange={(e) => set(+e.target.value)}
        >
          {[3, 6, 12].map((n) => (
            <option value={n} key={n}>
              Last {n} months
            </option>
          ))}
        </select>
      </header>
      <div className="legend">
        <span>
          <i />
          Collected
        </span>
        <span>
          <i />
          Outstanding
        </span>
      </div>
      <div className="plot">
        {[4, 3, 2, 1, 0].map((n) => (
          <div className="tick" key={n} style={{ top: (4 - n) * 25 + "%" }}>
            <small>
              {Intl.NumberFormat("en-US", {
                notation: "compact",
                style: "currency",
                currency: "USD",
                maximumFractionDigits: 1,
              }).format((ceil * n) / 400)}
            </small>
          </div>
        ))}
        {bars.map((b) => (
          <div
            className="bar"
            key={b.month}
            tabIndex={0}
            aria-label={b.month + " " + money(b.total)}
          >
            <div style={{ height: (b.total / ceil) * 100 + "%" }}>
              <div style={{ height: (b.paid / (b.total || 1)) * 100 + "%" }} />
            </div>
            <small>{b.month}</small>
            <aside>
              {b.month} · {money(b.total)}
              <br />
              Collected {money(b.paid)}
              <br />
              Open {money(b.balance)}
            </aside>
          </div>
        ))}
      </div>
    </section>
  );
}
function Pipeline({ deals, go }) {
  const groups = stages
      .slice(0, 3)
      .map((s) => deals.filter((d) => d.stage === s)),
    values = groups.map((g) => sum(g, "amount")),
    total = values.reduce((a, b) => a + b, 0);
  let offset = 0;
  return (
    <section className="pipe">
      <header>
        <h2>Open pipeline</h2>
        <button aria-label="Open pipeline" onClick={go}>
          <ArrowRight size={17} />
        </button>
      </header>
      <div className="ring">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="52" stroke="#efedf6" />
          {values.map((v, i) => {
            let len = (v / (total || 1)) * 100;
            offset += len;
            return (
              <circle
                key={i}
                cx="60"
                cy="60"
                r="52"
                pathLength="100"
                stroke={colors[i]}
                strokeDasharray={Math.max(0, len - 0.8) + " 100"}
                strokeDashoffset={len - offset}
              />
            );
          })}
        </svg>
        <strong>{money(total)}</strong>
        <small>{groups.flat().length} open deals</small>
      </div>
      {values.map((v, i) => (
        <div className="row" key={i}>
          <i style={{ background: colors[i] }} />
          {stages[i]}
          <b>{money(v)}</b>
        </div>
      ))}
    </section>
  );
}
function Lines({ items, set }) {
  return (
    <>
      {items.map((item, i) => (
        <div className="line" key={i}>
          {["description", "qty", "rate"].map((k, j) => (
            <Field
              key={k}
              label={["Description", "Qty", "Rate ($)"][j]}
              type={j ? "number" : "text"}
              min={j === 1 ? 1 : 0.01}
              step={j === 1 ? 1 : 0.01}
              value={item[k]}
              onChange={(e) =>
                set(
                  items.map((o, n) =>
                    i === n ? { ...o, [k]: e.target.value } : o,
                  ),
                )
              }
            />
          ))}
          <button
            type="button"
            disabled={items.length === 1}
            aria-label="Remove line"
            onClick={() => set(items.filter((_, n) => i !== n))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => set([...items, { description: "", qty: 1, rate: "" }])}
      >
        + Add line item
      </button>
    </>
  );
}
export default function Home() {
  const [code, join] = useState("");
  const [data, set] = useState(),
    [page, change] = useState("Overview"),
    [modal, show] = useState(""),
    [err, error] = useState(""),
    [busy, lock] = useState(false),
    [signup, register] = useState(false),
    [search, find] = useState(""),
    [filter, select] = useState("All"),
    [record, choose] = useState(null),
    [items, lines] = useState([]),
    [tax, rate] = useState(0),
    [menu, toggle] = useState(false);
  const paymentKey = useRef();
  const refresh = async () => set(await api("workspace"));
  useEffect(() => {
    const invite = location.hash.match(/^#join=([a-f0-9]{64})$/);
    if (invite) {
      join(invite[1]);
      set(null);
      return;
    }
    refresh().catch((e) => {
      error(e.message);
      set(null);
    });
  }, []);
  function go(p) {
    change(p);
    find("");
    select("All");
    toggle(false);
    show("");
    error("");
  }
  function open(m, r = null) {
    error("");
    choose(r);
    show(m);
    rate(0);
    paymentKey.current = crypto.randomUUID();
    lines([
      {
        description: r?.title || "",
        qty: 1,
        rate: r?.amount ? r.amount / 100 : "",
      },
    ]);
  }
  async function run(fn) {
    if (busy) return;
    lock(true);
    error("");
    try {
      await fn();
    } catch (e) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  const mutate = (b) =>
    run(async () => {
      const result = await api("action", b);
      await refresh();
      show("");
      if (b.type === "invoice") {
        go("Invoices");
        choose(result);
        show("Invoice");
      }
    });
  const form = (fn) => (e) => {
    e.preventDefault();
    fn(Object.fromEntries(new FormData(e.currentTarget)));
  };
  const alert = err && <p role="alert">{err}</p>;
  if (data === undefined)
    return (
      <div className="login">
        <Brand />
      </div>
    );
  if (!data)
    return (
      <div className="login">
        <section>
          <Brand />
          <h1>
            {code
              ? "Join workspace"
              : signup
                ? "Create workspace"
                : "Welcome back"}
          </h1>
          <form
            onSubmit={form((b) =>
              run(async () => {
                await api("session", code ? { ...b, code } : b);
                if (code) {
                  history.replaceState(null, "", location.pathname);
                  join("");
                }
                register(false);
                go("Overview");
                await refresh();
              }),
            )}
          >
            {code && (
              <p>
                Enter the invited email address and choose a new password for
                your account.
              </p>
            )}
            {signup && <Field name="name" label="Company name" />}
            <Field name="email" label="Work email" type="email" />
            <Field
              name="password"
              label="Password · 12 characters minimum"
              minLength={12}
              type="password"
            />
            {alert}
            <button className="primary" disabled={busy}>
              {code
                ? "Accept invitation"
                : signup
                  ? "Create workspace"
                  : "Sign in"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (code) {
                  history.replaceState(null, "", location.pathname);
                  join("");
                  location.reload();
                  return;
                }
                register(!signup);
                error("");
              }}
            >
              {code
                ? "Cancel invitation"
                : signup
                  ? "Sign in instead"
                  : "Create a workspace"}
            </button>
          </form>
        </section>
      </div>
    );
  const { workspace: w, clients, deals, payments } = data;
  const owner = w.role === "Owner",
    sales = owner || w.role === "Sales",
    finance = owner || w.role === "Finance";
  const canCreate =
    page === "Customers" || page === "Pipeline"
      ? sales
      : (finance && clients.length > 0) || owner;
  const send = (body, done) =>
    run(async () => {
      const r = await api("team", body);
      await refresh();
      done?.(r);
    });
  const client = (id) => clients.find((c) => c.id === id);
  const invoices = data.invoices.map((v) => {
    const paid = sum(
        payments.filter((p) => p.invoice === v.id),
        "amount",
      ),
      balance = v.total - paid;
    return {
      ...v,
      paid,
      balance,
      status: !balance
        ? "Paid"
        : v.due < day()
          ? "Overdue"
          : paid
            ? "Partial"
            : "Open",
    };
  });
  const invoice = (id) => invoices.find((v) => v.id === id),
    v = invoice(record?.id);
  const matches = (...a) =>
    a.join(" ").toLowerCase().includes(search.toLowerCase());
  const overview = page === "Overview";
  const list = invoices
    .filter(
      (i) =>
        (filter === "All" || i.status === filter) &&
        matches(i.number, "INV-" + i.number, client(i.client).name, i.status),
    )
    .slice(0, overview && !search ? 5 : undefined);
  const action =
    page === "Customers"
      ? "customer"
      : page === "Pipeline"
        ? "deal"
        : "invoice";
  const sub = items.reduce((s, i) => s + cents(i.rate) * Number(i.qty), 0);
  const submit = (b) => {
    if (modal === "customer") mutate({ ...b, type: "client" });
    if (modal === "deal")
      mutate({
        ...b,
        client: record?.client || b.client,
        type: "deal",
        amount: cents(b.amount),
      });
    if (modal === "invoice")
      mutate({
        type: "invoice",
        deal: record?.title ? record.id : undefined,
        client: record?.client || b.client,
        due: b.due,
        tax: cents(tax),
        items: items.map((i) => ({
          ...i,
          qty: Number(i.qty),
          rate: cents(i.rate),
        })),
      });
    if (modal === "Payment")
      mutate({
        type: "payment",
        id: paymentKey.current,
        invoice: v.id,
        amount: cents(b.amount),
      });
  };
  function exportCSV() {
    const csv = [
      "Invoice,Customer,Issued,Due,Total USD,Balance USD,Status",
      ...list.map((i) =>
        [
          "INV-" + i.number,
          '"' +
            client(i.client)
              .name.replace(/^[=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
          i.issued,
          i.due,
          (i.total / 100).toFixed(2),
          (i.balance / 100).toFixed(2),
          i.status,
        ].join(","),
      ),
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "invoices.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }
  return (
    <>
      <nav className={menu ? "visible" : ""}>
        <Brand />
        <div className="org">
          <Building2 size={18} />
          {w.name}
        </div>
        <small>WORKSPACE</small>
        {Object.entries(nav)
          .filter(([p]) => owner || !["Team", "Activity"].includes(p))
          .map(([p, Icon]) => (
            <button
              key={p}
              className={page === p ? "active" : ""}
              onClick={() => go(p)}
            >
              <Icon size={18} />
              {p}
            </button>
          ))}
        <button
          className="logout"
          onClick={() =>
            run(async () => {
              await api("logout", {});
              set(null);
              go("Overview");
            })
          }
        >
          <LogOut size={17} />
          Sign out
        </button>
      </nav>
      <main>
        <div className="top">
          <button
            className="mobile"
            aria-label="Toggle menu"
            onClick={() => toggle(!menu)}
          >
            <Menu />
          </button>
          <span>Workspace</span>
          <ChevronRight size={14} />
          {page}
          <span className="role">{w.role}</span>
          <div className="search">
            <Search size={16} />
            <input
              placeholder={
                "Search " + (overview ? "invoices" : page.toLowerCase()) + "…"
              }
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </div>
          <b className="avatar" title={w.actor + " · " + w.role}>
            {w.actor.slice(0, 2).toUpperCase()}
          </b>
        </div>
        <article>
          <header className="heading">
            <h1>{page}</h1>
            {canCreate && !["Team", "Activity"].includes(page) && (
              <button className="primary" onClick={() => open(action)}>
                <Plus size={17} />
                New {action}
              </button>
            )}
          </header>
          {!modal && alert}
          {owner && page === "Team" && (
            <Team data={data} send={send} busy={busy} matches={matches} />
          )}
          {owner && page === "Activity" && (
            <Activity data={data} matches={matches} />
          )}
          {overview && (
            <>
              <div className="metrics">
                {[
                  ["Total invoiced", sum(invoices, "total"), ReceiptText],
                  ["Collected", sum(invoices, "paid"), Banknote],
                  ["Outstanding", sum(invoices, "balance"), Clock3],
                  [
                    "Overdue",
                    sum(
                      invoices.filter((i) => i.status === "Overdue"),
                      "balance",
                    ),
                    CircleAlert,
                  ],
                ].map(([label, value, Icon]) => (
                  <section key={label}>
                    <header>
                      {label}
                      <Icon size={18} />
                    </header>
                    <strong>{money(value)}</strong>
                  </section>
                ))}
              </div>
              <div className="charts">
                <Chart invoices={invoices} />
                <Pipeline deals={deals} go={() => go("Pipeline")} />
              </div>
            </>
          )}
          {(overview || page === "Invoices") && (
            <section className="table">
              <header>
                <h2>{overview ? "Recent invoices" : "All invoices"}</h2>
                {overview ? (
                  <button onClick={() => go("Invoices")}>
                    View all <ArrowRight size={15} />
                  </button>
                ) : (
                  <div className="actions">
                    <select
                      aria-label="Status"
                      value={filter}
                      onChange={(e) => select(e.target.value)}
                    >
                      {["All", "Paid", "Partial", "Open", "Overdue"].map(
                        (s) => (
                          <option key={s}>{s}</option>
                        ),
                      )}
                    </select>
                    <button onClick={exportCSV}>
                      <Download size={16} />
                      CSV
                    </button>
                  </div>
                )}
              </header>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Invoice",
                        "Customer",
                        "Due date",
                        "Status",
                        "Amount",
                        "Balance",
                        "",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((i) => (
                      <tr key={i.id} onClick={() => open("Invoice", i)}>
                        <td>
                          <button>INV-{i.number}</button>
                        </td>
                        <td>
                          <Customer c={client(i.client)} />
                        </td>
                        <td>{date(i.due)}</td>
                        <td>
                          <Badge s={i.status} />
                        </td>
                        <td>{money(i.total)}</td>
                        <td>{money(i.balance)}</td>
                        <td>
                          <ChevronRight size={15} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!list.length && <p>No matching invoices.</p>}
            </section>
          )}
          {page === "Customers" && (
            <section>
              {clients
                .filter((c) => matches(c.name, c.email, c.contact))
                .map((c) => (
                  <div className="entry" key={c.id}>
                    <Customer c={c} />
                    <span>
                      {c.contact}
                      <small>{c.email}</small>
                    </span>
                    <span>
                      {money(
                        sum(
                          invoices.filter((i) => i.client === c.id),
                          "balance",
                        ),
                      )}{" "}
                      due
                    </span>
                    {sales && (
                      <button onClick={() => open("deal", { client: c.id })}>
                        New deal
                      </button>
                    )}
                    {finance && (
                      <button onClick={() => open("invoice", { client: c.id })}>
                        Invoice
                      </button>
                    )}
                  </div>
                ))}
              {!clients.length && <p>No customers yet.</p>}
            </section>
          )}
          {page === "Pipeline" && (
            <div className="board">
              {stages.map((s, i) => {
                const group = deals.filter(
                  (d) =>
                    d.stage === s && matches(d.title, client(d.client).name),
                );
                return (
                  <div key={s}>
                    <h2>
                      <i style={{ background: colors[i] }} />
                      {s} · {group.length}
                    </h2>
                    <p>{money(sum(group, "amount"))}</p>
                    {group.map((d) => (
                      <section key={d.id}>
                        <Customer c={client(d.client)} />
                        <p>{d.title}</p>
                        <strong>{money(d.amount)}</strong>
                        <select
                          aria-label={"Stage for " + d.title}
                          disabled={
                            !sales ||
                            busy ||
                            invoices.some((x) => x.deal === d.id)
                          }
                          value={s}
                          onChange={(e) =>
                            mutate({
                              type: "stage",
                              id: d.id,
                              stage: e.target.value,
                            })
                          }
                        >
                          {stages.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                        {s === "Won" &&
                          (finance || invoices.some((x) => x.deal === d.id)) &&
                          (invoices.some((x) => x.deal === d.id) ? (
                            <button
                              onClick={() =>
                                open(
                                  "Invoice",
                                  invoices.find((x) => x.deal === d.id),
                                )
                              }
                            >
                              View invoice
                            </button>
                          ) : (
                            <button onClick={() => open("invoice", d)}>
                              Create invoice
                            </button>
                          ))}
                      </section>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
          {page === "Payments" && (
            <section>
              {payments.map((p) => {
                const a = invoice(p.invoice),
                  c = client(a.client);
                return (
                  matches(c.name, "INV-" + a.number) && (
                    <div className="entry" key={p.id}>
                      <Customer c={c} />
                      <button onClick={() => open("Invoice", a)}>
                        INV-{a.number}
                      </button>
                      {date(p.created)}
                      <strong>{money(p.amount)}</strong>
                    </div>
                  )
                );
              })}
              {!payments.length && (
                <p>Open an invoice to record your first payment.</p>
              )}
            </section>
          )}
        </article>
      </main>
      {modal && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) show("");
          }}
        >
          <section role="dialog" aria-modal="true">
            <header>
              <h2>
                {modal === "Invoice"
                  ? "INV-" + v.number
                  : modal === "Payment"
                    ? "Record payment"
                    : "New " + modal}
              </h2>
              <button aria-label="Close" onClick={() => show("")}>
                <X size={19} />
              </button>
            </header>
            {alert}
            {modal === "Invoice" ? (
              <div className="detail">
                <header>
                  <strong>{w.name}</strong>
                  <Badge s={v.status} />
                </header>
                {w.email}
                <p>
                  Bill to <b>{client(v.client).name}</b>
                  <br />
                  {client(v.client).email}
                </p>
                <p>
                  Issued {date(v.issued)} · Due {date(v.due)}
                </p>
                {v.items.map((l, i) => (
                  <div className="entry" key={i}>
                    {l.description} · {l.qty} × {money(l.rate)}
                    <b>{money(l.qty * l.rate)}</b>
                  </div>
                ))}
                <p>
                  Tax {v.tax / 100}% ·{" "}
                  {money(
                    v.total - v.items.reduce((s, l) => s + l.qty * l.rate, 0),
                  )}
                </p>
                <header>
                  Total (USD)<b>{money(v.total)}</b>
                </header>
                <header>
                  Collected<b>{money(v.paid)}</b>
                </header>
                <header>
                  Balance due<strong>{money(v.balance)}</strong>
                </header>
                <div className="actions">
                  <button onClick={() => window.print()}>
                    <Printer size={16} />
                    Print / PDF
                  </button>
                  {finance && !!v.balance && (
                    <button
                      className="primary"
                      onClick={() => open("Payment", v)}
                    >
                      Record payment
                    </button>
                  )}
                </div>
              </div>
            ) : !clients.length && modal !== "customer" ? (
              <button className="primary" onClick={() => open("customer")}>
                Add a customer first
              </button>
            ) : (
              <form onSubmit={form(submit)}>
                {modal === "customer" ? (
                  <>
                    <Field label="Company" name="name" />
                    <Field label="Contact" name="contact" />
                    <Field label="Billing email" name="email" type="email" />
                  </>
                ) : modal === "Payment" ? (
                  <Field
                    label={"Amount ($) · " + money(v.balance) + " remaining"}
                    name="amount"
                    type="number"
                    min=".01"
                    max={v.balance / 100}
                    step=".01"
                    defaultValue={v.balance / 100}
                  />
                ) : (
                  <>
                    <label>
                      Customer
                      <select
                        name="client"
                        disabled={!!record?.client}
                        defaultValue={record?.client}
                      >
                        {clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {modal === "deal" ? (
                      <>
                        <Field label="Deal name" name="title" />
                        <Field
                          label="Value ($)"
                          name="amount"
                          type="number"
                          min=".01"
                          step=".01"
                        />
                      </>
                    ) : (
                      <>
                        <Field
                          label="Due date"
                          name="due"
                          type="date"
                          defaultValue={day(14)}
                        />
                        <Lines items={items} set={lines} />
                        <Field
                          label="Tax (%)"
                          type="number"
                          step=".01"
                          min="0"
                          max="100"
                          value={tax}
                          onChange={(e) => rate(e.target.value)}
                        />
                        <header>
                          Total (USD)
                          <strong>
                            {money(
                              sub + Math.round((sub * cents(tax)) / 10000),
                            )}
                          </strong>
                        </header>
                      </>
                    )}
                  </>
                )}
                <button disabled={busy} className="primary">
                  {modal === "Payment"
                    ? "Save payment"
                    : modal === "invoice"
                      ? "Issue invoice"
                      : "Save " + modal}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
