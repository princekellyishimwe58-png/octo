import type { Business } from "./types";
import { getSupabaseAdmin } from "./supabase/server";
import { businessLine, envWhatsAppLine, type WhatsAppLine } from "./whatsapp";

/**
 * Which WhatsApp line should a message leave from?
 *
 * One line per business, chosen in this order:
 *   1. The Meta phone number ID the owner saved in Settings.
 *   2. The WHATSAPP_PHONE_NUMBER_ID environment variable (single-shop installs
 *      and demo mode).
 *
 * The token is always the server's; only the number changes. That way a second
 * customer gets their own number without a second Meta app.
 */
export function lineForBusiness(
  business: Pick<Business, "whatsapp_phone_id"> | null | undefined,
): WhatsAppLine | null {
  return businessLine(business?.whatsapp_phone_id) ?? envWhatsAppLine();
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
  return { business, line: lineForBusiness(business) };
}
