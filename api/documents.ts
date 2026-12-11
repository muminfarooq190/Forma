import PDFDocument from "pdfkit";
import { NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { Query } from "./team";
import { totals } from "./billing";

export async function documentPdf(
  q: Query,
  w: { id: string; name: string; email: string },
  kind: string,
  id: string,
) {
  if (
    !["invoice", "quote", "credit"].includes(kind) ||
    !z.string().uuid().safeParse(id)
  )
    throw new NotFoundException();
  const source =
    kind === "quote"
      ? "quotes"
      : kind === "invoice"
        ? "billing_ledger"
        : "adjustments";
  const [d] = await q(
    "select * from " + source + " where tenant=$1 and id=$2",
    [w.id, id],
  );
  if (!d || (kind === "credit" && d.kind !== "Credit"))
    throw new NotFoundException();
  const [v] =
    kind === "credit"
      ? await q("select * from invoices where tenant=$1 and id=$2", [
          w.id,
          d.invoice,
        ])
      : [d];
  const [c] = await q(
    "select name,email from clients where tenant=$1 and id=$2",
    [w.id, v.client],
  );
  const [{ branding }] = await q("select branding from workspace where id=$1", [
    w.id,
  ]);
  return renderDocument(
    kind,
    v,
    w,
    c,
    branding,
    kind === "credit" ? d : undefined,
  );
}

type Party = { name: string; email?: string };
type Branding = { name?: string; color?: string; footer?: string };
type LineDocument = Parameters<typeof totals>[0] & {
  number: number;
  issued: string;
  due: string;
  tax_label: string;
  currency: string;
  total: number;
  credits: number;
  paid: number;
  refunded: number;
  balance: number;
  refundable: number;
};
type Credit = {
  number: number;
  created: string;
  amount: number;
  reason: string;
};

export function customerInvoicePdf(
  invoice: LineDocument & Branding & { business: string; customer: string },
) {
  return renderDocument(
    "invoice",
    invoice,
    { name: invoice.business },
    { name: invoice.customer },
    { color: invoice.color, footer: invoice.footer },
  );
}

async function renderDocument(
  kind: string,
  v: LineDocument,
  w: Party,
  c: Party,
  branding: Branding,
  credit?: Credit,
) {
  const type =
    kind === "quote"
      ? "Quotation"
      : kind === "invoice"
        ? "Invoice"
        : "Credit note";
  const ref =
    (kind === "quote" ? "Q-" : kind === "invoice" ? "INV-" : "CN-") +
    (credit?.number ?? v.number);
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    info: { Title: type + " " + ref },
  });
  const buffers: Buffer[] = [];
  const complete = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b) => buffers.push(b));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(buffers)));
  });
  const font = "node_modules/@fontsource/noto-sans/files/noto-sans-latin-";
  doc
    .registerFont("regular", font + "400-normal.woff")
    .registerFont("bold", font + "700-normal.woff");
  const ink = "#202338",
    muted = "#63687c",
    accent = branding.color || "#6444d8";
  const money = (n: number) => v.currency + " " + (n / 100).toFixed(2);
  function text(
    s: string,
    x: number,
    y: number,
    width: number,
    size = 10,
    bold = false,
    color = ink,
    right = false,
  ) {
    doc
      .font(bold ? "bold" : "regular")
      .fontSize(size)
      .fillColor(color)
      .text(s, x, y, { width, align: right ? "right" : "left", lineGap: 1 });
    return doc.y;
  }
  function head() {
    doc.rect(0, 0, 596, 8).fill(accent);
    const title = text(branding.name || w.name, 42, 36, 320, 18, true, ink);
    text(type.toUpperCase(), 375, 38, 178, 14, true, ink, true);
    text(ref, 375, 63, 178, 11, false, muted, true);
    const end = w.email
      ? text(w.email, 42, title + 4, 320, 9, false, muted)
      : title;
    return Math.max(108, end + 24);
  }
  let y = head();
  const issued = new Date(credit?.created ?? v.issued)
    .toISOString()
    .slice(0, 10);
  const due = new Date(v.due).toISOString().slice(0, 10);
  text("BILL TO", 42, y, 250, 9, true, muted);
  text("Issued   " + issued, 330, y, 223, 10, false, ink, true);
  text(
    kind === "credit"
      ? "For INV-" + v.number
      : (kind === "quote" ? "Valid through   " : "Due   ") + due,
    330,
    y + 20,
    223,
    10,
    true,
    ink,
    true,
  );
  y = text(c.name, 42, y + 16, 270, 12, true);
  if (c.email) y = text(c.email, 42, y + 3, 270, 9, false, muted);
  y += 25;
  function table() {
    doc.rect(42, y, 511, 28).fill("#f1f2f7");
    text("DESCRIPTION", 52, y + 7, 220, 9, true);
    text("QTY", 264, y + 7, 46, 9, true, ink, true);
    text("RATE", 313, y + 7, 110, 9, true, ink, true);
    text("AMOUNT", 426, y + 7, 117, 9, true, ink, true);
    y += 40;
  }
  table();
  const items = credit
    ? [{ description: credit.reason, qty: 1, rate: credit.amount }]
    : v.items;
  for (const line of items) {
    const height =
      doc
        .font("regular")
        .fontSize(10)
        .heightOfString(line.description, { width: 203, lineGap: 1 }) + 18;
    if (y + height > 774) {
      doc.addPage();
      y = head();
      table();
    }
    text(line.description, 52, y, 203);
    text(String(line.qty), 264, y, 46, 10, false, ink, true);
    text(money(line.rate), 313, y, 110, 9, false, ink, true);
    text(money(line.rate * line.qty), 426, y, 117, 9, true, ink, true);
    y += height;
    doc
      .moveTo(42, y - 9)
      .lineTo(553, y - 9)
      .strokeColor("#e6e7ef")
      .stroke();
  }
  if (y > 494) {
    doc.addPage();
    y = head();
  }
  function summary(label: string, n: number, strong = false) {
    if (strong) doc.rect(204, y - 4, 349, 26).fill("#f1f2f7");
    text(label, 213, y, 180, 10, strong);
    text(money(n), 399, y, 144, 10, strong, ink, true);
    y += strong ? 32 : 22;
  }
  if (credit) summary("Credit amount", credit.amount, true);
  else {
    const amounts = totals(v);
    summary("Subtotal", amounts.sub);
    if (v.discount)
      summary("Discount " + v.discount / 100 + "%", -amounts.discount);
    summary(v.tax_label + " " + v.tax / 100 + "%", amounts.tax);
    summary("Total", v.total, true);
    if (kind === "invoice") {
      if (v.credits) summary("Credits", -v.credits);
      summary("Net payments", v.paid - v.refunded);
      summary(
        v.refundable ? "Refund due" : "Balance due",
        v.refundable || v.balance,
        true,
      );
    }
  }
  if (branding.footer) text(branding.footer, 42, y + 10, 511, 9, false, muted);
  doc.end();
  return { ref, bytes: await complete };
}
