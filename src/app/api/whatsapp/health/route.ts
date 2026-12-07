import { NextResponse } from "next/server";
import { canStoreSecrets } from "@/lib/crypto";
import { supabaseAuthEnabled } from "@/lib/supabase/server";

/**
 * GET /api/whatsapp/health
 *
 * Reports whether the *server* has what it needs to talk to WhatsApp, so the
 * app can say "the token is missing" instead of leaving the owner to read
 * Vercel logs. Nothing secret is returned — only whether each variable exists,
 * plus the fallback phone number ID, which Meta itself sends to the public
 * webhook anyway.
 *
 * Per-business lines live in the database, not here; the checklist in Settings
 * compares them with what the owner saved.
 */

interface TableProbe {
  /** true = table exists, false = definitely missing, null = could not tell. */
  ready: boolean | null;
  /** A short reason an owner can act on. Never a row, never a key. */
  detail: string | null;
}

/**
 * Whether the whatsapp_credentials table exists yet.
 *
 * schema.sql has to be run by hand in the Supabase SQL editor, so this is the
 * one deploy step that can silently be forgotten. Asking now turns it into a
 * line in the checklist instead of a failure the owner meets when saving.
 */
async function probeCredentialsTable(): Promise<TableProbe> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return { ready: null, detail: "no service key" };

  // Asked over plain REST rather than the Supabase client, because the HTTP
  // status is what distinguishes "table not created" from "the key is wrong"
  // — and the owner needs different instructions for each.
  let response: Response;
  try {
    response = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/whatsapp_credentials?select=business_id&limit=1`,
      {
        headers: { apikey: key, authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      },
    );
  } catch (error) {
    console.warn("Could not reach Supabase to probe whatsapp_credentials:", error);
    // The URL is public and the message names the malformed part, so this is
    // safe to show; a truncated message beats "something went wrong".
    const cause = (error as { cause?: { code?: string; message?: string } })?.cause;
    const reason = [cause?.code ?? cause?.message, (error as Error)?.message]
      .filter(Boolean)
      .join(" ");
    return { ready: null, detail: `unreachable: ${reason.slice(0, 90)}` };
  }

  if (response.ok) return { ready: true, detail: null };

  const body = await response.text().catch(() => "");
  const code = body.match(/"code"\s*:\s*"([^"]+)"/)?.[1] ?? null;

  // PostgREST answers 404 with PGRST205 when the table is not in the schema cache.
  if (response.status === 404 || code === "PGRST205" || code === "42P01") {
    return { ready: false, detail: code ?? "table missing" };
  }

  console.warn("Could not probe whatsapp_credentials:", response.status, body.slice(0, 200));
  return { ready: null, detail: `HTTP ${response.status}${code ? ` ${code}` : ""}` };
}

export async function GET() {
  const table = await probeCredentialsTable();

  return NextResponse.json({
    // Without auth there is no owner to check, which is why a demo install must
    // not be given a real WhatsApp token.
    authConfigured: supabaseAuthEnabled(),
    // The project host only — enough to check by hand that it resolves, and it
    // is already shipped to every browser as NEXT_PUBLIC_SUPABASE_URL.
    supabaseHost: (() => {
      try {
        return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host || null;
      } catch {
        return null;
      }
    })(),
    tokenConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim()),
    verifyTokenConfigured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
    appSecretConfigured: Boolean(process.env.WHATSAPP_APP_SECRET?.trim()),
    // Without the service role key the webhook cannot save an incoming message,
    // so a customer would message you and nothing would appear in Octo.
    adminConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    // Needed only by shops that bring their own Meta app: without it a token
    // cannot be sealed, so nothing is ever stored rather than stored in clear.
    secretKeyConfigured: canStoreSecrets(),
    // Whether the table that holds a shop's own sealed token has been created.
    credentialsTableReady: table.ready,
    credentialsTableDetail: table.ready === true ? null : table.detail,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null,
    // Public app ID, used only to build links straight into the right Meta page.
    metaAppId: process.env.WHATSAPP_APP_ID?.trim() || null,
  });
}
