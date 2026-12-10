import type { PoolConfig } from "pg";

export function databaseConfig(
  connectionString: string,
  caPem?: string,
  requireTls = false,
): PoolConfig {
  if (!requireTls && !caPem) return { connectionString };
  if (!caPem?.trim())
    throw new Error("DATABASE_CA_PEM is required for verified database TLS");
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL");
  }
  // pg lets URL settings replace the explicit TLS object.
  for (const key of url.searchParams.keys()) {
    if (
      /^ssl/i.test(key) ||
      ["host", "hostaddr", "uselibpqcompat"].includes(key.toLowerCase())
    ) {
      throw new Error(
        "Configure database TLS through DATABASE_CA_PEM and put the endpoint in the URL hostname",
      );
    }
  }
  if (!url.hostname || !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must identify the PostgreSQL endpoint");
  }
  return {
    connectionString,
    ssl: { ca: caPem, rejectUnauthorized: true },
  };
}
