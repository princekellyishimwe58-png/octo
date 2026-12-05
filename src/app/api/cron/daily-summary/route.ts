import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { authorizeCron } from "@/lib/cron-auth";
import { lineForBusiness } from "@/lib/whatsapp-server";
import { sendWhatsAppText } from "@/lib/whatsapp";
import type { Business } from "@/lib/types";
import { BUSINESS_TIME_ZONE } from "@/lib/utils";

/**
 * GET /api/cron/daily-summary — runs once each evening (see vercel.json).
 *
 * One short WhatsApp message per business that switched "Daily summary" on:
 * how many bookings today, how many customers wrote in, and how many chats are
 * waiting for a human. Quiet on purpose — an empty day still gets one line.
 */

const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;

/** The UTC instants that bound "today" in Kenya (no daylight saving). */
function todayInKenya(now = new Date()) {
  const local = new Date(now.getTime() + KENYA_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  const start = new Date(local.getTime() - KENYA_OFFSET_MS);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

export async function GET(request: Request) {
  const auth = authorizeCron(request);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ sent: 0, note: "Supabase not configured" });

  const { data: businesses, error } = await supabase
    .from("businesses")
    .select("*")
    .eq("notify_daily_summary", true)
    .not("notify_phone", "is", null);

  if (error) {
    // The column only exists after the one-line migration; say so plainly.
    console.error("Daily summary could not load businesses", error.message);
    return NextResponse.json(
      { sent: 0, note: "Could not read notify_phone. See the migration in WHATSAPP_SETUP.md." },
      { status: 500 },
    );
  }

  const { start, end } = todayInKenya();
  const dayLabel = start.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: BUSINESS_TIME_ZONE,
  });

  let sent = 0;
  let skipped = 0;

  for (const business of (businesses ?? []) as Business[]) {
    const line = await lineForBusiness(business);
    if (!line) {
      skipped += 1;
      continue;
    }

    const [bookings, confirmed, messages, waiting] = await Promise.all([
      supabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("business_id", business.id)
        .gte("starts_at", start.toISOString())
        .lt("starts_at", end.toISOString()),
      supabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("business_id", business.id)
        .eq("status", "confirmed")
        .gte("starts_at", start.toISOString())
        .lt("starts_at", end.toISOString()),
      supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("business_id", business.id)
        .eq("author", "customer")
        .gte("created_at", start.toISOString())
        .lt("created_at", end.toISOString()),
      supabase
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("business_id", business.id)
        .eq("needs_attention", true),
    ]);

    const bookingCount = bookings.count ?? 0;
    const confirmedCount = confirmed.count ?? 0;
    const messageCount = messages.count ?? 0;
    const waitingCount = waiting.count ?? 0;

    const body =
      `Octo daily wrap for ${business.name} — ${dayLabel}\n` +
      `• Bookings today: ${bookingCount} (${confirmedCount} confirmed)\n` +
      `• Customer messages: ${messageCount}\n` +
      `• Waiting for you: ${waitingCount}` +
      (waitingCount > 0 ? "\nOpen Conversations to take them over." : "");

    const result = await sendWhatsAppText(business.notify_phone ?? "", body, line);
    if (result.sent) sent += 1;
    else console.warn("Daily summary not sent", business.id, result.message);
  }

  return NextResponse.json({ sent, skipped });
}
