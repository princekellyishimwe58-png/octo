import { NextResponse } from "next/server";
import { authConfigured } from "@/lib/auth";
import { getOwner } from "@/lib/session";

/**
 * POST /api/whatsapp/subscribe
 *
 * Two different subscriptions have to exist before a customer message reaches
 * Octo, and Meta's dashboard only shows one of them clearly:
 *
 *   1. the app's webhook (callback URL + `messages` field) — configured on the
 *      server, once, for the whole app;
 *   2. the WhatsApp Business Account's subscription to this app
 *      (`POST /{waba-id}/subscribed_apps`) — per account, and the step people
 *      miss. Without it Meta receives the message and forwards it nowhere.
 *
 * Body: { wabaId }
 * Signed-in owners only. The id is a plain number from Meta → WhatsApp → API
 * Setup (the "WhatsApp Business Account ID" line), never a secret.
 */

const VERSION = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";

export async function POST(request: Request) {
  if (authConfigured() && !(await getOwner())) {
    return NextResponse.json({ ok: false, message: "Please sign in again." }, { status: 401 });
  }

  let body: { wabaId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const wabaId = (body.wabaId ?? "").toString().replace(/\D/g, "").slice(0, 40);
  if (wabaId.length < 6) {
    return NextResponse.json(
      { ok: false, message: "That doesn't look like a WhatsApp Business Account ID." },
      { status: 400 },
    );
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token) {
    return NextResponse.json(
      { ok: false, message: "The server has no WhatsApp access token yet." },
      { status: 500 },
    );
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${VERSION}/${wabaId}/subscribed_apps`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { code?: number; message?: string };
    };

    if (response.ok && data.success !== false) {
      return NextResponse.json({
        ok: true,
        message: "Meta will now deliver this account's messages to Octo.",
      });
    }

    const detail = data.error?.message ?? "";
    console.error("WhatsApp subscribe failed", response.status, detail.slice(0, 200));

    if (/does not have permission|\(#10\)/i.test(detail)) {
      return NextResponse.json({
        ok: false,
        message:
          "Meta refused: this app isn't allowed to manage that account. Check the ID in Meta → WhatsApp → API Setup, and make sure the token's system user is assigned to that WhatsApp account.",
      });
    }
    if (/does not exist|cannot be found|unknown path/i.test(detail)) {
      return NextResponse.json({
        ok: false,
        message: "That account ID doesn't exist on this Meta app. Copy the WhatsApp Business Account ID from API Setup.",
      });
    }

    return NextResponse.json({
      ok: false,
      message: `Meta didn't subscribe that account${detail ? ` (${detail})` : ""}. Try once more.`,
    });
  } catch (error) {
    console.error("WhatsApp subscribe error", error);
    return NextResponse.json(
      { ok: false, message: "Couldn't reach Meta. Check the connection and try again." },
      { status: 502 },
    );
  }
}
