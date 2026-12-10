import { BadRequestException, ConflictException } from "@nestjs/common";
import { z } from "zod";
import { audit, authorize, Query } from "./team";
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
export function totals(b: z.infer<typeof document>) {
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
    case "convert": {
      const [quote] = await q(
        `select id from quotes where tenant=$1 and id=$2 and invoice is null and due>=${today} for update`,
        [t, b.id],
      );
      if (!quote)
        throw new ConflictException(
          "Quote expired, unavailable or already converted",
        );
      [row] = await q(
        "insert into invoices(tenant,client,items,currency,tax,tax_label,discount,total,due) select tenant,client,items,currency,tax,tax_label,discount,total,$3 from quotes where tenant=$1 and id=$2 returning id,number",
        [t, b.id, b.due],
      );
      await q("update quotes set invoice=$3 where tenant=$1 and id=$2", [
        t,
        b.id,
        row.id,
      ]);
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
      "select id,number,client,currency,total,issued::text,due::text,invoice from quotes where tenant=$1 order by number desc",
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
 v.paid,v.credits,v.refunded,v.balance,v.refundable,v.days_late,
 (v.balance>0 and v.days_late>=0 and (r.reviewed is null or r.reviewed+7<=${today})) as remind
 from billing_ledger v left join reminder_reviews r on r.tenant=v.tenant and r.invoice=v.id where v.tenant=$1 order by v.issued desc,v.number desc`,
      a,
    ),
  };
}
