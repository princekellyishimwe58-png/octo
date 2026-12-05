import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { answerLocally, askConfiguredModel, type AssistantContext } from "@/lib/assistant";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { parseInboundMessage, sendWhatsAppText } from "@/lib/whatsapp";
import { lineForBusiness } from "@/lib/whatsapp-server";
import type { Business, Faq, Service } from "@/lib/types";
import { formatWhenInBusinessZone } from "@/lib/utils";

/**
 * WhatsApp Cloud API webhook.
 *
 * GET  — Meta's one-time verification handshake.
 * POST — a customer sent a message: save it, answer from the business's own
 *        information, and flag anything we're unsure about for the owner.
 *
 * Requires: WHATSAPP_VERIFY_TOKEN, and on the server Supabase's
 * SUPABASE_SERVICE_ROLE_KEY so we can write without a logged-in user.
 */

/** Ids are text columns in Postgres, so the server has to make them. */
function newId(prefix: string) {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/**
 * Meta signs every webhook body with the app secret. Without this check anyone
 * who learns the URL can post fake customer messages, which would make the
 * assistant send WhatsApp replies to any number they choose.
 *
 * When WHATSAPP_APP_SECRET is missing we cannot verify, so we log loudly and
 * continue — refusing would take the live line down until the secret is added.
 */
function signatureState(rawBody: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return "unconfigured" as const;
  if (!header?.startsWith("sha256=")) return "invalid" as const;

  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = header.slice("sha256=".length);
  if (given.length !== expected.length) return "invalid" as const;

  return timingSafeEqual(Buffer.from(given), Buffer.from(expected)) ? "valid" as const : "invalid" as const;
}

/**
 * Ping the owner on WhatsApp, if they asked for it and gave a number.
 * Owner alerts go out on the business's own line, never the env fallback of
 * another shop.
 */
async function alertOwner(business: Business, message: string) {
  const to = business.notify_phone?.trim();
  if (!to) return false;

  const line = await lineForBusiness(business);
  if (!line) {
    console.warn("Owner alert skipped: the business has no WhatsApp line configured.");
    return false;
  }

  const result = await sendWhatsAppText(to, message, line);
  if (!result.sent) console.warn("Owner alert failed:", result.message ?? "unknown reason");
  return result.sent;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  // The signature covers the exact bytes Meta sent, so read text before JSON.
  const rawBody = await request.text().catch(() => "");
  const signature = signatureState(
    rawBody,
    request.headers.get("x-hub-signature-256"),
  );

  if (signature === "unconfigured") {
    console.warn(
      "WHATSAPP_APP_SECRET is not set, so webhook signatures are not checked. " +
        "Add it from Meta → App settings → Basic → App secret.",
    );
  } else if (signature === "invalid") {
    console.warn("Rejected a webhook call with a missing or wrong signature.");
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let payload: unknown = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    payload = null;
  }
  const inbound = parseInboundMessage(payload);

  // Always acknowledge quickly so Meta does not retry.
  if (!inbound || !inbound.text) return NextResponse.json({ received: true });

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    console.warn("Webhook received but Supabase service role is not configured.");
    return NextResponse.json({ received: true });
  }

  // 1) Which business owns this WhatsApp number?
  if (!inbound.phoneNumberId) {
    console.warn(
      "Webhook message had no metadata.phone_number_id, so it cannot be routed to a business.",
    );
    return NextResponse.json({ received: true, routed: false });
  }

  const { data: businessRow, error: lookupError } = await supabase
    .from("businesses")
    .select("*")
    .eq("whatsapp_phone_id", inbound.phoneNumberId)
    .maybeSingle();

  if (lookupError) {
    console.error("Webhook lookup failed", lookupError.message);
    return NextResponse.json({ received: true, routed: false });
  }

  if (!businessRow) {
    console.warn(
      `No business has whatsapp_phone_id = ${inbound.phoneNumberId}. ` +
        "Open Octo → Settings → WhatsApp and paste the Meta phone number ID there.",
    );
    return NextResponse.json({ received: true, routed: false });
  }
  const business = businessRow as Business;

  // 2) Find or create the conversation (one per customer number).
  const { data: existing } = await supabase
    .from("conversations")
    .select("*")
    .eq("business_id", business.id)
    .eq("customer_phone", inbound.from)
    .maybeSingle();

  let conversation = existing;
  if (!conversation) {
    const { data: created, error: createError } = await supabase
      .from("conversations")
      .insert({
        id: newId("conv"),
        business_id: business.id,
        customer_name: inbound.name,
        customer_phone: inbound.from,
        last_message_at: new Date().toISOString(),
        ai_paused: false,
        needs_attention: false,
        unread: 0,
      })
      .select("*")
      .single();
    if (createError) console.error("Could not create conversation", createError.message);
    conversation = created;
  }
  if (!conversation) return NextResponse.json({ received: true, routed: true });

  const now = new Date().toISOString();

  // 3) Save the customer's message.
  const { error: saveError } = await supabase.from("messages").insert({
    id: newId("msg"),
    business_id: business.id,
    conversation_id: conversation.id,
    author: "customer",
    body: inbound.text,
    created_at: now,
  });
  if (saveError) console.error("Could not save incoming message", saveError.message);

  // 4) A disconnected line must never answer: keep the message so nothing is
  // lost, flag it for the owner, and stay silent.
  if (!business.whatsapp_connected) {
    await supabase
      .from("conversations")
      .update({ unread: (conversation.unread ?? 0) + 1, last_message_at: now })
      .eq("id", conversation.id);
    console.warn(
      `WhatsApp is disconnected for business ${business.id}; message stored without a reply.`,
    );
    return NextResponse.json({ received: true, routed: true, replied: false });
  }

  // 5) If the owner has taken over, stay quiet and just count the message.
  if (conversation.ai_paused) {
    await supabase
      .from("conversations")
      .update({ unread: (conversation.unread ?? 0) + 1, last_message_at: now })
      .eq("id", conversation.id);
    return NextResponse.json({ received: true, replied: false });
  }

  // 6) Answer only from the owner's own information.
  const [{ data: faqs }, { data: services }] = await Promise.all([
    supabase.from("faqs").select("*").eq("business_id", business.id).eq("enabled", true),
    supabase.from("services").select("*").eq("business_id", business.id),
  ]);

  const context: AssistantContext = {
    businessName: business.name,
    tone: business.tone,
    language: business.language,
    services: (services ?? []) as Service[],
    faqs: (faqs ?? []) as Faq[],
    hours: business.hours ?? {},
  };

  const answer =
    (await askConfiguredModel(inbound.text, context)) ?? answerLocally(inbound.text, context);

  const { error: replyError } = await supabase.from("messages").insert({
    id: newId("msg"),
    business_id: business.id,
    conversation_id: conversation.id,
    author: "ai",
    body: answer.body,
    created_at: new Date().toISOString(),
  });
  if (replyError) console.error("Could not save AI reply", replyError.message);

  await supabase
    .from("conversations")
    .update({
      last_message_at: new Date().toISOString(),
      needs_attention: !answer.confident || Boolean(conversation.needs_attention),
    })
    .eq("id", conversation.id);

  // The reply leaves from the business's own number, so a second customer's
  // messages never appear to come from the first one.
  await sendWhatsAppText(inbound.from, answer.body, await lineForBusiness(business));

  // The owner asked to hear about anything the assistant couldn't answer.
  if (!answer.confident && business.notify_escalation) {
    await alertOwner(
      business,
      `Octo: ${inbound.name} asked something I couldn't answer at ${business.name}. Open Conversations to reply.\n\n"${inbound.text.slice(0, 140)}"`,
    );
  }

  // 7) If the model understood a booking, verify it and save it.
  if (answer.booking) {
    const service = (services ?? []).find(
      (s: Service) => s.name.toLowerCase() === answer.booking!.service.toLowerCase(),
    );
    const startsAt = new Date(answer.booking.starts_at);
    if (service && startsAt.getTime() > Date.now()) {
      await supabase.from("bookings").insert({
        id: newId("bk"),
        business_id: business.id,
        conversation_id: conversation.id,
        customer_name: inbound.name,
        customer_phone: inbound.from,
        service_name: service.name,
        price: service.price,
        starts_at: startsAt.toISOString(),
        duration_min: service.duration_min,
        status: "pending",
        created_by: "ai",
      });

      if (business.notify_new_booking) {
        await alertOwner(
          business,
          `New booking at ${business.name}: ${inbound.name} — ${service.name} on ${formatWhenInBusinessZone(startsAt.toISOString())}. Open Bookings to confirm it.`,
        );
      }
    }
  }

  return NextResponse.json({
    received: true,
    routed: true,
    replied: true,
    confident: answer.confident,
  });
}
