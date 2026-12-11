import "reflect-metadata";
import {
  billing,
  billingData,
  issueNext,
  fields,
  totals,
  reviewQuote,
} from "./billing";
import { customerInvoicePdf, documentPdf } from "./documents";
import { customerInvoice } from "./invoice-view";
import { readCrm, writeCrm } from "./crm";
import { NestFactory } from "@nestjs/core";
import {
  Controller,
  Module,
  Get,
  Post,
  Req,
  Res,
  Body,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
  HttpException,
} from "@nestjs/common";
import { Pool, types } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { databaseConfig } from "./database-config";
import { migrate } from "./migrations";
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { authorize, audit, manage, join, hash, Query } from "./team";
import { seed } from "./seed";
const env = process.env;
if (env.DATABASE_REQUIRE_TLS === "1" && !env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL for a TLS-enabled deployment");
}
types.setTypeParser(1082, (s) => s);
const pool = env.DATABASE_URL
  ? new Pool(
      databaseConfig(
        env.DATABASE_URL,
        env.DATABASE_CA_PEM,
        env.DATABASE_REQUIRE_TLS === "1",
      ),
    )
  : null;
if (!pool && !env.LOCAL_DB) throw Error("Set DATABASE_URL or LOCAL_DB");
const local = pool ? null : new PGlite(env.LOCAL_DB);

const q: Query = async (sql, args = []) =>
  (await (pool ? pool.query(sql, args) : local!.query(sql, args))).rows;
async function transaction(fn: (run: Query) => Promise<any>) {
  if (local)
    return local.transaction((tx) =>
      fn(async (s, a) => (await tx.query(s, a)).rows),
    );
  const c = await pool!.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(async (s, a) => (await c.query(s, a)).rows);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

const token = (req: any) =>
  hash(req.headers.cookie?.match(/(?:^|; *)forma=([a-f0-9]+)/)?.[1] || "");
const derive = promisify(scrypt);
const name = z.string().trim().min(1).max(120),
  email = z.string().trim().toLowerCase().email().max(254),
  id = z.string().uuid(),
  amount = z.number().int().positive().max(2_000_000_000);
const auth = z.object({
  email,
  password: z.string().min(12).max(128),
  name: name.optional(),
  code: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
const actions = z.discriminatedUnion("type", [
  z.object({ type: z.literal("client"), name, contact: name, email }),
  z.object({
    type: z.literal("deal"),
    client: id,
    title: name,
    amount,
    expected_close: z.iso.date().optional(),
  }),
  z.object({
    type: z.literal("stage"),
    previous: z
      .enum(["Lead", "Qualified", "Proposal", "Won", "Lost"])
      .optional(),
    id,
    stage: z.enum(["Lead", "Qualified", "Proposal", "Won", "Lost"]),
  }),
  z.object({
    type: z.literal("invoice"),
    deal: id.optional(),
    ...fields,
  }),
  z.object({ type: z.literal("payment"), invoice: id, id, amount }),
]);
async function user(req: any, run: Query = q, lock = false) {
  const [w] = await run(
    `select w.id,w.name,w.email,a.email as actor,a.role from workspace w join sessions s on w.id=s.tenant
 join accounts a on a.tenant=s.tenant and a.id=s.account_id where s.digest=$1 and s.expires>now()` +
      (lock ? " for share of a" : ""),
    [token(req)],
  );
  if (!w) throw new UnauthorizedException("Sign in to continue");
  return w;
}
const bad = (s: string): never => {
  throw new BadRequestException(s);
};
const limits = new Map<string, number>();
setInterval(() => limits.clear(), 60000).unref();
function sendPdf(res: any, result: { ref: string; bytes: Buffer }) {
  res.set("Content-Type", "application/pdf");
  res.set(
    "Content-Disposition",
    'attachment; filename="' + result.ref + '.pdf"',
  );
  res.send(result.bytes);
}
@Controller("api")
class Api {
  @Get("health") async health() {
    await q("select 1");
    return env.FORMA_RELEASE_DIGEST
      ? { ok: true, release: env.FORMA_RELEASE_DIGEST }
      : { ok: true };
  }
  @Post("session") async login(
    @Req() req: any,
    @Body() b: any,
    @Res({ passthrough: true }) res: any,
  ) {
    const count = (limits.get(req.ip) || 0) + 1;
    limits.set(req.ip, count);
    if (count > 30) throw new HttpException("Try again in a minute", 429);
    const parsed = auth.safeParse(b);
    if (!parsed.success)
      return bad("Use a valid email and at least 12 password characters");
    const { email, password, name, code } = parsed.data;
    if (code && name) return bad("Choose registration or invitation");
    const [existing] = await q(
      "select a.id,a.tenant,coalesce(a.password,w.password) as password from accounts a join workspace w on w.id=a.tenant where a.email=$1",
      [email],
    );
    const salt =
      existing?.password.split(".")[0] || randomBytes(16).toString("hex");
    const key = (await derive(password, salt, 64)) as Buffer;
    const encoded = salt + "." + key.toString("hex");
    const raw = randomBytes(32).toString("hex");
    await transaction(async (run) => {
      let account = existing;
      if (code) account = await join(run, code, email, encoded);
      else if (name) {
        if (existing) throw new ConflictException("Account already exists");
        const [workspace] = await run(
          "insert into workspace(name,email,password) values($1,$2,$3) on conflict do nothing returning id",
          [name, email, encoded],
        );
        if (!workspace) throw new ConflictException("Account already exists");
        [account] = await run(
          "insert into accounts(tenant,id,email,role) values($1,$1,$2,'Owner') on conflict do nothing returning id,tenant",
          [workspace.id, email],
        );
        if (!account) throw new ConflictException("Account already exists");
      } else if (
        !existing ||
        !timingSafeEqual(
          key,
          Buffer.from(existing.password.split(".")[1], "hex"),
        )
      )
        throw new UnauthorizedException("Invalid credentials");
      const [session] = await run(
        "insert into sessions(digest,tenant,account_id,expires) select $1,tenant,id,now()+interval '12 hours' from accounts where tenant=$2 and id=$3 returning tenant",
        [hash(raw), account.tenant, account.id],
      );
      if (!session) throw new UnauthorizedException("Account unavailable");
    });
    res.cookie("forma", raw, {
      httpOnly: true,
      sameSite: "strict",
      secure: env.INSECURE_LOCAL !== "1",
      maxAge: 43200000,
      path: "/",
    });
    return { ok: true };
  }
  @Post("logout") async logout(
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    await q("delete from sessions where digest=$1", [token(req)]);
    res.clearCookie("forma");
    return { ok: true };
  }
  @Post("team") async team(@Req() req: any, @Body() body: unknown) {
    return transaction(async (run) =>
      manage(run, await user(req, run, true), body),
    );
  }
  @Get("crm") async list(@Req() req: any) {
    return readCrm(q, await user(req), req.query);
  }
  @Post("crm") async crm(@Req() req: any, @Body() body: unknown) {
    return transaction(async (run) =>
      writeCrm(run, await user(req, run, true), body),
    );
  }
  @Post("billing") async changeBilling(@Req() req: any, @Body() body: unknown) {
    return transaction(async (run) =>
      billing(run, await user(req, run, true), body),
    );
  }
  @Post("quote-review") async review(@Body() body: unknown) {
    return transaction((run) => reviewQuote(run, body));
  }
  @Post("invoice-view") async viewInvoice(@Body() body: unknown) {
    return customerInvoice(q, body);
  }
  @Post("invoice-view/pdf") async downloadSharedInvoice(
    @Body() body: unknown,
    @Res() res: any,
  ) {
    const invoice = await customerInvoice(q, body);
    res.status(200);
    sendPdf(res, await customerInvoicePdf(invoice));
  }
  @Get("documents/:kind/:id") async download(@Req() req: any, @Res() res: any) {
    const result = await documentPdf(
      q,
      await user(req),
      req.params.kind,
      req.params.id,
    );
    sendPdf(res, result);
  }
  @Get("workspace") async data(@Req() req: any) {
    const w = await user(req),
      a = [w.id];
    return {
      workspace: w,
      reminders: (
        await q(
          "select count(*)::int as count from interactions where tenant=$1 and kind='Task' and completed is null and due <= (now() at time zone 'UTC')::date",
          a,
        )
      )[0].count,
      ...(w.role === "Owner"
        ? {
            members: await q(
              "select id,email,role from accounts where tenant=$1 order by (role='Owner') desc,email",
              a,
            ),
            invites: await q(
              "select id,email,role,expires from invitations where tenant=$1 and expires>now() order by expires desc",
              a,
            ),
            activity: await q(
              "select seq,actor,event,subject,detail,created from activity where tenant=$1 order by seq desc limit 100",
              a,
            ),
          }
        : {}),
      clients: await q(
        "select id,name,contact,email from clients where tenant=$1 order by created desc",
        a,
      ),
      deals: await q(
        "select id,client,title,stage,amount,expected_close::text from deals where tenant=$1 order by created desc",
        a,
      ),
      ...(await billingData(q, w.id)),
      payments: await q(
        "select id,invoice,amount,created from payments where tenant=$1 order by created desc",
        a,
      ),
    };
  }
  @Post("action") async action(@Req() req: any, @Body() body: any) {
    const parsed = actions.safeParse(body);
    if (!parsed.success) return bad("Check the fields, dates and amounts");
    const b = parsed.data;
    try {
      return await transaction(async (run) => {
        const w = await user(req, run, true),
          t = w.id;
        authorize(w, b.type);
        let rows: any[] = [];
        switch (b.type) {
          case "client":
            rows = await run(
              "insert into clients(tenant,name,contact,email) values($1,$2,$3,$4) returning id",
              [t, b.name, b.contact, b.email],
            );
            break;
          case "deal":
            rows = await run(
              "insert into deals(tenant,client,title,amount,stage,expected_close) values($1,$2,$3,$4,'Lead',$5) returning id",
              [t, b.client, b.title, b.amount, b.expected_close ?? null],
            );
            break;
          case "stage":
            await run(
              "select id from deals where tenant=$1 and id=$2 for update",
              [t, b.id],
            );
            if (
              (
                await run(
                  "select id from invoices where tenant=$1 and deal=$2",
                  [t, b.id],
                )
              ).length
            )
              return bad("Invoiced deals are locked");
            rows = await run(
              "update deals set stage=$3 where tenant=$1 and id=$2 and ($4::text is null or stage=$4) returning id",
              [t, b.id, b.stage, b.previous ?? null],
            );
            break;
          case "invoice": {
            if (
              b.deal &&
              !(
                await run(
                  "select id from deals where tenant=$1 and id=$2 and client=$3 and stage='Won' for update",
                  [t, b.deal, b.client],
                )
              ).length
            )
              return bad("Select a won deal for this customer");
            const { total } = totals(b);
            if (b.deal && b.currency !== "USD") return bad("Deals are in USD");
            rows = await run(
              "insert into invoices(tenant,client,deal,items,tax,total,due,currency,discount,tax_label) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id,number",
              [
                t,
                b.client,
                b.deal ?? null,
                JSON.stringify(b.items),
                b.tax,
                total,
                b.due,
                b.currency,
                b.discount,
                b.tax_label,
              ],
            );
            break;
          }
          case "payment": {
            const [inv] = await run(
              "select total,number,currency from invoices where tenant=$1 and id=$2 for update",
              [t, b.invoice],
            );
            if (!inv) return bad("Unknown invoice");
            const [prev] = await run(
              "select invoice,amount from payments where tenant=$1 and id=$2",
              [t, b.id],
            );
            if (prev && prev.invoice === b.invoice && prev.amount === b.amount)
              return { id: b.id };
            const [p] = await run(
              "select balance from billing_ledger where tenant=$1 and id=$2",
              [t, b.invoice],
            );
            if (b.amount > p.balance) return bad("Payment exceeds balance");
            rows = await run(
              "insert into payments(tenant,invoice,id,amount) values($1,$2,$3,$4) returning id",
              [t, b.invoice, b.id, b.amount],
            );
            rows[0].number = inv.number;
            rows[0].currency = inv.currency;
            break;
          }
        }
        if (!rows.length) return bad("Record unavailable");
        const event = {
          client: "Customer created",
          deal: "Deal created",
          stage: "Deal stage changed",
          invoice: "Invoice issued",
          payment: "Payment recorded",
        }[b.type];
        const detail =
          b.type === "client"
            ? b.name
            : b.type === "deal"
              ? b.title
              : b.type === "stage"
                ? b.stage
                : b.type === "invoice"
                  ? "INV-" + rows[0].number
                  : "INV-" +
                    rows[0].number +
                    " · " +
                    rows[0].currency +
                    " " +
                    (b.amount / 100).toFixed(2);
        await audit(run, w, event, rows[0].id, detail);
        return rows[0];
      });
    } catch (e: any) {
      if (e.code === "23505")
        throw new ConflictException("Duplicate email, invoice or payment");
      if (e.code === "23503") return bad("Record unavailable");
      throw e;
    }
  }
}
@Module({ controllers: [Api] })
class App {}
async function start() {
  await migrate(pool ?? local!);
  if (env.SEED_DEMO === "1") await transaction(seed);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const date = new Date().toISOString().slice(0, 10);
      for (let n = 0; n < 100; n++)
        if (!(await transaction((run) => issueNext(run, date)))) break;
    } catch (e) {
      console.error("Monthly billing run failed", e);
    } finally {
      running = false;
    }
  };
  await tick();
  setInterval(tick, 60000).unref();
  const app = await NestFactory.create(App);
  app.use((req: any, res: any, next: any) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && !req.is("application/json"))
      return res.sendStatus(415);
    next();
  });
  await app.listen(4000, env.API_HOST || "127.0.0.1");
}
start();
