import { NextResponse } from "next/server";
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
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null,
    // Public app ID, used only to build links straight into the right Meta page.
    metaAppId: process.env.WHATSAPP_APP_ID?.trim() || null,
  });
}
