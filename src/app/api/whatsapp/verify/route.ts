import { NextResponse } from "next/server";
import { verifyPhoneNumberId } from "@/lib/whatsapp";

/**
 * POST /api/whatsapp/verify
 *
 * Used by Settings → WhatsApp → "Check with Meta". It only reads from Meta; it
 * never saves anything, so a wrong ID can be caught before it breaks the
 * webhook. The access token stays on the server.
 */
export async function POST(request: Request) {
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
