import { NextResponse } from "next/server";
import { sendWhatsAppText, type WhatsAppLine } from "@/lib/whatsapp";
import { lineForOwner } from "@/lib/whatsapp-server";
import { getSupabaseUser, supabaseAuthEnabled } from "@/lib/supabase/server";

/**
 * POST /api/whatsapp/send
 * Used for booking confirmations, reschedules and owner replies.
 * Without WhatsApp keys it reports `simulated: true` so the UI can stay honest.
 *
 * Only a signed-in owner may use this: an open endpoint here would let anyone
 * send messages from the business's number at the owner's expense. The line is
 * resolved on the server from the caller's own business, so a request can never
 * pick someone else's number.
 */
export async function POST(request: Request) {
  // undefined = no business to ask, so the env fallback line is used.
  let line: WhatsAppLine | null | undefined;

  if (supabaseAuthEnabled()) {
    const user = await getSupabaseUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    }
    const resolved = await lineForOwner(user.id);
    if (resolved.business && !resolved.business.whatsapp_connected) {
      return NextResponse.json({
        sent: false,
        message: "WhatsApp is switched off for this business. Turn it on in Settings.",
      });
    }
    line = resolved.line;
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

  const result = await sendWhatsAppText(to, text, line);
  return NextResponse.json(result);
}
