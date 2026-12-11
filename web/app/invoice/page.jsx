"use client";
import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { DocumentPage, DocumentSheet } from "../customer-document";
import { date, invoiceStatus, money } from "../format";
import styles from "./invoice.module.css";

async function requestInvoice(code, pdf = false) {
  const response = await fetch(
    pdf ? "/api/invoice-view/pdf" : "/api/invoice-view",
    {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    },
  );
  if (response.status === 404) return null;
  if (!response.ok)
    throw Error("Unable to load this invoice. Please try again.");
  return pdf ? response.blob() : response.json();
}

function Invoice({ code }) {
  const [invoice, setInvoice] = useState();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setBusy("refresh");
    setError("");
    requestInvoice(code)
      .then((data) => {
        if (current) setInvoice(data);
      })
      .catch(() => {
        if (current) setError("Unable to load this invoice. Please try again.");
      })
      .finally(() => {
        if (current) setBusy("");
      });
    return () => {
      current = false;
    };
  }, [code, refresh]);

  async function download() {
    setBusy("pdf");
    setError("");
    try {
      const pdf = await requestInvoice(code, true);
      if (!pdf) return setInvoice(null);
      const file = document.createElement("a");
      file.href = URL.createObjectURL(pdf);
      file.download = "INV-" + invoice.number + ".pdf";
      file.click();
      setTimeout(() => URL.revokeObjectURL(file.href), 1000);
    } catch {
      setError("Unable to download the PDF. Please try again.");
    } finally {
      setBusy("");
    }
  }
  const reload = (
    <button disabled={!!busy} onClick={() => setRefresh((n) => n + 1)}>
      <RefreshCw size={15} />
      {busy === "refresh" ? "Refreshing…" : "Refresh"}
    </button>
  );
  if (invoice === null)
    return <p role="alert">This invoice link is unavailable or has expired.</p>;
  if (!invoice)
    return error ? (
      <div>
        <p role="alert">{error}</p>
        {reload}
      </div>
    ) : (
      <p role="status">Loading invoice…</p>
    );

  const status = invoiceStatus(invoice);
  const fmt = (n) => money(n, invoice.currency);
  const balance = (
    <div className={styles.balance}>
      <div aria-live="polite">
        <span>{invoice.refundable ? "Refund due" : "Balance due"}</span>
        <strong>{fmt(invoice.refundable || invoice.balance)}</strong>
      </div>
      <span className={"badge " + status}>{status}</span>
    </div>
  );
  return (
    <DocumentSheet record={invoice} invoice summary={balance}>
      {invoice.history.length > 0 && (
        <div className={styles.history}>
          <h2>Payment history</h2>
          <ul>
            {invoice.history.map((entry, i) => (
              <li key={i}>
                <span>
                  {entry.kind === "Credit"
                    ? "Credit note CN-" + entry.number
                    : entry.kind}
                  <small>{date(entry.created)}</small>
                </span>
                <b>
                  {entry.kind === "Refund" ? "+" : "−"}
                  {fmt(entry.amount)}
                </b>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.controls}>
        {reload}
        <button className="primary" disabled={!!busy} onClick={download}>
          <Download size={16} />
          {busy === "pdf" ? "Downloading…" : "Download PDF"}
        </button>
      </div>
    </DocumentSheet>
  );
}

export default function InvoicePage() {
  return <DocumentPage kind="invoice" view={Invoice} />;
}
