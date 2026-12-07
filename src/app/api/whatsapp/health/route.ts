import { NextResponse } from "next/server";
import { canStoreSecrets } from "@/lib/crypto";
import { getSupabaseAdmin, supabaseAuthEnabled } from "@/lib/supabase/server";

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
  const supabase = getSupabaseAdmin();
  if (!supabase) return { ready: null, detail: "no service key" };

  const { error } = await supabase.from("whatsapp_credentials").select("business_id").limit(1);
  if (!error) return { ready: true, detail: null };

  const message = error.message ?? "";
  if (/does not exist|schema cache|find the table|relation/i.test(message)) {
    return { ready: false, detail: error.code ?? "missing table" };
  }

  // Anything else is a network or permission problem: not proof the table is
  // gone, so say so instead of sending the owner to run SQL for nothing.
  console.warn("Could not probe whatsapp_credentials:", error.code, message);
  return { ready: null, detail: error.code ?? "query failed" };
}

export async function GET() {
  const table = await probeCredentialsTable();

  return NextResponse.json({
    // Without auth there is no owner to check, which is why a demo install must
    // not be given a real WhatsApp token.
    authConfigured: supabaseAuthEnabled(),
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
