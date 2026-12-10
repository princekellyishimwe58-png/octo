import { NextResponse } from "next/server";
import { endSession } from "@/lib/session";

/**
 * POST /api/auth/sign-out
 *
 * Clears the session cookie. The assistant keeps running on the server: signing
 * out of the dashboard does not disconnect WhatsApp.
 */
export async function POST() {
  await endSession();
  return NextResponse.json({ ok: true });
}
