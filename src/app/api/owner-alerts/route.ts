import { NextResponse } from "next/server";
import { getSupabaseAdmin, getSupabaseUser, supabaseAuthEnabled } from "@/lib/supabase/server";

/**
 * POST /api/owner-alerts
 *
 * Saves the owner's personal WhatsApp number — the one that receives "new
 * booking" and "a customer needs you" pings.
 *
 * It lives in its own endpoint instead of the workspace autosave so that a
 * database created before `notify_phone` existed keeps saving every other
 * change normally. The response tells the owner the one-line migration when
 * the column is missing.
 */

const MIGRATION = "alter table public.businesses add column if not exists notify_phone text;";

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
  if (!supabaseAuthEnabled()) {
    return NextResponse.json({ ok: true, phone, demo: true });
  }

  const user = await getSupabaseUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "Please sign in again." }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, message: "The server has no database key (SUPABASE_SERVICE_ROLE_KEY)." },
      { status: 503 },
    );
  }

  // Scoped to the signed-in owner, so nobody can write to another business.
  const { error } = await supabase
    .from("businesses")
    .update({ notify_phone: phone })
    .eq("owner_id", user.id);

  if (error) {
    console.error("Could not save the alert number", error.message);
    if (/notify_phone|column .* does not exist/i.test(error.message)) {
      return NextResponse.json(
        {
          ok: false,
          message: `Your database is missing one column. Run this once in Supabase → SQL Editor, then press Save again:\n${MIGRATION}`,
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
