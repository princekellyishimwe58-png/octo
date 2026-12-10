import { NextResponse } from "next/server";
import { getDb, shortReason } from "@/lib/db";
import { confirmedBookingsBetween, markReminderSent } from "@/lib/db/queries";
import { authorizeCron } from "@/lib/cron-auth";
import { businessByIdId, lineForBusiness } from "@/lib/whatsapp-server";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { BUSINESS_TIME_ZONE } from "@/lib/utils";

/**
 * GET /api/cron/reminders — run once a day (see vercel.json).
 *
 * Sends tomorrow's confirmed bookings a friendly reminder on WhatsApp, so the
 * owner never has to chase anyone. Each reminder leaves from the business that
 * owns the booking, so several shops can share one deployment.
 */
export async function GET(request: Request) {
  const auth = authorizeCron(request);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });

  const db = getDb();
  if (!db) return NextResponse.json({ sent: 0, note: "DATABASE_URL not configured" });

  // "Tomorrow" in the business's own time zone, so a 09:00 appointment is
  // matched on the right calendar day.
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  let bookings;
  try {
    bookings = await confirmedBookingsBetween(db, start.toISOString(), end.toISOString());
  } catch (error) {
    console.error("Reminders could not read bookings:", shortReason(error));
    return NextResponse.json({ sent: 0, note: "Could not read bookings" }, { status: 500 });
  }

  let sent = 0;
  let skipped = 0;

  for (const booking of bookings) {
    const business = await businessByIdId(booking.business_id);
    const line = await lineForBusiness(business);
    if (!line) {
      skipped += 1;
      continue;
    }

    const when = new Date(booking.starts_at).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: BUSINESS_TIME_ZONE,
    });
    const businessName = business?.name ?? "us";
    const result = await sendWhatsAppText(
      booking.customer_phone,
      `Hi ${booking.customer_name.split(" ")[0]}, a reminder about your ${booking.service_name} tomorrow at ${when} with ${businessName}. Reply here if you need to change it.`,
      line,
    );
    if (result.sent) {
      sent += 1;
      await markReminderSent(db, booking.id);
    }
  }

  return NextResponse.json({ sent, skipped });
}
