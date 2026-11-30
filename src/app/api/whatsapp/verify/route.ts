import { NextResponse } from "next/server";
import { verifyPhoneNumberId } from "@/lib/whatsapp";
import { getSupabaseUser, supabaseAuthEnabled } from "@/lib/supabase/server";

/**
 * POST /api/whatsapp/verify
 *
 * Used by Settings → WhatsApp → "Check with Meta". It only reads from Meta; it
 * never saves anything, so a wrong ID can be caught before it breaks the
 * webhook. The access token stays on the server.
 *
 * Signed-in owners only: otherwise this is an open window into our Meta app for
 * anyone who finds the URL.
 */
export async function POST(request: Request) {
  if (supabaseAuthEnabled() && !(await getSupabaseUser())) {
    return NextResponse.json({ ok: false, message: "Please sign in again." }, { status: 401 });
  }

  let body: { phoneNumberId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const phoneNumberId = (body.phoneNumberId ?? "").toString().slice(0, 40);
  const result = await verifyPhoneNumberId(phoneNumberId);
  return NextResponse.json(result);
}
