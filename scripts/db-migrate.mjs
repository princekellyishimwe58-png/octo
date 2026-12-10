#!/usr/bin/env node
/**
 * npm run db:migrate
 *
 * Applies db/schema.sql to the Neon database in DATABASE_URL, then proves the
 * tables are there by asking Postgres about them.
 *
 * It reads .env.local (or .env) itself so it works without exporting anything.
 * It never prints the connection string or its password — only ✓/✖ lines — and
 * the schema is idempotent, so running it twice is safe.
 */

import { readFile } from "node:fs/promises";
import { neon } from "@neondatabase/serverless";

const ok = "\x1b[32m✓\x1b[0m";
const bad = "\x1b[31m✖\x1b[0m";

async function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 1) continue;
      const name = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[name]) process.env[name] = value;
    }
  }
}

/** Statements only: comments removed, split on semicolons. */
function statements(sqlText) {
  return sqlText
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function main() {
  await loadEnv();

  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error(
      `\n  ${bad} DATABASE_URL is not set.\n` +
        `  Link a Neon project first (neon init), or add DATABASE_URL to .env.local.\n`,
    );
    process.exit(1);
  }

  const sql = neon(url);
  const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");

  console.log("\nOcto — applying db/schema.sql to Neon\n");

  try {
    await sql`select 1`;
  } catch (error) {
    console.error(`\n  ${bad} Could not connect to the database: ${error.message}\n`);
    process.exit(1);
  }
  console.log(`  ${ok} connected`);

  const parts = statements(schema);
  for (const statement of parts) {
    try {
      await sql.query(statement);
    } catch (error) {
      console.error(`\n  ${bad} A statement failed: ${error.message}`);
      console.error(`  ${statement.split("\n")[0]} …\n`);
      process.exit(1);
    }
  }
  console.log(`  ${ok} ${parts.length} statements applied (safe to re-run)`);

  const [{ businesses, credentials, conversations, messages, bookings }] = await sql`
    select to_regclass('public.businesses')::text as businesses,
           to_regclass('public.whatsapp_credentials')::text as credentials,
           to_regclass('public.conversations')::text as conversations,
           to_regclass('public.messages')::text as messages,
           to_regclass('public.bookings')::text as bookings`;

  const tables = { businesses, credentials, conversations, messages, bookings };
  let missing = 0;
  for (const [name, present] of Object.entries(tables)) {
    if (present) console.log(`  ${ok} ${name}`);
    else {
      missing += 1;
      console.log(`  ${bad} ${name}`);
    }
  }

  if (missing) {
    console.error(`\n  ${bad} ${missing} table(s) missing after the schema ran.\n`);
    process.exit(1);
  }

  console.log(`\n\x1b[32mDatabase ready.\x1b[0m Next: \x1b[1mnpm run db:check\x1b[0m (offline proof of the queries)\n`);
}

main().catch((error) => {
  console.error(`\n  ${bad} ${error.message}\n`);
  process.exit(1);
});
