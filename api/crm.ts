import { BadRequestException, ConflictException } from "@nestjs/common";
import { z } from "zod";
import { audit, authorize, Query } from "./team";
type Actor = Parameters<typeof authorize>[0];
const id = z.string().uuid();
const body = z.string().trim().min(1).max(2000);
const command = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("interaction"),
    client: id,
    kind: z.enum(["Note", "Call", "Meeting", "Email"]),
    body,
  }),
  z.object({ type: z.literal("task"), client: id, body, due: z.iso.date() }),
  z.object({ type: z.literal("complete"), id, done: z.boolean() }),
  z.object({ type: z.literal("schedule"), id, date: z.iso.date().nullable() }),
]);
export async function writeCrm(q: Query, w: Actor, input: unknown) {
  authorize(w, "crm");
  const parsed = command.safeParse(input);
  if (!parsed.success)
    throw new BadRequestException("Check the customer, text and date");
  const b = parsed.data;
  let row, event;
  if (b.type === "complete") {
    [row] = await q(
      `update interactions set completed=case when $3::boolean then now() else null end
 where tenant=$1 and id=$2 and kind='Task' and (completed is null)=$3 returning id,client`,
      [w.id, b.id, b.done],
    );
    event = b.done ? "Task completed" : "Task reopened";
  } else if (b.type === "schedule") {
    [row] = await q(
      "update deals set expected_close=$3 where tenant=$1 and id=$2 and stage in ('Lead','Qualified','Proposal') returning id,client",
      [w.id, b.id, b.date],
    );
    event = "Expected close changed";
  } else {
    const kind = b.type === "task" ? "Task" : b.kind;
    [row] = await q(
      `insert into interactions(tenant,client,actor,kind,body,due)
 select tenant,id,$3,$4,$5,$6 from clients where tenant=$1 and id=$2 returning id,client`,
      [w.id, b.client, w.actor, kind, b.body, b.type === "task" ? b.due : null],
    );
    event = kind === "Task" ? "Task scheduled" : kind + " logged";
  }
  if (!row)
    throw new ConflictException(
      "Record unavailable or already changed. Refresh and retry.",
    );
  const [c] = await q("select name from clients where tenant=$1 and id=$2", [
    w.id,
    row.client,
  ]);
  await audit(q, w, event, row.id, c.name);
  return row;
}
const params = z
  .object({
    view: z.enum(["customers", "tasks", "history"]),
    client: id.optional(),
    search: z.string().trim().max(200).default(""),
    stage: z
      .enum(["All", "Lead", "Qualified", "Proposal", "Won", "Lost"])
      .default("All"),
    status: z
      .enum(["All", "Open", "Due today", "Overdue", "Upcoming", "Completed"])
      .default("All"),
    page: z.coerce.number().int().positive().max(1000000).default(1),
    size: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();
const today = "(now() at time zone 'UTC')::date";
export async function readCrm(q: Query, w: Actor, input: unknown) {
  const parsed = params.safeParse(input);
  if (!parsed.success) throw new BadRequestException("Invalid filters or page");
  const { view, client, stage, status, search, page, size } = parsed.data;
  if (view === "history" && !client)
    throw new BadRequestException("Choose a customer");
  const values: any[] = [w.id, search];
  const bind = (value: any) => {
    values.push(value);
    return "$" + values.length;
  };
  const conditions = ["c.tenant=$1"];
  const directory = view === "customers";
  const text = directory
    ? "concat_ws(' ',c.name,c.email,c.contact)"
    : "concat_ws(' ',c.name,i.body,i.kind,i.actor)";
  conditions.push(`strpos(lower(${text}),lower($2::text))>0`);
  if (client) conditions.push("c.id=" + bind(client));
  if (stage !== "All")
    conditions.push(
      "exists(select 1 from deals d where d.tenant=c.tenant and d.client=c.id and d.stage=" +
        bind(stage) +
        ")",
    );
  const state = {
    All: "true",
    Open: "i.completed is null",
    "Due today": `i.completed is null and i.due=${today}`,
    Overdue: `i.completed is null and i.due<${today}`,
    Upcoming: `i.completed is null and i.due>${today}`,
    Completed: "i.completed is not null",
  }[status];
  if (view === "tasks" || status !== "All") {
    const predicate = "i.kind='Task' and " + state;
    conditions.push(
      directory
        ? "exists(select 1 from interactions i where i.tenant=c.tenant and i.client=c.id and " +
            predicate +
            ")"
        : predicate,
    );
  }
  const from =
    " from clients c " +
    (directory
      ? ""
      : "join interactions i on i.tenant=c.tenant and i.client=c.id ") +
    "where " +
    conditions.join(" and ");
  const columns = directory
    ? `c.id,c.name,c.contact,c.email,(select min(due)::text from interactions i where i.tenant=c.tenant and i.client=c.id and i.kind='Task' and i.completed is null) as next`
    : "i.id,i.client,c.name,i.kind,i.actor,i.body,i.due::text,i.completed,i.created";
  const order = directory
    ? "c.created desc,c.id"
    : view === "history"
      ? "i.created desc,i.id"
      : "i.completed nulls first,i.due,i.id";
  const [count] = await q("select count(*)::int as total" + from, values);
  const current = Math.min(page, Math.max(1, Math.ceil(count.total / size)));
  const rows = await q(
    "select " +
      columns +
      from +
      " order by " +
      order +
      " limit " +
      bind(size) +
      " offset " +
      bind((current - 1) * size),
    values,
  );
  return { rows, total: count.total, page: current, size };
}
