import { NextResponse } from "next/server";
import { databaseConfigured, errorCode, getDb, isMissingTable, shortReason } from "@/lib/db";
import { loadWorkspace, saveWorkspace } from "@/lib/db/queries";
import { getOwner } from "@/lib/session";
import type { Workspace } from "@/lib/types";

/**
 * /api/workspace — read and write one owner's whole workspace.
 *
 * This is the only way the browser reaches the database. Every statement inside
 * is scoped to the owner in the signed cookie, so a request can never name a
 * business it does not own.
 */

const NO_SCHEMA =
  "The database has no tables yet. Run db/schema.sql in the Neon SQL editor, then reload.";

export async function GET() {
  if (!databaseConfigured()) {
    return NextResponse.json({ demo: true, workspace: null }, { headers: { "Cache-Control": "no-store" } });
  }

  const owner = await getOwner();
  if (!owner) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const db = getDb();
  if (!db) return NextResponse.json({ demo: true, workspace: null });

  try {
    const workspace = await loadWorkspace(db, owner.id);
    return NextResponse.json(
      { demo: false, email: owner.email, workspace },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (isMissingTable(error)) {
      console.error("Workspace read failed: schema not installed.", shortReason(error));
      return NextResponse.json({ error: NO_SCHEMA }, { status: 503 });
    }
    console.error("Workspace read failed:", shortReason(error));
    return NextResponse.json(
      { error: "We could not reach the database. Please refresh in a moment." },
      { status: 503 },
    );
  }
}

export async function PUT(request: Request) {
  if (!databaseConfigured()) {
    return NextResponse.json({ demo: true, saved: false });
  }

  const owner = await getOwner();
  if (!owner) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  let body: { workspace?: Workspace };
  try {
    body = (await request.json()) as { workspace?: Workspace };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const workspace = body.workspace;
  if (!workspace?.business || typeof workspace.business.id !== "string") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const db = getDb();
  if (!db) return NextResponse.json({ demo: true, saved: false });

  try {
    const saved = await saveWorkspace(db, owner.id, workspace);
    return NextResponse.json({ saved: true, workspace: saved });
  } catch (error) {
    if (isMissingTable(error)) {
      console.error("Workspace save failed: schema not installed.", shortReason(error));
      return NextResponse.json({ error: NO_SCHEMA }, { status: 503 });
    }
    // Two owners cannot both claim the same WhatsApp line.
    if (errorCode(error) === "23505") {
      return NextResponse.json(
        {
          error:
            "That WhatsApp phone number ID is already connected to another business. Check the ID in Settings.",
        },
        { status: 409 },
      );
    }
    console.error("Workspace save failed:", shortReason(error));
    return NextResponse.json(
      { error: "We could not save your changes. Please try again." },
      { status: 503 },
    );
  }
}
