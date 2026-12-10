import { NextResponse } from "next/server";
import { canStoreSecrets, sealSecret } from "@/lib/crypto";
import { authConfigured } from "@/lib/auth";
import { getOwner } from "@/lib/session";
import { databaseConfigured, getDb, isMissingTable, type Sql } from "@/lib/db";
import { businessForOwner, deleteSealedToken, getSealedToken, putSealedToken } from "@/lib/db/queries";
import type { Business } from "@/lib/types";

/**
 * /api/whatsapp/credentials
 *
 * A shop that brings its own Meta app needs its own access token. The browser
 * sends it once; the server checks it against Meta, seals it with AES-256-GCM
 * and stores only the ciphertext.
 *
 * The token itself is never echoed back — GET only reports whether one exists —
 * so a stolen session cannot harvest a customer's Meta credentials.
 *
 * Requires OCTO_SECRET_KEY on the server: without it nothing is stored, and the
 * shop keeps using the shared app.
 */

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";

type OwnerBusiness =
  | { error: NextResponse; business?: undefined; db?: undefined }
  | { error?: undefined; business: Business; db: Sql };

async function ownerBusiness(): Promise<OwnerBusiness> {
  if (!authConfigured()) {
    return { error: NextResponse.json({ error: "Sign-in is not configured." }, { status: 400 }) };
  }
  const owner = await getOwner();
  if (!owner) {
    return { error: NextResponse.json({ error: "Please sign in again." }, { status: 401 }) };
  }
  const db = getDb();
  if (!db) {
    return { error: NextResponse.json({ error: "The server has no database configured." }, { status: 503 }) };
  }
  const business = await businessForOwner(db, owner.id);
  if (!business) {
    return { error: NextResponse.json({ error: "No business found for this account." }, { status: 404 }) };
  }
  return { business, db };
}

export async function GET() {
  // A demo install has no accounts and no database, so there is nothing to
  // report and nothing worth logging as an error — answer plainly.
  if (!authConfigured() || !databaseConfigured()) {
    return NextResponse.json({ available: false, hasOwnToken: false, canStore: canStoreSecrets() });
  }

  const resolved = await ownerBusiness();
  if (resolved.error) return resolved.error;

  let hasOwnToken = false;
  let tableReady = true;
  try {
    hasOwnToken = Boolean(await getSealedToken(resolved.db!, resolved.business!.id));
  } catch (error) {
    if (isMissingTable(error)) tableReady = false;
    else console.warn("Could not read the credentials table:", error);
  }

  return NextResponse.json({
    available: true,
    hasOwnToken,
    canStore: canStoreSecrets(),
    // Kept in the response so the UI can explain a 400 honestly.
    tableReady,
  });
}

export async function POST(request: Request) {
  const resolved = await ownerBusiness();
  if (resolved.error) return resolved.error;
  const { business, db } = resolved;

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

  try {
    await putSealedToken(db!, business!.id, sealed);
  } catch (error) {
    console.error("Could not save a shop's own token:", error);
    return NextResponse.json(
      {
        ok: false,
        message: isMissingTable(error)
          ? "The database has no whatsapp_credentials table yet. Run db/schema.sql in the Neon SQL editor, then try again."
          : "Couldn't save the token. Try again.",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, message: checked, hasOwnToken: true });
}

export async function DELETE() {
  const resolved = await ownerBusiness();
  if (resolved.error) return resolved.error;

  try {
    await deleteSealedToken(resolved.db!, resolved.business!.id);
  } catch (error) {
    console.error("Could not remove a shop's own token:", error);
    return NextResponse.json({ ok: false, message: "Couldn't remove it. Try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, hasOwnToken: false });
}
