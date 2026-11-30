import { NextResponse } from "next/server";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { getSupabaseUser, supabaseAuthEnabled } from "@/lib/supabase/server";

/**
 * POST /api/whatsapp/send
 * Used for booking confirmations, reschedules and owner replies.
 * Without WhatsApp keys it reports `simulated: true` so the UI can stay honest.
 *
 * Only a signed-in owner may use this: an open endpoint here would let anyone
 * send messages from the business's number at the owner's expense.
 */
export async function POST(request: Request) {
  if (supabaseAuthEnabled() && !(await getSupabaseUser())) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  let body: { to?: string; body?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const to = (body.to ?? "").toString().slice(0, 30);
  const text = (body.body ?? "").toString().slice(0, 1000).trim();

  if (!to || !text) {
    return NextResponse.json({ error: "A number and a message are required." }, { status: 400 });
  }

  const result = await sendWhatsAppText(to, text);
  return NextResponse.json(result);
}
