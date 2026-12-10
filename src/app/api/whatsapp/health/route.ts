import { NextResponse } from "next/server";
import { canStoreSecrets } from "@/lib/crypto";
import { appOrigin, authConfigured, redirectUri, workosConfigured } from "@/lib/auth";
import { databaseConfigured, databaseHost, getDb, shortReason } from "@/lib/db";
import { probeSchema } from "@/lib/db/queries";

/**
 * GET /api/whatsapp/health
 *
 * Reports whether the *server* has what it needs to talk to WhatsApp, so the
 * app can say "the token is missing" instead of leaving the owner to read
 * Vercel logs. Nothing secret is returned — only whether each variable exists,
 * whether the tables exist, and the fallback phone number ID, which Meta itself
 * sends to the public webhook anyway.
 */

interface Probe {
  /** true = connected, false = definitely unreachable, null = not configured. */
  reachable: boolean | null;
  businesses: boolean | null;
  credentials: boolean | null;
  detail: string | null;
}

async function probeDatabase(): Promise<Probe> {
  if (!databaseConfigured()) {
    return {
      reachable: null,
      businesses: null,
      credentials: null,
      detail: "DATABASE_URL is not set",
    };
  }

  const db = getDb();
  if (!db) {
    return { reachable: null, businesses: null, credentials: null, detail: "no database client" };
  }

  try {
    // `to_regclass` answers instead of throwing, so a missing table is a fact
    // rather than a failed request.
    const schema = await probeSchema(db);
    return { reachable: true, businesses: schema.businesses, credentials: schema.credentials, detail: null };
  } catch (error) {
    console.warn("Could not reach the database:", shortReason(error));
    return {
      reachable: false,
      businesses: null,
      credentials: null,
      // A host name is already public; the password never is.
      detail: shortReason(error),
    };
  }
}

export async function GET(request: Request) {
  const probe = await probeDatabase();

  return NextResponse.json({
    // Without auth there is no owner to check, which is why a demo install must
    // not be given a real WhatsApp token.
    authConfigured: authConfigured(),
    workosConfigured: workosConfigured(),
    // The exact URL WorkOS must be told about, so it can be checked by eye.
    signInCallback: redirectUri(appOrigin(request)),
    databaseConfigured: databaseConfigured(),
    // The host only — it is what the connection string already names.
    databaseHost: databaseHost(),
    databaseReachable: probe.reachable,
    schemaReady: probe.businesses,
    credentialsTableReady: probe.credentials,
    credentialsTableDetail: probe.credentials === false ? probe.detail ?? "table missing" : probe.detail,
    tokenConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim()),
    verifyTokenConfigured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
    appSecretConfigured: Boolean(process.env.WHATSAPP_APP_SECRET?.trim()),
    // Needed only by shops that bring their own Meta app: without it a token
    // cannot be sealed, so nothing is ever stored rather than stored in clear.
    secretKeyConfigured: canStoreSecrets(),
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null,
    // Public app ID, used only to build links straight into the right Meta page.
    metaAppId: process.env.WHATSAPP_APP_ID?.trim() || null,
  });
}
