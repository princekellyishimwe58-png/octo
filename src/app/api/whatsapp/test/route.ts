import { NextResponse } from "next/server";
import { envWhatsAppLine, sendWhatsAppText, type WhatsAppLine } from "@/lib/whatsapp";
import { businessForOwner } from "@/lib/whatsapp-server";
import { businessLine } from "@/lib/whatsapp";
import { getSupabaseUser, supabaseAuthEnabled } from "@/lib/supabase/server";

/**
 * POST /api/whatsapp/test
 * Used by the "Test it" button at the end of onboarding.
 * Signed-in owners only — see the note in /api/whatsapp/send.
 */
export async function POST(request: Request) {
  let line: WhatsAppLine | null | undefined;

  if (supabaseAuthEnabled()) {
    const user = await getSupabaseUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    }
    // Prefer the line saved in Settings; fall back to the env line.
    const business = await businessForOwner(user.id);
    line = businessLine(business?.whatsapp_phone_id) ?? undefined;
  }

  let body: { to?: string; businessName?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const to = (body.to ?? "").toString().slice(0, 30);
  const businessName = (body.businessName ?? "your business").toString().slice(0, 80);

  if (to.replace(/\D/g, "").length < 9) {
    return NextResponse.json(
      { sent: false, message: "Enter the WhatsApp number customers use." },
      { status: 400 },
    );
  }

  if (!(line ?? envWhatsAppLine())) {
    return NextResponse.json({
      sent: false,
      simulated: true,
      message: "WhatsApp isn't connected yet.",
    });
  }

  const result = await sendWhatsAppText(
    to,
    `Hi! This is the Octo assistant for ${businessName} 👋 Reply with a question and I'll answer it.`,
    line,
  );

  return NextResponse.json(result);
}
