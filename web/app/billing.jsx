import { useState } from "react";
import { PrivateLink } from "./private-link";
import { Download, ArrowRight, Link2, RefreshCw } from "lucide-react";
export const currencies = ["USD", "EUR", "GBP", "INR", "AED", "CAD", "AUD"];
export function Currency({
  value,
  set,
  label = "Reporting currency",
  disabled = false,
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => set(e.target.value)}
    >
      {currencies.map((c) => (
        <option key={c}>{c}</option>
      ))}
    </select>
  );
}
function pdf(kind, id, label = "Download PDF") {
  return (
    <a className="pdf" href={"/api/documents/" + kind + "/" + id} download>
      <Download size={15} />
      {label}
    </a>
  );
}
const fields = (e) => Object.fromEntries(new FormData(e.currentTarget));

function InvoiceAccess({ invoice, billing, busy, refresh }) {
  const [link, setLink] = useState(null);
  const expires = invoice.link_expires && new Date(invoice.link_expires);
  const active = expires && expires.getTime() > Date.now();
  const current = active && link?.id === invoice.link_id;
  const target = { id: invoice.id, link_id: invoice.link_id };
  function share() {
    if (
      active &&
      !window.confirm(
        "Replace this invoice link? Anyone using the previous link will lose access.",
      )
    )
      return;
    billing({ type: "shareInvoice", ...target }, (result) => {
      setLink({
        id: result.link_id,
        url: location.origin + "/invoice#" + result.code,
      });
    });
  }
  function revoke() {
    if (
      window.confirm(
        "Revoke the customer link to INV-" + invoice.number + " and its PDF?",
      )
    )
      billing({ type: "revokeInvoice", ...target }, () => setLink(null));
  }
  return (
    <div className="invoiceAccess">
      <header>
        <strong>Customer access</strong>
        <button disabled={busy} onClick={refresh} aria-label="Refresh invoice">
          <RefreshCw size={15} />
        </button>
      </header>
      <p>
        {active
          ? "Link expires " + expires.toLocaleString()
          : expires
            ? "Link expired " + expires.toLocaleString()
            : "A private link gives read-only access to this invoice, its payment history and PDF for 30 days."}
      </p>
      <div className="actions">
        <button disabled={busy} onClick={share}>
          <Link2 size={16} />
          {active ? "Replace link" : "Share invoice"}
        </button>
        {active && (
          <button className="revoke" disabled={busy} onClick={revoke}>
            Revoke link
          </button>
        )}
      </div>
      {current && (
        <PrivateLink
          key={link.id}
          label="Copy this link now. Anyone with it can open this invoice."
          link={link.url}
        />
      )}
    </div>
  );
}

export function InvoiceDetail({ v, ctx }) {
  const { data, client, money, date, day, finance, busy, open, billing } = ctx;
  const [mode, select] = useState("");
  const [key, save] = useState("");
  const c = client(v.client),
    fmt = (n) => money(n, v.currency);
  const sub = v.items.reduce((s, l) => s + l.qty * l.rate, 0),
    discount = Math.round((sub * v.discount) / 10000);
  const limit = mode === "Credit" ? v.total - v.credits : v.refundable;
  const schedule = data.schedules.find((s) => s.source === v.id);
  function switchTo(m) {
    save(crypto.randomUUID());
    select(mode === m ? "" : m);
  }
  function submit(e) {
    e.preventDefault();
    const b = fields(e);
    if (mode === "Repeat")
      billing(
        {
          type: "repeat",
          invoice: v.id,
          start: b.start,
          terms: Number(b.terms),
        },
        () => select(""),
      );
    else
      billing(
        {
          type: "adjust",
          invoice: v.id,
          id: key,
          kind: mode,
          amount: Math.round(Number(b.amount) * 100),
          reason: b.reason,
        },
        () => select(""),
      );
  }
  return (
    <div className="detail">
      <header>
        <strong>{data.brand.name || data.workspace.name}</strong>
        <span className={"badge " + v.status}>{v.status}</span>
      </header>
      {data.workspace.email}
      <p>
        Bill to <b>{c.name}</b>
        <br />
        {c.email}
      </p>
      <p>
        Issued {date(v.issued)} · Due {date(v.due)}
      </p>
      {v.items.map((l, i) => (
        <div key={i} className="entry">
          {l.description} · {l.qty} × {fmt(l.rate)}
          <b>{fmt(l.qty * l.rate)}</b>
        </div>
      ))}
      {!!discount && (
        <header>
          Discount {v.discount / 100}%<b>−{fmt(discount)}</b>
        </header>
      )}
      <header>
        {v.tax_label} {v.tax / 100}%<b>{fmt(v.total - sub + discount)}</b>
      </header>
      <header>
        Total ({v.currency})<b>{fmt(v.total)}</b>
      </header>
      <header>
        Payments received<b>{fmt(v.received)}</b>
      </header>
      {data.adjustments
        .filter((a) => a.invoice === v.id)
        .map((a) => (
          <div className="entry" key={a.id}>
            <span>
              {a.kind} · {fmt(a.amount)}
              <small>
                {a.reason} · {date(a.created)}
              </small>
            </span>
            {a.kind === "Credit" && pdf("credit", a.id, "CN-" + a.number)}
          </div>
        ))}
      <header>
        Balance due<strong>{fmt(v.balance)}</strong>
      </header>
      {v.refundable > 0 && (
        <header>
          Refund due<strong>{fmt(v.refundable)}</strong>
        </header>
      )}
      <div className="actions">
        {pdf("invoice", v.id)}
        {finance && v.balance > 0 && (
          <button className="primary" onClick={() => open("Payment", v)}>
            Record payment
          </button>
        )}
      </div>
      {finance && (
        <div className="actions">
          {v.credits < v.total && (
            <button onClick={() => switchTo("Credit")}>Issue credit</button>
          )}
          {v.refundable > 0 && (
            <button onClick={() => switchTo("Refund")}>Record refund</button>
          )}
          {!v.schedule && !schedule && (
            <button onClick={() => switchTo("Repeat")}>Repeat monthly</button>
          )}
        </div>
      )}
      {schedule && <p>Next issue · {date(schedule.next_date)}</p>}
      {finance && mode && (
        <form className="subform" onSubmit={submit}>
          {mode === "Repeat" ? (
            <>
              <p>
                Each new invoice copies the original items, discount, currency
                and tax. Payments and credits stay with this invoice.
              </p>
              <label>
                First repeat
                <input
                  required
                  type="date"
                  name="start"
                  min={day(1)}
                  defaultValue={day(30)}
                />
              </label>
              <label>
                Payment terms in days
                <input
                  name="terms"
                  type="number"
                  min={0}
                  max={365}
                  defaultValue={14}
                  required
                />
              </label>
            </>
          ) : (
            <>
              <p>
                {mode === "Credit"
                  ? "A credit reduces the amount owed. Excess paid funds become refundable."
                  : "Record a refund already paid outside Forma. This does not transfer funds."}
              </p>
              <label>
                {mode} amount ({v.currency})
                <input
                  name="amount"
                  type="number"
                  min=".01"
                  max={limit / 100}
                  step=".01"
                  required
                />
              </label>
              <label>
                Reason
                <input name="reason" required maxLength={120} />
              </label>
            </>
          )}
          <button disabled={busy} className="primary">
            {mode === "Repeat"
              ? "Start monthly billing"
              : mode === "Credit"
                ? "Confirm credit"
                : "Confirm refund"}
          </button>
        </form>
      )}
      {finance && (
        <InvoiceAccess
          key={v.id}
          invoice={v}
          billing={billing}
          busy={busy}
          refresh={ctx.refresh}
        />
      )}
    </div>
  );
}
function QuoteRow({ quote: q, ctx, invoice }) {
  const { client, money, date, day, finance, billing, busy, open } = ctx;
  const [link, setLink] = useState(null);
  const active = !q.invoice && q.due >= day();
  const status = q.invoice
    ? "Converted"
    : !active
      ? "Expired"
      : q.decision || (q.review_id ? "Awaiting response" : "Open");
  const canConvert =
    active &&
    finance &&
    (q.decision === "Accepted" || (!q.review_id && !q.decision));
  function share() {
    if (
      q.review_id &&
      !window.confirm(
        "Replace this link? The previous link will stop working immediately.",
      )
    )
      return;
    billing({ type: "shareQuote", id: q.id, review_id: q.review_id }, (r) =>
      setLink({ id: r.review_id, url: location.origin + "/quote#" + r.code }),
    );
  }
  function revoke() {
    if (window.confirm("Revoke customer access to Q-" + q.number + "?"))
      billing({ type: "revokeQuote", id: q.id, review_id: q.review_id }, () =>
        setLink(null),
      );
  }
  return (
    <div className="quoteRow">
      <div className="entry">
        <span>
          <b>
            Q-{q.number} · {client(q.client).name}
          </b>
          <small>Valid through {date(q.due)}</small>
          {q.decision && (
            <small>
              {q.decision} by {q.respondent} ·{" "}
              {new Date(q.decided_at).toLocaleString()}
            </small>
          )}
        </span>
        <strong>{money(q.total, q.currency)}</strong>
        <span className={"badge " + status}>{status}</span>
        {pdf("quote", q.id, "Quote PDF")}
        {invoice && (
          <button onClick={() => open("Invoice", invoice)}>
            View invoice <ArrowRight size={15} />
          </button>
        )}
        {finance && active && (
          <div className="actions">
            {!q.decision && (
              <button disabled={busy} onClick={share}>
                <Link2 size={16} />
                {q.review_id ? "Replace link" : "Share quote"}
              </button>
            )}
            {q.review_id && (
              <button className="revoke" disabled={busy} onClick={revoke}>
                Revoke link
              </button>
            )}
          </div>
        )}
        {canConvert && (
          <form
            className="convert"
            onSubmit={(e) => {
              e.preventDefault();
              billing({ type: "convert", id: q.id, due: fields(e).due }, (r) =>
                open("Invoice", r),
              );
            }}
          >
            <label>
              Invoice due
              <input name="due" type="date" required defaultValue={day(14)} />
            </label>
            <button disabled={busy}>Convert to invoice</button>
          </form>
        )}
      </div>
      {finance && active && !q.decision && link && link.id === q.review_id && (
        <PrivateLink
          key={link.id}
          link={link.url}
          label="Copy this link now. Anyone with it can view and respond to this quote."
        />
      )}
    </div>
  );
}

export function Billing({ ctx }) {
  const {
    data,
    matches,
    client,
    invoices,
    finance,
    owner,
    open,
    billing,
    busy,
    money,
    date,
    currency,
    setCurrency,
  } = ctx;
  const [tab, set] = useState("Ageing");
  const byId = (id) => invoices.find((v) => v.id === id);
  const bills = invoices.filter(
    (v) =>
      v.currency === currency &&
      matches(client(v.client).name, "INV-" + v.number),
  );
  const owed = bills.filter((v) => v.balance > 0);
  const buckets = [
    ["Current", -Infinity, 0],
    ["1–30 days", 1, 30],
    ["31–60 days", 31, 60],
    ["61–90 days", 61, 90],
    ["91+ days", 91, Infinity],
  ];
  const [band, pick] = useState(-1);
  const bucket = (v, i) =>
    i < 0 || (v.days_late >= buckets[i][1] && v.days_late <= buckets[i][2]);
  const follow = owed.filter((v) => v.remind);
  function draft(v) {
    const c = client(v.client);
    const text =
      "Hello " +
      c.contact +
      ",\n\nInvoice INV-" +
      v.number +
      " has an outstanding balance of " +
      v.currency +
      " " +
      (v.balance / 100).toFixed(2) +
      " with a due date of " +
      v.due +
      ". Please let us know if you need a copy or have already made payment.\n\nThank you,\n" +
      (data.brand.name || data.workspace.name);
    return (
      "mailto:" +
      encodeURIComponent(c.email) +
      "?subject=" +
      encodeURIComponent("Payment reminder for INV-" + v.number) +
      "&body=" +
      encodeURIComponent(text)
    );
  }
  const rows =
    tab === "Reminders"
      ? follow
      : owed
          .filter((v) => bucket(v, band))
          .sort((a, b) => b.days_late - a.days_late);
  const quotes = data.quotes.filter(
    (q) =>
      q.currency === currency &&
      matches("Q-" + q.number, client(q.client).name, q.decision, q.respondent),
  );
  const schedules = data.schedules.filter((s) =>
    bills.some((v) => v.id === s.source),
  );
  return (
    <div className="billing">
      <div className="billnav">
        {[
          "Ageing",
          "Quotes",
          "Recurring",
          "Reminders",
          ...(owner ? ["Branding"] : []),
        ].map((x) => (
          <button
            className={tab === x ? "current" : ""}
            key={x}
            onClick={() => set(x)}
          >
            {x}
            {x === "Reminders" && follow.length
              ? " (" + follow.length + ")"
              : ""}
          </button>
        ))}
        {tab !== "Branding" && <Currency value={currency} set={setCurrency} />}
      </div>
      {tab === "Ageing" && (
        <div className="buckets">
          {buckets.map(([label], i) => (
            <button
              key={label}
              className={band === i ? "selected" : ""}
              onClick={() => pick(i === band ? -1 : i)}
            >
              <small>{label}</small>
              <strong>
                {money(
                  owed
                    .filter((v) => bucket(v, i))
                    .reduce((s, v) => s + v.balance, 0),
                  currency,
                )}
              </strong>
            </button>
          ))}
        </div>
      )}
      {(tab === "Ageing" || tab === "Reminders") && (
        <section>
          <header>
            <h2>
              {tab === "Ageing" ? "Open receivables" : "Payment reminders"} ·{" "}
              {currency}
            </h2>
            {tab === "Ageing" && band >= 0 && (
              <button onClick={() => pick(-1)}>Clear filter</button>
            )}
          </header>
          <p>
            {tab === "Ageing"
              ? "Select an ageing bucket to see the invoices behind it. Dates use UTC."
              : "Due and overdue invoices appear automatically. Review opens a seven-day pause. Open draft uses your email app. Forma does not send emails."}
          </p>
          {rows.map((v) => (
            <div className="entry" key={v.id}>
              <button onClick={() => open("Invoice", v)}>INV-{v.number}</button>
              <span>
                {client(v.client).name}
                <small>Due {date(v.due)}</small>
              </span>
              <b>{money(v.balance, v.currency)}</b>
              <span
                className={"badge " + (v.days_late > 0 ? "Overdue" : "Open")}
              >
                {v.days_late > 0
                  ? v.days_late + " days late"
                  : v.days_late === 0
                    ? "Due today"
                    : "Current"}
              </span>
              {tab === "Reminders" && finance && (
                <div className="actions">
                  <a className="pdf" href={draft(v)}>
                    Open draft
                  </a>
                  <button
                    disabled={busy}
                    onClick={() => billing({ type: "review", invoice: v.id })}
                  >
                    Mark reviewed
                  </button>
                </div>
              )}
            </div>
          ))}
          {!rows.length && <p>No matching invoices.</p>}
        </section>
      )}
      {tab === "Quotes" && (
        <section className="quotes">
          <header>
            <h2>Quotations · {currency}</h2>
            <div className="actions">
              <button disabled={busy} onClick={ctx.refresh}>
                <RefreshCw size={15} /> Refresh
              </button>
              {finance && (
                <button className="primary" onClick={() => open("quote")}>
                  New quote
                </button>
              )}
            </div>
          </header>
          {quotes.map((q) => (
            <QuoteRow
              key={q.id}
              quote={q}
              ctx={ctx}
              invoice={byId(q.invoice)}
            />
          ))}
          {!quotes.length && <p>No matching quotes.</p>}
        </section>
      )}
      {tab === "Recurring" && (
        <section>
          <h2>Monthly schedules · {currency}</h2>
          <p>
            Open an invoice and choose Repeat monthly to create a schedule. New
            invoices are issued automatically while the API is running.
          </p>
          {schedules.map((s) => {
            const v = byId(s.source);
            return (
              <div className="entry" key={s.id}>
                <button onClick={() => open("Invoice", v)}>
                  INV-{v.number}
                </button>
                <span>
                  {client(v.client).name}
                  <small>{money(v.total, v.currency)} monthly</small>
                </span>
                <span>
                  Next issue {date(s.next_date)}
                  <small>
                    {s.terms} days to pay · {s.cycle} issued
                  </small>
                </span>
                {finance && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Stop future invoices for this schedule?"))
                        billing({ type: "stop", id: s.id });
                    }}
                  >
                    Stop schedule
                  </button>
                )}
              </div>
            );
          })}
          {!schedules.length && <p>No matching schedules.</p>}
        </section>
      )}
      {tab === "Branding" && owner && <Branding ctx={ctx} />}
    </div>
  );
}
function Branding({ ctx }) {
  const { data, billing, busy } = ctx;
  const [saved, mark] = useState(false);
  return (
    <section>
      <h2>Document branding</h2>
      <p>
        These settings apply to every PDF download, including earlier invoices
        and quotes.
      </p>
      <form
        className="brandForm"
        onChange={() => mark(false)}
        onSubmit={(e) => {
          e.preventDefault();
          billing({ ...fields(e), type: "brand" }, () => mark(true));
        }}
      >
        <label>
          Business name
          <input
            name="name"
            maxLength={120}
            defaultValue={data.brand.name || data.workspace.name}
            required
          />
        </label>
        <label>
          Accent colour
          <input
            type="color"
            name="color"
            defaultValue={data.brand.color || "#6547e8"}
          />
        </label>
        <label>
          Footer and payment instructions
          <textarea
            name="footer"
            rows={3}
            maxLength={250}
            defaultValue={data.brand.footer || ""}
          />
        </label>
        <button className="primary" disabled={busy}>
          Save branding
        </button>
        {saved && <span role="status">Branding saved</span>}
      </form>
    </section>
  );
}
