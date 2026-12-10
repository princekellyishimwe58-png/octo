#!/usr/bin/env node
/**
 * npm run smoke [-- <url>]
 *
 * Checks the things that must be true on a deployed Octo, without needing a
 * login. It never sends a WhatsApp message: the send endpoints are called
 * without a session, so a healthy deployment refuses them.
 *
 * Defaults to the production URL; pass another one to test a preview:
 *   npm run smoke -- http://localhost:3100
 */

const base = (process.argv[2] || process.env.SMOKE_URL || "https://octo-black.vercel.app").replace(
  /\/$/,
  "",
);

let failures = 0;
let warnings = 0;

function pass(name, detail = "") {
  console.log(`  \x1b[32m✓\x1b[0m ${name}${detail ? ` — ${detail}` : ""}`);
}

function fail(name, detail = "") {
  failures += 1;
  console.log(`  \x1b[31m✖\x1b[0m ${name}${detail ? ` — ${detail}` : ""}`);
}

function warn(name, detail = "") {
  warnings += 1;
  console.log(`  \x1b[33m!\x1b[0m ${name}${detail ? ` — ${detail}` : ""}`);
}

async function request(path, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${base}${path}`, { ...init, signal: controller.signal });
    const text = await response.text();
    return { status: response.status, text };
  } finally {
    clearTimeout(timer);
  }
}

const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function main() {
  console.log(`\nOcto smoke test → ${base}\n`);

  // 1. The app itself.
  try {
    const home = await request("/");
    if (home.status === 200) pass("App loads", "200");
    else fail("App loads", `HTTP ${home.status}`);
  } catch (error) {
    fail("App loads", error.message);
  }

  // 2. Server-side WhatsApp configuration.
  let authConfigured = true;
  try {
    const health = await request("/api/whatsapp/health");
    const data = JSON.parse(health.text || "{}");
    if (health.status !== 200) {
      fail("Health endpoint", `HTTP ${health.status}`);
    } else {
      authConfigured = Boolean(data.authConfigured);
      if (!authConfigured) {
        warn("Demo mode", "no WorkOS keys, so there are no accounts to lock endpoints to");
      }
      if (data.databaseConfigured === false) {
        warn("No database", "DATABASE_URL is missing, so nothing is saved server-side");
      } else if (data.databaseReachable === false) {
        fail("Database unreachable", data.credentialsTableDetail ?? "check DATABASE_URL");
      } else if (data.schemaReady === false) {
        warn("Database has no tables", "run db/schema.sql in the Neon SQL editor");
      }
      const line = [
        `token ${data.tokenConfigured ? "set" : "MISSING"}`,
        `verify ${data.verifyTokenConfigured ? "set" : "MISSING"}`,
        `app secret ${data.appSecretConfigured ? "set" : "MISSING"}`,
        `fallback id ${data.phoneNumberId ?? "none"}`,
      ].join(", ");
      const ready = data.tokenConfigured && data.verifyTokenConfigured && data.appSecretConfigured;
      if (ready) pass("Server env vars", line);
      else warn("Server env vars incomplete", line);

      // Only shops that bring their own Meta app need sealing, so this is a
      // warning rather than a failure: the shared line still works without it.
      if (data.databaseConfigured && !data.secretKeyConfigured) {
        warn(
          "Sign-in and own Meta apps disabled",
          "set OCTO_SECRET_KEY (npm run secrets) — it signs you in and seals a shop's token",
        );
      }
    }
  } catch (error) {
    fail("Health endpoint", error.message);
  }

  // 3. The webhook handshake rejects a wrong verify token.
  try {
    const wrong = await request(
      "/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=definitely-wrong&hub.challenge=1",
    );
    if (wrong.status === 403) pass("Webhook rejects a wrong verify token");
    else fail("Webhook rejects a wrong verify token", `HTTP ${wrong.status}`);
  } catch (error) {
    fail("Webhook handshake", error.message);
  }

  // 4. The webhook refuses an unsigned payload (needs WHATSAPP_APP_SECRET).
  try {
    const forged = await request("/api/whatsapp/webhook", json({ entry: [] }));
    if (forged.status === 401) pass("Webhook rejects unsigned payloads");
    else if (forged.status === 200)
      warn("Webhook accepts unsigned payloads", "set WHATSAPP_APP_SECRET");
    else fail("Webhook signature check", `HTTP ${forged.status}`);
  } catch (error) {
    fail("Webhook signature check", error.message);
  }

  // 5. Every endpoint that can spend money must refuse an anonymous caller.
  const guarded = [
    ["/api/whatsapp/send", json({ to: "+254700000000", body: "smoke test" })],
    ["/api/whatsapp/test", json({ to: "+254700000000", businessName: "smoke" })],
    ["/api/whatsapp/verify", json({ phoneNumberId: "1433371373195279" })],
    ["/api/whatsapp/credentials", json({ token: "smoke-test-token-that-is-long-enough-to-pass-length-checks" })],
    ["/api/assistant/reply", json({ message: "hi", context: { businessName: "smoke", faqs: [] } })],
    ["/api/owner-alerts", json({ phone: null })],
    ["/api/workspace", { ...json({ workspace: { business: { id: "biz_smoke" } } }), method: "PUT" }],
    ["/api/cron/reminders", { method: "GET" }],
    ["/api/cron/daily-summary", { method: "GET" }],
  ];

  for (const [path, init] of guarded) {
    try {
      const response = await request(path, init);
      if (response.status === 401 || response.status === 403) pass(`${path} is locked`);
      else if (response.status === 503) warn(`${path} is locked but unconfigured`, response.text.slice(0, 120));
      else if (response.status === 400) warn(`${path} has no auth to check`, "demo mode");
      else if (response.status === 200 && !authConfigured) warn(`${path} is open in demo mode`);
      else fail(`${path} should refuse anonymous callers`, `HTTP ${response.status}`);
    } catch (error) {
      fail(`${path}`, error.message);
    }
  }

  console.log(
    `\n${failures === 0 ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"} — ${failures} failure(s), ${warnings} warning(s)\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
