"use client";
import { useEffect, useState } from "react";
import { Check, CircleCheck, CircleX } from "lucide-react";
import { money } from "../format";
import { DocumentPage, DocumentSheet } from "../customer-document";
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
  const accepting = decision === "Accepted";
  return (
    <DocumentSheet record={quote}>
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
                {accepting ? "Accept" : "Decline"} this quote for{" "}
                {money(quote.amounts.total, quote.currency)}?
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
    </DocumentSheet>
  );
}

export default function QuoteReview() {
  return <DocumentPage kind="quote" view={Quote} />;
}
