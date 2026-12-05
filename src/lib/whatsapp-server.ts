import type { SupabaseClient } from "@supabase/supabase-js";
import type { Business } from "./types";
import { getSupabaseAdmin } from "./supabase/server";
import { openSecret } from "./crypto";
import { businessLine, envWhatsAppLine, type WhatsAppLine } from "./whatsapp";

/**
 * Which WhatsApp line should a message leave from?
 *
 * One line per business, chosen in this order:
 *   1. The Meta phone number ID the owner saved in Settings.
 *   2. The WHATSAPP_PHONE_NUMBER_ID environment variable (single-shop installs
 *      and demo mode).
 *
 * The token is the shop's own if they brought their own Meta app (see
 * `ownToken` below), otherwise the server's. Only the number changes per shop.
 */

/** Set once the credentials table is known to be absent, so we stop asking. */
let credentialsMissing = false;

/**
 * A shop's own access token, decrypted. Null when they use the shared app.
 *
 * This table has row-level security on with no policies, so the browser can
 * never read it; only the service role can, which is the server.
 */
async function ownToken(
  supabase: SupabaseClient,
  businessId: string,
): Promise<string | null> {
  if (credentialsMissing) return null;

  const { data, error } = await supabase
    .from("whatsapp_credentials")
    .select("token_cipher")
    .eq("business_id", businessId)
    .maybeSingle();

  if (error) {
    // Missing table is the normal state until schema.sql is run; anything else
    // is worth a line in the logs but must never take a live line down.
    if (/does not exist|schema cache/i.test(error.message)) credentialsMissing = true;
    else console.warn("Could not read a shop's own WhatsApp token:", error.message);
    return null;
  }

  if (!data?.token_cipher) return null;

  const token = openSecret(data.token_cipher as string);
  if (!token) {
    console.warn(
      "A shop has its own WhatsApp token stored, but it cannot be opened — check OCTO_SECRET_KEY.",
    );
  }
  return token;
}

export async function lineForBusiness(
  business: Pick<Business, "id" | "whatsapp_phone_id"> | null | undefined,
): Promise<WhatsAppLine | null> {
  const phoneNumberId = (business?.whatsapp_phone_id ?? "").trim();
  if (!phoneNumberId) return envWhatsAppLine();

  const supabase = getSupabaseAdmin();
  const own = supabase && business?.id ? await ownToken(supabase, business.id) : null;

  return businessLine(phoneNumberId, own ?? undefined);
}

/**
 * Load the signed-in owner's business with the service role client.
 * The query itself is scoped to the authenticated user's id, so this can never
 * read somebody else's row. Returns null in demo mode (no database).
 */
export async function businessForOwner(ownerId: string): Promise<Business | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("businesses")
    .select("*")
    .eq("owner_id", ownerId)
    .maybeSingle();

  if (error) {
    console.error("Could not load business for owner", error.message);
    return null;
  }
  return (data as Business | null) ?? null;
}

/** The owner's business plus the line it sends from. */
export async function lineForOwner(
  ownerId: string,
): Promise<{ business: Business | null; line: WhatsAppLine | null }> {
  const business = await businessForOwner(ownerId);
  return { business, line: await lineForBusiness(business) };
}
