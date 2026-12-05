import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { authorizeCron } from "@/lib/cron-auth";
import { lineForBusiness } from "@/lib/whatsapp-server";
import { sendWhatsAppText } from "@/lib/whatsapp";
import type { Business } from "@/lib/types";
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

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ sent: 0, note: "Supabase not configured" });

  // "Tomorrow" in the business's own time zone, so a 09:00 appointment is
  // matched on the right calendar day.
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  const { data: bookings } = await supabase
    .from("bookings")
    .select("*, businesses(*)")
    .gte("starts_at", start.toISOString())
    .lt("starts_at", end.toISOString())
    .eq("status", "confirmed")
    .is("reminder_sent_at", null);

  let sent = 0;
  let skipped = 0;

  for (const booking of bookings ?? []) {
    const business = (booking as { businesses?: Business | null }).businesses ?? null;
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
      await supabase
        .from("bookings")
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq("id", booking.id);
    }
  }

  return NextResponse.json({ sent, skipped });
}
