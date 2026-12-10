#!/usr/bin/env node
/**
 * npm run setup [-- <url>]
 *
 * The one thing to run when something "doesn't work": it asks the deployed app
 * what it has, and prints a short list of what is still missing and who has to
 * do it. No login, no message, nothing secret — the health endpoint only ever
 * answers yes/no.
 *
 * Defaults to production; pass another URL to check a preview:
 *   npm run setup -- http://localhost:3100
 */

const base = (process.argv[2] || process.env.SMOKE_URL || "https://octo-black.vercel.app").replace(
  /\/$/,
  "",
);

const ok = "\x1b[32m✓\x1b[0m";
const bad = "\x1b[31m✖\x1b[0m";
const dim = (text) => `\x1b[2m${text}\x1b[0m`;

let missing = 0;

function row(done, name, detail) {
  if (!done) missing += 1;
  console.log(`  ${done ? ok : bad} ${name.padEnd(26)} ${detail}`);
}

function section(title) {
  console.log(`\n${title}`);
}

async function health() {
  const response = await fetch(`${base}/api/whatsapp/health`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`health endpoint answered HTTP ${response.status}`);
  return response.json();
}

const line = "─".repeat(64);
console.log(`\n${line}\n  Octo — what is still missing\n  ${base}\n${line}`);

let data;
try {
  data = await health();
} catch (error) {
  console.log(`\n  ${bad} Could not reach ${base}/api/whatsapp/health — ${error.message}\n`);
  process.exit(1);
}

// ---------------------------------------------------------------- the database
section("Step 1 — the database (Neon)");
if (!data.databaseConfigured) {
  row(false, "DATABASE_URL", "Neon → Connect → copy the pooled connection string");
  console.log(`\n  \x1b[1mThis one comes first.\x1b[0m Without a database nothing is saved and nobody`);
  console.log(`  can sign in. Follow Step 1 in START-HERE.md, then run this again.\n`);
} else if (data.databaseReachable === false) {
  row(
    false,
    "Neon database",
    `${data.databaseHost ?? "the host"} could not be reached${data.credentialsTableDetail ? ` (${data.credentialsTableDetail})` : ""}`,
  );
  console.log(`\n  The connection string in Vercel does not work. Copy it again from`);
  console.log(`  Neon → Connect (the "Pooled connection" one) and redeploy.\n`);
} else if (data.databaseReachable === null) {
  console.log(`  ${dim("? cannot tell — deploy the newest code, then run this again")}`);
} else {
  row(true, "DATABASE_URL", data.databaseHost ?? "set");
  if (data.schemaReady === false) {
    row(false, "database tables", "run db/schema.sql in the Neon SQL editor");
  } else if (data.schemaReady === null) {
    console.log(`  ${dim("? database tables             not reported")}`);
  } else {
    row(true, "database tables", "created");
  }
  if (data.credentialsTableReady === false) {
    row(false, "whatsapp_credentials", "run db/schema.sql in the Neon SQL editor");
  }
}

// ------------------------------------------------------------------- the server
section("Step 2 — the server (Vercel)");
row(data.tokenConfigured, "WhatsApp access token", "WHATSAPP_ACCESS_TOKEN");
row(data.phoneNumberId, "Phone number ID", data.phoneNumberId ?? "WHATSAPP_PHONE_NUMBER_ID");
row(data.verifyTokenConfigured, "Webhook verify token", "WHATSAPP_VERIFY_TOKEN");
row(data.appSecretConfigured, "App secret", "WHATSAPP_APP_SECRET");
row(
  data.secretKeyConfigured,
  "Server key",
  data.secretKeyConfigured
    ? "OCTO_SECRET_KEY (signs you in, seals shop tokens)"
    : "OCTO_SECRET_KEY — run: npm run secrets",
);

// ------------------------------------------------------------------- sign-in
section("Step 3 — sign-in (WorkOS)");
row(data.workosConfigured, "WorkOS client + API key", "WORKOS_CLIENT_ID, WORKOS_API_KEY");
if (data.authConfigured) {
  console.log(`  ${ok} ${"sign-in is ready".padEnd(26)} ${data.signInCallback}`);
  console.log(`  ${dim(`   That exact URL must be in WorkOS → Redirects.`)}`);
} else if (data.workosConfigured) {
  console.log(`  ${dim("? the WorkOS keys are set but the server key is missing, so no cookie can be signed")}`);
}

if (missing === 0) {
  console.log(`\n${line}\n  \x1b[32mEverything on the server is set.\x1b[0m`);
  console.log(`  If customers still get no reply, it is Meta's side: the app must be`);
  console.log(`  switched to \x1b[1mLive\x1b[0m (Meta → App settings → Basic) and the webhook`);
  console.log(`  must be subscribed to the "messages" field.`);
} else {
  console.log(`\n${line}\n  \x1b[31m${missing} thing(s) still missing.\x1b[0m`);
  console.log(`  Open START-HERE.md and follow the step that matches the ${bad} lines above.`);
}

console.log(`\n  Secrets can be generated locally with:  npm run secrets`);
console.log(`  Full check of the deployment:           npm run smoke\n`);
