import { NextResponse } from "next/server";
import { registerPhoneNumber, sendWhatsAppText } from "@/lib/whatsapp";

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

  out.me = await graph("me?fields=id,name", token);
  out.meBusinesses = await graph("me/businesses?fields=id,name,verification_status&limit=50", token);
  out.ownedWabas = await graph(
    "me/owned_whatsapp_business_accounts?fields=id,name,account_review_status,currency,timezone_id&limit=50",
    token,
  );
  out.clientWabas = await graph(
    "me/client_whatsapp_business_accounts?fields=id,name,account_review_status&limit=50",
    token,
  );

  // Put every number we can reach in one list: env line + every WABA visible.
  const wabaIds = new Set<string>();
  const collect = (result: unknown) => {
    const rows = (result as { body?: { data?: { id?: string }[] } })?.body?.data ?? [];
    for (const row of rows) if (row.id) wabaIds.add(row.id);
  };
  collect(out.ownedWabas);
  collect(out.clientWabas);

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
  out.wabaIds = [...wabaIds];
  out.numbers = numbers;

  // 4. Which parent/relationship fields does the phone-number node accept? If
  //    one of them names the WhatsApp account, the number can be added and
  //    registered without the owner hunting for a WABA id in the dashboard.
  const id = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (id) {
    const probes: Record<string, unknown> = {};
    for (const field of [
      "waba_id",
      "whatsapp_business_account",
      "business_id",
      "status",
      "is_on_biz_app",
      "is_pin_enabled",
      "platform_type",
      "quality_rating",
      "throughput",
      "certificate",
      "webhook_configuration",
    ]) {
      probes[field] = await graph(`${id}?fields=${field}`, token);
    }
    probes.edge = await graph(`${id}/whatsapp_business_account`, token);
    probes.settings = await graph(`${id}/settings`, token);
    out.fieldProbes = probes;
  }

  // 5. Point the app's webhook at us with the verify token from the env, so a
  //    empty subscription list stops being a silent reason no chat arrives.
  const appSecretEarly = process.env.WHATSAPP_APP_SECRET?.trim();
  const subscribe = new URL(request.url).searchParams.get("subscribe");
  if (subscribe && appSecretEarly) {
    const appIdForSubscribe = process.env.WHATSAPP_APP_ID ?? "1020791123715000";
    const appToken = `${appIdForSubscribe}|${appSecretEarly}`;
    const response = await fetch(
      `https://graph.facebook.com/${VERSION}/${appIdForSubscribe}/subscriptions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          object: "whatsapp_business_account",
          callback_url: new URL(request.url).origin + "/api/whatsapp/webhook",
          verify_token: process.env.WHATSAPP_VERIFY_TOKEN ?? "",
          fields: "messages",
          access_token: appToken,
        }),
      },
    );
    out.subscribeResult = {
      status: response.status,
      body: await response.json().catch(() => ({})),
    };
  }

  // 6. Is the webhook actually subscribed? An unpublished or unsubscribed app
  //    looks perfectly configured and silently receives nothing.
  const appId = process.env.WHATSAPP_APP_ID ?? "1020791123715000";
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  // Reading an app's webhook config needs an app access token, not a user token.
  out.appSubscriptions = appSecret
    ? await graph(`${appId}/subscriptions`, `${appId}|${appSecret}`)
    : { skipped: "no app secret" };

  // 7. Exercise the shipped activation + send helpers against real Meta, so
  //    the code the app runs is what gets tested — not a hand-written curl.
  const registerPin = new URL(request.url).searchParams.get("register");
  if (id && registerPin) {
    out.activation = await registerPhoneNumber(id, registerPin);
    out.afterActivation = await graph(
      `${id}?fields=status,platform_type,is_pin_enabled,code_verification_status`,
      token,
    );
    out.testSend = await sendWhatsAppText("254110724035", "Octo diagnostic send (ignore)", {
      phoneNumberId: id,
      accessToken: token,
    });
  }

  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}
