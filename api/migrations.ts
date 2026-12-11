import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import type { Query } from "./team";

const migrations = [
  ["001", "schema.sql"],
  ["002", "team.sql"],
  ["003", "crm.sql"],
  ["004", "billing.sql"],
  ["005", "quote-review.sql"],
  ["006", "invoice-links.sql"],
] as const;

async function applyPending(
  query: Query,
  execute: (sql: string) => Promise<unknown>,
) {
  await query(`CREATE TABLE IF NOT EXISTS forma_migrations (
    version text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const recorded = new Map(
    (await query("SELECT version, checksum FROM forma_migrations")).map(
      (row) => [row.version, row.checksum],
    ),
  );
  for (const [version, file] of migrations) {
    const sql = readFileSync("api/" + file, "utf8").replace(/\r\n/g, "\n");
    const checksum = createHash("sha256").update(sql).digest("hex");
    if (recorded.has(version)) {
      if (recorded.get(version) !== checksum) {
        throw new Error(
          `Migration ${version} (${file}) differs from the applied version`,
        );
      }
      continue;
    }
    await execute(sql);
    await query(
      "INSERT INTO forma_migrations(version, checksum) VALUES ($1, $2)",
      [version, checksum],
    );
  }
}

export async function migrate(db: Pool | PGlite) {
  if (db instanceof PGlite) {
    await db.transaction((tx) =>
      applyPending(
        async (sql, args) => (await tx.query(sql, args)).rows,
        (sql) => tx.exec(sql),
      ),
    );
    return;
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // All API replicas use the same transaction-scoped migration lock.
    await client.query("SELECT pg_advisory_xact_lock(1718579821, 1)");
    await applyPending(
      async (sql, args) => (await client.query(sql, args)).rows,
      (sql) => client.query(sql),
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
