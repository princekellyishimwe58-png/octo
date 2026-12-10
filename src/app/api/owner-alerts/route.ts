import { NextResponse } from "next/server";
import { authConfigured } from "@/lib/auth";
import { getOwner } from "@/lib/session";
import { databaseConfigured, getDb, isMissingTable } from "@/lib/db";
import { setOwnerPhone } from "@/lib/db/queries";

/**
 * POST /api/owner-alerts
 *
 * Saves the owner's personal WhatsApp number — the one that receives "new
 * booking" and "a customer needs you" pings.
 *
 * It lives in its own endpoint instead of the workspace autosave so that a
 * database created before `notify_phone` existed keeps saving every other
 * change normally, and so the number is never saved for the wrong business.
 */

const MIGRATION = "alter table businesses add column if not exists notify_phone text;";

export async function POST(request: Request) {
  let body: { phone?: string | null };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const raw = (body.phone ?? "").toString().trim().slice(0, 30);
  const phone = raw ? raw.replace(/[^\d+]/g, "") : null;
  if (phone && phone.replace(/\D/g, "").length < 9) {
    return NextResponse.json(
      { ok: false, message: "That number doesn't look complete. Use the country code, e.g. +254 712 345 678." },
      { status: 400 },
    );
  }

  // Demo build: the browser keeps the number in localStorage.
  if (!authConfigured() || !databaseConfigured()) {
    return NextResponse.json({ ok: true, phone, demo: true });
  }

  const owner = await getOwner();
  if (!owner) {
    return NextResponse.json({ ok: false, message: "Please sign in again." }, { status: 401 });
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json(
      { ok: false, message: "The server has no database configured (DATABASE_URL)." },
      { status: 503 },
    );
  }

  try {
    // Scoped to the signed-in owner, so nobody can write to another business.
    await setOwnerPhone(db, owner.id, phone);
  } catch (error) {
    console.error("Could not save the alert number:", error);
    if (isMissingTable(error)) {
      return NextResponse.json(
        {
          ok: false,
          message: "The database has no tables yet. Run db/schema.sql in the Neon SQL editor, then press Save again.",
        },
        { status: 409 },
      );
    }
    if (/notify_phone|column .* does not exist/i.test(String(error))) {
      return NextResponse.json(
        {
          ok: false,
          message: `Your database is missing one column. Run this once in Neon → SQL Editor, then press Save again:\n${MIGRATION}`,
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { ok: false, message: "We couldn't save that. Please try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, phone });
}
