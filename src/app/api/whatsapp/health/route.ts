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

/**
 * Whether the whatsapp_credentials table exists yet.
 *
 * schema.sql has to be run by hand in the Supabase SQL editor, so this is the
 * one deploy step that can silently be forgotten. Asking now turns it into a
 * line in the checklist instead of a failure the owner meets when saving.
 * null means "could not tell" — no service role key, so no way to look.
 */
async function credentialsTableReady(): Promise<boolean | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const { error } = await supabase
    .from("whatsapp_credentials")
    .select("business_id", { head: true, count: "exact" })
    .limit(1);

  if (!error) return true;
  if (/does not exist|schema cache|not find the table/i.test(error.message)) return false;
  // Any other error (network, permissions) is not proof either way.
  return null;
}

export async function GET() {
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
    credentialsTableReady: await credentialsTableReady(),
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null,
    // Public app ID, used only to build links straight into the right Meta page.
    metaAppId: process.env.WHATSAPP_APP_ID?.trim() || null,
  });
}
