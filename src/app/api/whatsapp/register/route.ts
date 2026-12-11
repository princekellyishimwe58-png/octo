import { NextResponse } from "next/server";
import { businessLine, registerPhoneNumber, type WhatsAppLine } from "@/lib/whatsapp";
import { businessForOwnerId, lineForBusiness } from "@/lib/whatsapp-server";
import { authConfigured } from "@/lib/auth";
import { getOwner } from "@/lib/session";
import { getDb } from "@/lib/db";
import { markLineActivated } from "@/lib/db/queries";

/**
 * POST /api/whatsapp/register
 *
 * Activates a number for the Cloud API. Meta has no dashboard button for this
 * step: `POST /{phone-number-id}/register` is the only way, and a number that
 * has never been registered accepts a valid ID and still refuses to send with
 * error 133010. The owner picks the six digits; they become the number's
 * two-step-verification PIN.
 *
 * Body: { phoneNumberId, pin }
 * Signed-in owners only. `phoneNumberId` is honoured before the business row
 * exists (that is exactly when onboarding needs it); afterwards the saved line
 * always wins, so one owner can never activate from another shop's number.
 */
export async function POST(request: Request) {
  let body: { phoneNumberId?: string; pin?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const requested = (body.phoneNumberId ?? "").toString().replace(/\D/g, "").slice(0, 40);
  const pin = (body.pin ?? "").toString().trim();

  if (requested.length < 6) {
    return NextResponse.json(
      { ok: false, message: "Paste the Meta phone number ID — the long number, not the phone number." },
      { status: 400 },
    );
  }
  if (!/^\d{6}$/.test(pin)) {
    return NextResponse.json(
      { ok: false, message: "Choose a 6-digit PIN. You'll need it again if the number is ever re-activated." },
      { status: 400 },
    );
  }

  let line: WhatsAppLine | null = null;
  let ownerId: string | null = null;

  if (authConfigured()) {
    const owner = await getOwner();
    if (!owner) {
      return NextResponse.json({ ok: false, message: "Please sign in again." }, { status: 401 });
    }
    ownerId = owner.id;
    const business = await businessForOwnerId(owner.id);
    line = business?.whatsapp_phone_id
      ? await lineForBusiness(business)
      : businessLine(requested);
  } else {
    // Demo install with no accounts: only the server's own line can be touched.
    line = businessLine(requested);
  }

  const result = await registerPhoneNumber(requested, pin, line);

  if (result.ok && ownerId) {
    const db = getDb();
    if (db) {
      // Best-effort: the activation already succeeded at Meta, and a failed
      // bookkeeping write must not turn a success into an error.
      await markLineActivated(db, ownerId, requested).catch(() => undefined);
    }
  }

  return NextResponse.json(result, {
    status: result.ok ? 200 : 422,
    headers: { "Cache-Control": "no-store" },
  });
}
