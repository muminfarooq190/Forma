import { NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { totals } from "./billing";
import { hash, Query } from "./team";

const link = z.strictObject({ code: z.string().regex(/^[a-f0-9]{64}$/) });

export async function customerInvoice(q: Query, body: unknown) {
  const parsed = link.safeParse(body);
  const unavailable = "This invoice link is unavailable or has expired";
  if (!parsed.success) throw new NotFoundException(unavailable);

  // The link, ledger and history must all reflect the same database snapshot.
  // Select public fields explicitly so that adjustment notes and account details stay private.
  const [record] = await q(
    `select v.number,v.issued::text,v.due::text,v.currency,v.items,v.tax,v.tax_label,
       v.discount,v.total,v.paid,v.credits,v.refunded,v.balance,v.refundable,v.days_late,
       c.name as customer,coalesce(w.branding->>'name',w.name) as business,
       w.branding->>'color' as color,w.branding->>'footer' as footer,
       coalesce((
         select jsonb_agg(entry order by entry.created desc,entry.kind,entry.number)
         from (
           select 'Payment'::text as kind,p.amount,p.created,null::int as number
           from payments p where p.tenant=v.tenant and p.invoice=v.id
           union all
           select a.kind,a.amount,a.created,case when a.kind='Credit' then a.number end
           from adjustments a where a.tenant=v.tenant and a.invoice=v.id
         ) entry
       ),'[]'::jsonb) as history
     from invoice_links l
     join billing_ledger v on v.tenant=l.tenant and v.id=l.invoice
     join clients c on c.tenant=v.tenant and c.id=v.client
     join workspace w on w.id=v.tenant
     where l.digest=$1 and l.expires>now()`,
    [hash(parsed.data.code)],
  );
  if (!record) throw new NotFoundException(unavailable);
  return { ...record, amounts: totals(record) };
}
