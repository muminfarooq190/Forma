import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
export type Query = (sql: string, args?: any[]) => Promise<any[]>;
type Actor = { id: string; actor: string; role: string };
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const roles = z.enum(["Viewer", "Sales", "Finance"]);
const id = z.string().uuid();
const command = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("invite"),
    email: z.string().trim().toLowerCase().email().max(254),
    role: roles,
  }),
  z.object({ type: z.literal("revoke"), id }),
  z.object({ type: z.literal("remove"), id }),
  z.object({ type: z.literal("role"), id, role: roles }),
]);
export function authorize(w: Actor, action: string) {
  const permitted: Record<string, string[]> = {
    Sales: ["client", "deal", "stage", "crm"],
    Finance: ["invoice", "payment", "billing"],
  };
  if (w.role !== "Owner" && !permitted[w.role]?.includes(action))
    throw new ForbiddenException("Your role does not allow this action");
}
export async function audit(
  q: Query,
  w: Actor,
  event: string,
  subject: string,
  detail: string,
) {
  await q(
    "insert into activity(tenant,actor,event,subject,detail) values($1,$2,$3,$4,$5)",
    [w.id, w.actor, event, subject, detail],
  );
}
export async function manage(q: Query, w: Actor, body: unknown) {
  authorize(w, "team");
  const parsed = command.safeParse(body);
  if (!parsed.success) throw new BadRequestException("Invalid team request");
  const b = parsed.data;
  if (b.type === "invite") {
    if ((await q("select 1 from accounts where email=$1", [b.email])).length)
      throw new ConflictException("Email already in use");
    const code = randomBytes(32).toString("hex");
    const [row] = await q(
      `insert into invitations(tenant,email,role,digest) values($1,$2,$3,$4)
 on conflict(tenant,email) do update set role=excluded.role,digest=excluded.digest,expires=excluded.expires,id=excluded.id returning id`,
      [w.id, b.email, b.role, hash(code)],
    );
    await audit(q, w, "Invitation created", row.id, b.email + " · " + b.role);
    return { code };
  }
  const [row] =
    b.type === "revoke"
      ? await q(
          "delete from invitations where tenant=$1 and id=$2 returning email",
          [w.id, b.id],
        )
      : b.type === "remove"
        ? await q(
            "delete from accounts where tenant=$1 and id=$2 and role<>'Owner' returning email",
            [w.id, b.id],
          )
        : await q(
            "update accounts set role=$3 where tenant=$1 and id=$2 and role<>'Owner' returning email",
            [w.id, b.id, b.role],
          );
  if (!row) throw new BadRequestException("Entry unavailable");
  await audit(
    q,
    w,
    {
      role: "Role changed",
      remove: "Member removed",
      revoke: "Invitation revoked",
    }[b.type],
    b.id,
    row.email + (b.type === "role" ? " · " + b.role : ""),
  );
  return { ok: true };
}
export async function join(
  q: Query,
  code: string,
  email: string,
  password: string,
) {
  const [invite] = await q(
    "delete from invitations where digest=$1 and email=$2 and expires>now() returning tenant,role",
    [hash(code), email],
  );
  if (!invite) throw new BadRequestException("Invalid or expired invitation");
  const [account] = await q(
    "insert into accounts(tenant,email,role,password) values($1,$2,$3,$4) on conflict do nothing returning id,tenant",
    [invite.tenant, email, invite.role, password],
  );
  if (!account) throw new ConflictException("Email already in use");
  await audit(
    q,
    { id: account.tenant, actor: email, role: invite.role },
    "Member joined",
    account.id,
    invite.role,
  );
  return account;
}
