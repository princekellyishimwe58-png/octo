import { neon } from "@neondatabase/serverless";

/**
 * The one database connection.
 *
 * Octo talks to Neon Postgres over HTTP, which works from Vercel's serverless
 * functions without a connection pool to babysit. `DATABASE_URL` is server-only:
 * the browser never sees it and never talks to Postgres directly — every read
 * and write goes through a route handler that scopes the query to the signed-in
 * owner.
 *
 * `Sql` is a tagged template function, so queries read as SQL:
 *
 *   const db = getDb();
 *   const rows = await db!`select * from businesses where owner_id = ${ownerId}`;
 *
 * Values interpolated this way are always sent as bound parameters, never
 * spliced into the string, so an id or a message body cannot inject SQL.
 */
export type Sql = <T = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<T[]>;

let client: Sql | null = null;
let clientUrl: string | null = null;

export function databaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim();
  return url ? url : null;
}

/** False on a demo install: no database, so data stays in the browser. */
export function databaseConfigured(): boolean {
  return databaseUrl() !== null;
}

/** The host only — enough to spot a dead project without leaking the password. */
export function databaseHost(): string | null {
  const url = databaseUrl();
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** The pooled client, or null in demo mode. Safe to call on every request. */
export function getDb(): Sql | null {
  const url = databaseUrl();
  if (!url) return null;
  if (!client || clientUrl !== url) {
    client = neon(url) as unknown as Sql;
    clientUrl = url;
  }
  return client;
}

/** Postgres' SQLSTATE for "relation does not exist" (the table was not created). */
export function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
}

export function isMissingTable(error: unknown): boolean {
  const code = errorCode(error);
  // 42P01 = undefined_table. Some drivers only put it in the message.
  return code === "42P01" || /relation .* does not exist/i.test(String(error));
}

/**
 * A short, safe reason a person can act on. Never a row, never a key: only the
 * SQLSTATE and a trimmed message, which for a refused connection is a host name
 * the browser already knows.
 */
export function shortReason(error: unknown): string {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  const cause = (error as { cause?: { code?: string; message?: string } } | null)?.cause;
  const parts = [code ?? cause?.code, message || cause?.message].filter(Boolean);
  return (parts.join(" ") || "unknown error").replace(/\s+/g, " ").slice(0, 110);
}
