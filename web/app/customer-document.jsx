import { useEffect, useState } from "react";
import { date, money } from "./format";
import styles from "./customer-document.module.css";

export function DocumentPage({ kind, view: View }) {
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
        <p role="status">Loading {kind}…</p>
      ) : /^[a-f0-9]{64}$/.test(code) ? (
        <View key={code} code={code} />
      ) : (
        <p role="alert">Open the full private {kind} link.</p>
      )}
    </main>
  );
}

export function DocumentSheet({ record, invoice = false, summary, children }) {
  const fmt = (n) => money(n, record.currency);
  const { sub, discount, tax, total } = record.amounts;
  return (
    <section
      className={styles.sheet}
      style={{ borderTopColor: record.color || "var(--accent)" }}
    >
      <header className={styles.heading}>
        <div>
          <strong>{record.business}</strong>
          <h1>
            {invoice ? "Invoice INV-" : "Quote Q-"}
            {record.number}
          </h1>
        </div>
        <div>
          Issued {date(record.issued)}
          <b>
            {invoice ? "Due" : "Valid through"} {date(record.due)} UTC
          </b>
        </div>
      </header>
      <p>
        {invoice ? "Bill to" : "Prepared for"} <b>{record.customer}</b>
      </p>
      {summary}
      <ul className={styles.lines}>
        {record.items.map((item, i) => (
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
        {record.discount > 0 && (
          <div>
            <dt>Discount ({record.discount / 100}%)</dt>
            <dd>−{fmt(discount)}</dd>
          </div>
        )}
        <div>
          <dt>
            {record.tax_label} ({record.tax / 100}%)
          </dt>
          <dd>{fmt(tax)}</dd>
        </div>
        <div>
          <dt>Total ({record.currency})</dt>
          <dd>{fmt(total)}</dd>
        </div>
      </dl>
      {record.footer && <p className={styles.footer}>{record.footer}</p>}
      {children}
    </section>
  );
}
