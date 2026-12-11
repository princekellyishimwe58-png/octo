import { NextResponse } from "next/server";

/**
 * TEMPORARY diagnostic route — deleted after the Cloud API setup is verified.
 *
 * Gated by DIAG_KEY (a value this session generates), never by the app's own
 * secrets, so nothing sensitive is exposed and the token never leaves the
 * server. Returns only what Meta says about the account and its numbers.
 */

const VERSION = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";

async function graph(path: string, token: string) {
  const url = `https://graph.facebook.com/${VERSION}/${path}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key");
  const expected = process.env.DIAG_KEY;
  if (!expected || key !== expected) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) return NextResponse.json({ error: "no token in env" }, { status: 500 });

  const out: Record<string, unknown> = {
    phoneIdEnv: process.env.WHATSAPP_PHONE_NUMBER_ID ?? null,
    graphVersion: VERSION,
  };

  // 1. Who is this token, and which assets can it reach?
  out.debugToken = await graph(`debug_token?input_token=${encodeURIComponent(token)}`, token);
  out.me = await graph("me?fields=id,name", token);

  // 2. The number configured in env, in full.
  const id = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (id) {
    out.phone = await graph(
      `${id}?fields=id,display_phone_number,verified_name,platform_type,code_verification_status,name_status,quality_rating,account_mode,is_official_business_account,throughput`,
      token,
    );
  }

  // 3. Every number on every WABA the token can see.
  const debug = out.debugToken as { body?: { data?: { granular_scopes?: { scope?: string; target_ids?: string[] }[] } } };
  const wabaIds = new Set<string>();
  for (const scope of debug.body?.data?.granular_scopes ?? []) {
    if (scope.scope?.startsWith("whatsapp_business")) {
      for (const target of scope.target_ids ?? []) wabaIds.add(target);
    }
  }
  out.wabaIds = [...wabaIds];

  const numbers: unknown[] = [];
  for (const waba of wabaIds) {
    numbers.push({
      waba,
      result: await graph(
        `${waba}/phone_numbers?fields=id,display_phone_number,verified_name,platform_type,code_verification_status,name_status,quality_rating,account_mode&limit=50`,
        token,
      ),
    });
  }
  out.numbers = numbers;

  // 4. Can this line actually send right now? Meta's own wording, verbatim.
  if (id) {
    const response = await fetch(`https://graph.facebook.com/${VERSION}/${id}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "254110724035",
        type: "text",
        text: { preview_url: false, body: "Octo diagnostic send (ignore)" },
      }),
    });
    out.sendProbe = {
      status: response.status,
      body: await response.json().catch(() => ({})),
    };
  }

  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}
