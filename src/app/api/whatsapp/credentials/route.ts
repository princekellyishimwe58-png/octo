import { NextResponse } from "next/server";
import { canStoreSecrets, sealSecret } from "@/lib/crypto";
import { getSupabaseAdmin, getSupabaseUser, supabaseAuthEnabled } from "@/lib/supabase/server";
import { businessForOwner } from "@/lib/whatsapp-server";

/**
 * /api/whatsapp/credentials
 *
 * A shop that brings its own Meta app needs its own access token. The browser
 * sends it once; the server checks it against Meta, seals it with AES-256-GCM
 * and stores only the ciphertext in a table no browser can read.
 *
 * The token itself is never echoed back — GET only reports whether one exists —
 * so a stolen session cannot harvest a customer's Meta credentials.
 *
 * Requires OCTO_SECRET_KEY on the server: without it nothing is stored, and the
 * shop keeps using the shared app.
 */

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";

async function ownerBusiness() {
  if (!supabaseAuthEnabled()) {
    return { error: NextResponse.json({ error: "Sign-in is not configured." }, { status: 400 }) };
  }
  const user = await getSupabaseUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Please sign in again." }, { status: 401 }) };
  }
  const business = await businessForOwner(user.id);
  if (!business) {
    return { error: NextResponse.json({ error: "No business found for this account." }, { status: 404 }) };
  }
  return { business };
}

export async function GET() {
  // A demo install has no accounts and no database, so there is nothing to
  // report and nothing worth logging as an error — answer plainly.
  if (!supabaseAuthEnabled() || !getSupabaseAdmin()) {
    return NextResponse.json({ available: false, hasOwnToken: false, canStore: canStoreSecrets() });
  }

  const { error, business } = await ownerBusiness();
  if (error) return error;

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ hasOwnToken: false, canStore: false });

  const { data, error: readError } = await supabase
    .from("whatsapp_credentials")
    .select("business_id")
    .eq("business_id", business!.id)
    .maybeSingle();

  if (readError && !/does not exist|schema cache/i.test(readError.message)) {
    console.warn("Could not read the credentials table:", readError.message);
  }

  return NextResponse.json({
    available: true,
    hasOwnToken: Boolean(data),
    canStore: canStoreSecrets(),
    // Kept in the response so the UI can explain a 400 honestly.
    tableReady: !readError,
  });
}

export async function POST(request: Request) {
  const { error, business } = await ownerBusiness();
  if (error) return error;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "The server has no database key." }, { status: 503 });
  }
  if (!canStoreSecrets()) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Add OCTO_SECRET_KEY in Vercel (run `npm run secrets` to generate one), redeploy, then try again — a token is never stored unencrypted.",
      },
      { status: 400 },
    );
  }
  if (!business!.whatsapp_phone_id) {
    return NextResponse.json(
      { ok: false, message: "Save this shop's Meta phone number ID first, above." },
      { status: 400 },
    );
  }

  let body: { token?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const token = (body.token ?? "").toString().trim();
  if (token.length < 40 || token.length > 2000 || /\s/.test(token)) {
    return NextResponse.json(
      { ok: false, message: "That doesn't look like a Meta access token. Copy the whole string." },
      { status: 400 },
    );
  }

  // Prove the token can read this shop's own number before storing it.
  let checked = "Meta couldn't confirm the token, so nothing was saved.";
  try {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${business!.whatsapp_phone_id}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) },
    );
    const data = (await response.json().catch(() => ({}))) as {
      display_phone_number?: string;
      error?: { message?: string };
    };
    if (!response.ok) {
      return NextResponse.json(
        {
          ok: false,
          message: `Meta rejected that token${data.error?.message ? ` (${data.error.message})` : ""}. Nothing was saved.`,
        },
        { status: 400 },
      );
    }
    checked = `Meta confirms this token can send from ${data.display_phone_number ?? "your number"}.`;
  } catch {
    return NextResponse.json(
      { ok: false, message: "Couldn't reach Meta to check the token. Nothing was saved." },
      { status: 400 },
    );
  }

  const sealed = sealSecret(token);
  if (!sealed) {
    return NextResponse.json({ ok: false, message: "Could not encrypt the token." }, { status: 500 });
  }

  const { error: saveError } = await supabase.from("whatsapp_credentials").upsert(
    {
      business_id: business!.id,
      token_cipher: sealed,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "business_id" },
  );

  if (saveError) {
    const migration = /does not exist|schema cache/i.test(saveError.message);
    console.error("Could not save a shop's own token", saveError.message);
    return NextResponse.json(
      {
        ok: false,
        message: migration
          ? "Run the whatsapp_credentials part of supabase/schema.sql in Supabase, then try again."
          : "Couldn't save the token. Try again.",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, message: checked, hasOwnToken: true });
}

export async function DELETE() {
  const { error, business } = await ownerBusiness();
  if (error) return error;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "The server has no database key." }, { status: 503 });
  }

  const { error: deleteError } = await supabase
    .from("whatsapp_credentials")
    .delete()
    .eq("business_id", business!.id);

  if (deleteError) {
    console.error("Could not remove a shop's own token", deleteError.message);
    return NextResponse.json({ ok: false, message: "Couldn't remove it. Try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, hasOwnToken: false });
}
