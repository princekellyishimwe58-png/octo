import { NextResponse } from "next/server";
import { envWhatsAppLine, sendWhatsAppText, type WhatsAppLine } from "@/lib/whatsapp";
import { businessForOwnerId, lineForBusiness } from "@/lib/whatsapp-server";
import { businessLine } from "@/lib/whatsapp";
import { authConfigured } from "@/lib/auth";
import { getOwner } from "@/lib/session";

/**
 * POST /api/whatsapp/test
 * Used by the "Test it" button at the end of onboarding.
 * Signed-in owners only — see the note in /api/whatsapp/send.
 *
 * Body: { to, businessName?, phoneNumberId? }
 * `phoneNumberId` is the ID the owner just checked with Meta during onboarding.
 * It is only honoured while their business has no line saved yet: afterwards the
 * saved line always wins, so one owner can never send from another shop's number.
 */
export async function POST(request: Request) {
  let body: { to?: string; businessName?: string; phoneNumberId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  let line: WhatsAppLine | null | undefined;

  if (authConfigured()) {
    const owner = await getOwner();
    if (!owner) {
      return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    }
    // Prefer the line saved in Settings; fall back to the env line.
    const business = await businessForOwnerId(owner.id);
    // A saved line wins, including the shop's own token if they brought one.
    line = business?.whatsapp_phone_id ? await lineForBusiness(business) : undefined;

    // Onboarding runs before the business row exists, so accept the ID the owner
    // just verified with Meta — but never override a line that is already saved.
    const requested = (body.phoneNumberId ?? "").toString().replace(/\D/g, "").slice(0, 40);
    if (!line && requested) line = businessLine(requested) ?? undefined;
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
