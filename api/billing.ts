import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit, authorize, hash, Query } from "./team";
type Actor = Parameters<typeof authorize>[0];
const id = z.string().uuid(),
  amount = z.number().int().positive().max(2_000_000_000);
const label = z.string().trim().min(1).max(120);
const percent = z.number().int().min(0).max(10000);
const date = z.iso.date().refine((d) => d >= "0001-01-01");
export const fields = {
  client: id,
  due: date,
  tax: percent,
  tax_label: label.max(30).default("Tax"),
  currency: z
    .enum(["USD", "EUR", "GBP", "INR", "AED", "CAD", "AUD"])
    .default("USD"),
  discount: percent.default(0),
  items: z
    .array(
      z.object({
        description: label,
        qty: z.number().int().positive().max(10000),
        rate: amount,
      }),
    )
    .min(1)
    .max(50),
};
const document = z.object(fields);
export function totals(
  b: Pick<z.infer<typeof document>, "items" | "discount" | "tax">,
) {
  const sub = b.items.reduce((n, l) => n + l.qty * l.rate, 0);
  if (sub > 2_000_000_000)
    throw new BadRequestException("Subtotal exceeds 20 million");
  const discount = Math.round((sub * b.discount) / 10000);
  const tax = Math.round(((sub - discount) * b.tax) / 10000);
  const total = sub - discount + tax;
  if (!amount.safeParse(total).success)
    throw new BadRequestException(
      "Total must be positive and at most 20 million",
    );
  return { sub, discount, tax, total };
}
const command = z.discriminatedUnion("type", [
  z.object({ type: z.literal("quote"), ...fields, id }),
  z.object({ type: z.literal("shareQuote"), id, review_id: id.nullable() }),
  z.object({ type: z.literal("revokeQuote"), id, review_id: id }),
  z.object({ type: z.literal("shareInvoice"), id, link_id: id.nullable() }),
  z.object({ type: z.literal("revokeInvoice"), id, link_id: id }),
  z.object({ type: z.literal("convert"), id, due: date }),
  z.object({
    type: z.literal("adjust"),
    id,
    invoice: id,
    kind: z.enum(["Credit", "Refund"]),
    amount,
    reason: label,
  }),
  z.object({
    type: z.literal("repeat"),
    invoice: id,
    start: date,
    terms: z.number().int().min(0).max(365),
  }),
  z.object({ type: z.literal("stop"), id }),
  z.object({ type: z.literal("review"), invoice: id }),
  z.object({
    type: z.literal("brand"),
    name: label,
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    footer: z.string().trim().max(250),
  }),
]);
const today = "(now() at time zone 'UTC')::date";
export async function billing(q: Query, w: Actor, body: unknown) {
  const parsed = command.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      "Check the amounts, dates and required fields",
    );
  const b = parsed.data,
    t = w.id;
  authorize(w, b.type === "brand" ? "brand" : "billing");
  let row,
    event,
    detail = "";
  switch (b.type) {
    case "brand": {
      const brand = { name: b.name, color: b.color, footer: b.footer };
      [row] = await q(
        "update workspace set branding=$2 where id=$1 returning id",
        [t, JSON.stringify(brand)],
      );
      event = "Document branding changed";
      detail = b.name;
      break;
    }
    case "quote": {
      const { total } = totals(b);
      [row] = await q(
        `insert into quotes(tenant,id,client,items,currency,tax,tax_label,discount,total,due)
 select tenant,$2,id,$4,$5,$6,$7,$8,$9,$10 from clients where tenant=$1 and id=$3 and $10::date>=${today}
 on conflict do nothing returning id,number`,
        [
          t,
          b.id,
          b.client,
          JSON.stringify(b.items),
          b.currency,
          b.tax,
          b.tax_label,
          b.discount,
          total,
          b.due,
        ],
      );
      event = "Quote created";
      detail = "Q-" + row?.number;
      break;
    }
    case "shareQuote": {
      const code = randomBytes(32).toString("hex");
      [row] = await q(
        `update quotes set review_digest=$4,review_id=gen_random_uuid()
         where tenant=$1 and id=$2 and review_id is not distinct from $3::uuid
           and invoice is null and decision is null and due>=${today}
         returning id,number,review_id`,
        [t, b.id, b.review_id, hash(code)],
      );
      if (!row)
        throw new ConflictException(
          "Quote changed or expired. Refresh the quotes list.",
        );
      event = b.review_id ? "Quote link replaced" : "Quote link created";
      detail = "Q-" + row.number;
      row.code = code;
      break;
    }
    case "revokeQuote": {
      [row] = await q(
        `update quotes set review_digest=null,review_id=null
         where tenant=$1 and id=$2 and review_id=$3 returning id,number`,
        [t, b.id, b.review_id],
      );
      event = "Quote link revoked";
      detail = "Q-" + row?.number;
      break;
    }
    case "shareInvoice":
    case "revokeInvoice": {
      // Lock the invoice even when no link exists yet. A stale tab must never
      // replace or revoke a link created by another team member.
      const [invoice] = await q(
        "select number from invoices where tenant=$1 and id=$2 for update",
        [t, b.id],
      );
      if (!invoice) throw new ConflictException("Invoice unavailable");
      const [current] = await q(
        "select link_id from invoice_links where tenant=$1 and invoice=$2",
        [t, b.id],
      );
      if ((current?.link_id ?? null) !== b.link_id)
        throw new ConflictException(
          "Invoice link changed. Refresh the invoice and try again.",
        );
      detail = "INV-" + invoice.number;
      if (b.type === "revokeInvoice") {
        [row] = await q(
          "delete from invoice_links where tenant=$1 and invoice=$2 returning invoice as id",
          [t, b.id],
        );
        event = "Invoice link revoked";
      } else {
        const secret = randomBytes(32).toString("hex");
        [row] = await q(
          `insert into invoice_links(tenant,invoice,digest) values($1,$2,$3)
           on conflict(tenant,invoice) do update set link_id=excluded.link_id,
             digest=excluded.digest,expires=excluded.expires
           returning invoice as id,link_id,expires`,
          [t, b.id, hash(secret)],
        );
        row.code = secret;
        event = current ? "Invoice link replaced" : "Invoice link created";
      }
      break;
    }
    case "convert": {
      const [quote] = await q(
        `select id,decision,review_id from quotes where tenant=$1 and id=$2 and invoice is null and due>=${today} for update`,
        [t, b.id],
      );
      if (!quote)
        throw new ConflictException(
          "Quote expired, unavailable or already converted",
        );
      if (quote.decision === "Declined")
        throw new ConflictException("A declined quote cannot be invoiced");
      if (quote.review_id && !quote.decision)
        throw new ConflictException("Awaiting the customer's response");
      [row] = await q(
        "insert into invoices(tenant,client,items,currency,tax,tax_label,discount,total,due) select tenant,client,items,currency,tax,tax_label,discount,total,$3 from quotes where tenant=$1 and id=$2 returning id,number",
        [t, b.id, b.due],
      );
      await q(
        "update quotes set invoice=$3,review_id=null,review_digest=null where tenant=$1 and id=$2",
        [t, b.id, row.id],
      );
      event = "Quote converted";
      detail = "INV-" + row.number;
      break;
    }
    case "adjust": {
      await q("select id from invoices where tenant=$1 and id=$2 for update", [
        t,
        b.invoice,
      ]);
      const [v] = await q(
        "select * from billing_ledger where tenant=$1 and id=$2",
        [t, b.invoice],
      );
      if (!v) throw new BadRequestException("Invoice unavailable");
      const [old] = await q(
        "select * from adjustments where tenant=$1 and id=$2",
        [t, b.id],
      );
      if (old) {
        if (
          old.invoice === b.invoice &&
          old.amount === b.amount &&
          old.reason === b.reason &&
          old.kind === b.kind
        )
          return { id: b.id };
        throw new ConflictException("Adjustment ID already used");
      }
      const limit = b.kind === "Credit" ? v.total - v.credits : v.refundable;
      if (b.amount > limit)
        throw new BadRequestException(
          b.kind === "Credit"
            ? "Credit exceeds remaining invoice value"
            : "Issue a credit against collected funds before recording a refund",
        );
      [row] = await q(
        "insert into adjustments(tenant,id,invoice,kind,amount,reason) values($1,$2,$3,$4,$5,$6) on conflict do nothing returning id,number",
        [t, b.id, b.invoice, b.kind, b.amount, b.reason],
      );
      event = b.kind === "Credit" ? "Credit note issued" : "Refund recorded";
      detail =
        "INV-" +
        v.number +
        " · " +
        v.currency +
        " " +
        (b.amount / 100).toFixed(2);
      break;
    }
    case "repeat":
      [row] = await q(
        `insert into schedules(tenant,source,anchor,next_date,terms)
 select tenant,id,$3,$3,$4 from invoices where tenant=$1 and id=$2 and schedule is null and $3::date>${today}
 on conflict do nothing returning id`,
        [t, b.invoice, b.start, b.terms],
      );
      event = "Monthly billing started";
      detail = b.start;
      break;
    case "stop":
      [row] = await q(
        "update schedules set active=false where tenant=$1 and id=$2 and active returning id",
        [t, b.id],
      );
      event = "Monthly billing stopped";
      break;
    case "review":
      [row] = await q(
        `insert into reminder_reviews(tenant,invoice,reviewed) select tenant,id,${today} from billing_ledger
 where tenant=$1 and id=$2 and balance>0 and days_late>=0 on conflict(tenant,invoice) do update set reviewed=excluded.reviewed returning invoice as id`,
        [t, b.invoice],
      );
      event = "Payment reminder reviewed";
      break;
  }
  if (!row)
    throw new ConflictException(
      "Record unavailable, duplicate or invalid date",
    );
  await audit(q, w, event, row.id, detail);
  return row;
}
const code = z.string().regex(/^[a-f0-9]{64}$/);
const reviewRequest = z.union([
  z.strictObject({ code }),
  z.strictObject({
    code,
    decision: z.enum(["Accepted", "Declined"]),
    name: label,
  }),
]);

export async function reviewQuote(q: Query, body: unknown) {
  const parsed = reviewRequest.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException("Check the review link, name and response");
  const request = parsed.data;
  const answering = "decision" in request;
  const [quote] = await q(
    `select v.tenant,v.id,v.number,v.issued::text,v.due::text,v.currency,v.items,v.tax,v.tax_label,
       v.discount,v.total,v.decision,v.respondent,v.decided_at,c.name as customer,
       coalesce(w.branding->>'name',w.name) as business,w.branding->>'color' as color,
       w.branding->>'footer' as footer
     from quotes v join clients c on c.tenant=v.tenant and c.id=v.client
     join workspace w on w.id=v.tenant
     where v.review_digest=$1 and v.invoice is null and v.due>=${today}` +
      (answering ? " for update of v" : ""),
    [hash(request.code)],
  );
  if (!quote)
    throw new NotFoundException(
      "This quote link is unavailable or has expired",
    );
  if (answering) {
    if (quote.decision) {
      if (
        quote.decision !== request.decision ||
        quote.respondent !== request.name
      )
        throw new ConflictException(
          "A response has already been recorded. Reload to see it.",
        );
    } else {
      const [updated] = await q(
        `update quotes set decision=$3,respondent=$4,decided_at=clock_timestamp()
         where tenant=$1 and id=$2 returning decision,decided_at`,
        [quote.tenant, quote.id, request.decision, request.name],
      );
      await audit(
        q,
        { id: quote.tenant, actor: "Quote recipient", role: "External" },
        "Quote " + request.decision.toLowerCase(),
        quote.id,
        "Q-" + quote.number + " · " + request.name,
      );
      Object.assign(quote, updated);
    }
  }
  // Include only the terms and status for this single quote in the public response.
  return {
    number: quote.number,
    business: quote.business,
    customer: quote.customer,
    color: quote.color,
    footer: quote.footer,
    issued: quote.issued,
    due: quote.due,
    items: quote.items,
    currency: quote.currency,
    tax: quote.tax,
    tax_label: quote.tax_label,
    discount: quote.discount,
    amounts: totals(quote),
    decision: quote.decision,
    decided_at: quote.decided_at,
  };
}

// Lock one schedule per transaction. The original anchor prevents month-end drift.
export async function issueNext(q: Query, asOf: string) {
  const [s] = await q(
    "select tenant,id,next_date::text from schedules where active and next_date<=$1 order by next_date,id limit 1 for update skip locked",
    [asOf],
  );
  if (!s) return false;
  const [inv] = await q(
    `insert into invoices(tenant,client,items,currency,tax,tax_label,discount,total,issued,due,schedule)
 select v.tenant,v.client,v.items,v.currency,v.tax,v.tax_label,v.discount,v.total,s.next_date,s.next_date+s.terms,s.id
 from schedules s join invoices v on v.tenant=s.tenant and v.id=s.source where s.tenant=$1 and s.id=$2 returning id,number`,
    [s.tenant, s.id],
  );
  await q(
    "update schedules set cycle=cycle+1,next_date=(anchor+make_interval(months=>cycle+1))::date where tenant=$1 and id=$2",
    [s.tenant, s.id],
  );
  await audit(
    q,
    { id: s.tenant, actor: "Forma scheduler", role: "System" },
    "Recurring invoice issued",
    inv.id,
    "INV-" + inv.number,
  );
  return true;
}
export async function billingData(q: Query, t: string) {
  const a = [t];
  return {
    brand: (await q("select branding from workspace where id=$1", a))[0]
      .branding,
    quotes: await q(
      `select id,number,client,currency,total,issued::text,due::text,invoice,
         review_id,decision,decided_at,respondent from quotes where tenant=$1 order by number desc`,
      a,
    ),
    schedules: await q(
      "select id,source,next_date::text,terms,cycle from schedules where tenant=$1 and active order by next_date",
      a,
    ),
    adjustments: await q(
      "select id,number,invoice,amount,kind,reason,created from adjustments where tenant=$1 order by number desc",
      a,
    ),
    invoices: await q(
      `select v.id,v.number,v.client,v.deal,v.items,v.tax,v.tax_label,v.discount,v.total,v.currency,v.issued::text,v.due::text,v.schedule,
 v.paid,v.credits,v.refunded,v.balance,v.refundable,v.days_late,l.link_id,l.expires as link_expires,
 (v.balance>0 and v.days_late>=0 and (r.reviewed is null or r.reviewed+7<=${today})) as remind
 from billing_ledger v left join reminder_reviews r on r.tenant=v.tenant and r.invoice=v.id
 left join invoice_links l on l.tenant=v.tenant and l.invoice=v.id
 where v.tenant=$1 order by v.issued desc,v.number desc`,
      a,
    ),
  };
}
