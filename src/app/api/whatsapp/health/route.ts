import { NextResponse } from "next/server";

/**
 * GET /api/whatsapp/health
 *
 * Reports whether the *server* has what it needs to talk to WhatsApp, so the
 * app can say "the token is missing" instead of leaving the owner to read
 * Vercel logs. Nothing secret is returned — only whether each variable exists,
 * plus the phone number ID, which Meta itself sends to the public webhook.
 */
export async function GET() {
  return NextResponse.json({
    tokenConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
    verifyTokenConfigured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN),
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null,
  });
}
