#!/usr/bin/env node
/**
 * npm run setup [-- <url>]
 *
 * The one thing to run when WhatsApp "doesn't work": it asks the deployed app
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
  console.log(`  ${done ? ok : bad} ${name.padEnd(28)} ${detail}`);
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

section("Step 1 — the server (Vercel)");
row(data.tokenConfigured, "WhatsApp access token", "WHATSAPP_ACCESS_TOKEN");
row(data.phoneNumberId, "Phone number ID", data.phoneNumberId ?? "WHATSAPP_PHONE_NUMBER_ID");
row(data.verifyTokenConfigured, "Webhook verify token", "WHATSAPP_VERIFY_TOKEN");
row(data.appSecretConfigured, "App secret", "WHATSAPP_APP_SECRET");
row(data.adminConfigured, "Supabase service key", "SUPABASE_SERVICE_ROLE_KEY");
row(data.authConfigured, "Supabase URL + anon key", "NEXT_PUBLIC_SUPABASE_URL, ..._ANON_KEY");
row(
  data.secretKeyConfigured,
  "Token-encryption key",
  data.secretKeyConfigured ? "OCTO_SECRET_KEY" : "OCTO_SECRET_KEY — run: npm run secrets",
);

section("Step 2 — the database (Supabase)");
if (data.credentialsTableReady === true) {
  row(true, "whatsapp_credentials table", "created");
} else if (data.credentialsTableReady === false) {
  row(false, "whatsapp_credentials table", "run the whatsapp_credentials block in schema.sql");
} else if (data.credentialsTableReady === null) {
  const why = data.credentialsTableDetail ? ` (${data.credentialsTableDetail})` : "";
  console.log(`  ${dim(`? whatsapp_credentials table     cannot tell${why} — check Vercel logs`)}`);
} else {
  console.log(`  ${dim("? whatsapp_credentials table     not reported — deploy the newest code")}`);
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
