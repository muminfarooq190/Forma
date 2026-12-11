"use client";
import { useEffect, useState } from "react";
import { Check, CircleCheck, CircleX } from "lucide-react";
import { money, date } from "../format";
import styles from "./quote.module.css";

async function requestQuote(code, answer) {
  const response = await fetch("/api/quote-review", {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, ...answer }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.message || "Please try again.");
  return result;
}

function Quote({ code }) {
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState("");
  const [decision, choose] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    requestQuote(code)
      .then((q) => {
        if (current) setQuote(q);
      })
      .catch((err) => {
        if (current) setError(err.message);
      });
    return () => {
      current = false;
    };
  }, [code]);

  async function respond(e) {
    e.preventDefault();
    if (busy) return;
    const name = new FormData(e.currentTarget).get("name").trim();
    if (!name) return setError("Enter your name to confirm.");
    setError("");
    setBusy(true);
    try {
      setQuote(await requestQuote(code, { decision, name }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  if (!quote)
    return error ? (
      <p role="alert">{error}</p>
    ) : (
      <p role="status">Loading quote…</p>
    );
  const fmt = (n) => money(n, quote.currency);
  const { sub, discount, tax, total } = quote.amounts;
  const accepting = decision === "Accepted";
  return (
    <section
      className={styles.sheet}
      style={{ borderTopColor: quote.color || "var(--accent)" }}
    >
      <header className={styles.heading}>
        <div>
          <strong>{quote.business}</strong>
          <h1>Quote Q-{quote.number}</h1>
        </div>
        <div>
          Issued {date(quote.issued)}
          <b>Valid through {date(quote.due)} UTC</b>
        </div>
      </header>
      <p>
        Prepared for <b>{quote.customer}</b>
      </p>
      <ul className={styles.lines}>
        {quote.items.map((item, i) => (
          <li key={i}>
            <div>
              <b>{item.description}</b>
              <small>
                {item.qty} × {fmt(item.rate)}
              </small>
            </div>
            <strong>{fmt(item.qty * item.rate)}</strong>
          </li>
        ))}
      </ul>
      <dl className={styles.amounts}>
        <div>
          <dt>Subtotal</dt>
          <dd>{fmt(sub)}</dd>
        </div>
        {quote.discount > 0 && (
          <div>
            <dt>Discount ({quote.discount / 100}%)</dt>
            <dd>−{fmt(discount)}</dd>
          </div>
        )}
        <div>
          <dt>
            {quote.tax_label} ({quote.tax / 100}%)
          </dt>
          <dd>{fmt(tax)}</dd>
        </div>
        <div>
          <dt>Total ({quote.currency})</dt>
          <dd>{fmt(total)}</dd>
        </div>
      </dl>
      {quote.footer && <p className={styles.footer}>{quote.footer}</p>}
      <div className={styles.response} aria-live="polite">
        {quote.decision ? (
          <div className={styles.receipt} role="status">
            {quote.decision === "Accepted" ? (
              <CircleCheck color="#12815d" />
            ) : (
              <CircleX color="#ba3344" />
            )}
            <div>
              <h2>Quote {quote.decision.toLowerCase()}</h2>
              <small>
                Response recorded on{" "}
                {new Date(quote.decided_at).toLocaleString()}
              </small>
            </div>
          </div>
        ) : decision ? (
          <form onSubmit={respond}>
            <div>
              <h2>
                {accepting ? "Accept" : "Decline"} this quote for {fmt(total)}?
              </h2>
              <p>
                Your response is final. {quote.business} will see your name and
                decision.
              </p>
            </div>
            <label>
              Your full name
              <input
                name="name"
                required
                maxLength={120}
                autoComplete="name"
                autoFocus
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  choose("");
                  setError("");
                }}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy
                  ? "Saving…"
                  : accepting
                    ? "Confirm acceptance"
                    : "Confirm decline"}
              </button>
            </div>
          </form>
        ) : (
          <div className="actions">
            <button onClick={() => choose("Declined")}>Decline quote</button>
            <button className="primary" onClick={() => choose("Accepted")}>
              <Check size={17} />
              Accept quote
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export default function QuoteReview() {
  const [code, setCode] = useState(null);
  useEffect(() => {
    const readLink = () => setCode(location.hash.slice(1));
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);
  return (
    <main className={styles.page}>
      {code === null ? (
        <p role="status">Loading quote…</p>
      ) : /^[a-f0-9]{64}$/.test(code) ? (
        <Quote key={code} code={code} />
      ) : (
        <p role="alert">Open the full private link from your quote provider.</p>
      )}
    </main>
  );
}
