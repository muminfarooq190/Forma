import { scryptSync } from "node:crypto";
export async function seed(q: (s: string, a?: any[]) => Promise<any[]>) {
  const [w] = await q(
    "insert into workspace(name,email,password) values('Studio North','demo@forma.test',$1) on conflict do nothing returning id",
    ["sample." + scryptSync("forma-demo-2026", "sample", 64).toString("hex")],
  );
  if (!w) return;
  await q(
    "insert into accounts(tenant,id,email,role) values($1,$1,'demo@forma.test','Owner')",
    [w.id],
  );
  const companies = [
    "Linear",
    "Vercel",
    "Figma",
    "Notion",
    "Stripe",
    "Framer",
    "Loom",
    "Raycast",
  ];
  const ids = [];
  for (const [i, n] of companies.entries()) {
    const [c] = await q(
      "insert into clients(tenant,name,contact,email) values($1,$2,$3,$4) returning id",
      [
        w.id,
        n,
        [
          "Sam Rivera",
          "Owen Cole",
          "Ava Brooks",
          "Lea Lee",
          "Mark Woods",
          "Emma Park",
          "Theo Ross",
          "Kai Chen",
        ][i],
        "finance@" + n.toLowerCase() + ".example",
      ],
    );
    ids.push(c.id);
    await q(
      "insert into deals(tenant,client,title,amount,stage) values($1,$2,$3,$4,$5)",
      [
        w.id,
        c.id,
        [
          "Product strategy",
          "Cloud migration",
          "Design system",
          "Annual support",
          "Growth plan",
          "Web development",
          "Brand strategy",
          "Platform audit",
        ][i],
        [8500, 13500, 9200, 6400, 5200, 7800, 4200, 10400][i] * 100,
        ["Lead", "Qualified", "Proposal", "Won"][i % 4],
      ],
    );
  }
  for (let i = 35; i >= 0; i--) {
    const value =
      [4800, 3250, 6400, 2500, 5200, 3800][i % 6] * (10 + ((i * 13) % 9)) * 10;
    const [inv] = await q(
      "insert into invoices(tenant,client,items,tax,total,issued,due) values($1,$2,$3,0,$4,current_date-$5::int,current_date-$5::int+14) returning id",
      [
        w.id,
        ids[i % 8],
        JSON.stringify([
          {
            description: ["Design services", "Implementation", "Consulting"][
              i % 3
            ],
            qty: 1,
            rate: value,
          },
        ]),
        value,
        i * 5,
      ],
    );
    if (i % 4 !== 1)
      await q(
        "insert into payments values($1,$2,gen_random_uuid(),$3,now()-$4::int*interval '1 day')",
        [w.id, inv.id, i % 7 === 2 ? value / 2 : value, Math.max(i * 5 - 2, 0)],
      );
  }
}
