import { NextResponse } from "next/server";
import { getDb, shortReason } from "@/lib/db";
import { countsFor, summaryBusinesses } from "@/lib/db/queries";
import { authorizeCron } from "@/lib/cron-auth";
import { lineForBusiness } from "@/lib/whatsapp-server";
import { sendWhatsAppText } from "@/lib/whatsapp";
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

  const db = getDb();
  if (!db) return NextResponse.json({ sent: 0, note: "DATABASE_URL not configured" });

  let businesses;
  try {
    businesses = await summaryBusinesses(db);
  } catch (error) {
    console.error("Daily summary could not load businesses:", shortReason(error));
    return NextResponse.json(
      { sent: 0, note: "Could not read businesses. Has db/schema.sql been run?" },
      { status: 500 },
    );
  }

  const { start, end } = todayInKenya();
  const from = start.toISOString();
  const to = end.toISOString();
  const dayLabel = start.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: BUSINESS_TIME_ZONE,
  });

  let sent = 0;
  let skipped = 0;

  for (const business of businesses) {
    const line = await lineForBusiness(business);
    if (!line) {
      skipped += 1;
      continue;
    }

    const counts = await countsFor(db, business.id, from, to);

    const body =
      `Octo daily wrap for ${business.name} — ${dayLabel}\n` +
      `• Bookings today: ${counts.bookings} (${counts.confirmed} confirmed)\n` +
      `• Customer messages: ${counts.messages}\n` +
      `• Waiting for you: ${counts.waiting}` +
      (counts.waiting > 0 ? "\nOpen Conversations to take them over." : "");

    const result = await sendWhatsAppText(business.notify_phone ?? "", body, line);
    if (result.sent) sent += 1;
    else console.warn("Daily summary not sent", business.id, result.message);
  }

  return NextResponse.json({ sent, skipped });
}
