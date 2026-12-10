import type { Business } from "./types";
import { getDb, type Sql } from "./db";
import { businessForOwner, businessById, getSealedToken } from "./db/queries";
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
async function ownToken(db: Sql, businessId: string): Promise<string | null> {
  if (credentialsMissing) return null;

  let cipher: string | null = null;
  try {
    cipher = await getSealedToken(db, businessId);
  } catch (error) {
    // Missing table is the normal state until schema.sql is run; anything else
    // is worth a line in the logs but must never take a live line down.
    if (/does not exist/i.test(String(error))) credentialsMissing = true;
    else console.warn("Could not read a shop's own WhatsApp token:", error);
    return null;
  }

  if (!cipher) return null;

  const token = openSecret(cipher);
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

  const db = getDb();
  const own = db && business?.id ? await ownToken(db, business.id) : null;

  return businessLine(phoneNumberId, own ?? undefined);
}

/**
 * Load the signed-in owner's business with the service role client.
 * The query itself is scoped to the authenticated user's id, so this can never
 * read somebody else's row. Returns null in demo mode (no database).
 */
export async function businessForOwnerId(ownerId: string): Promise<Business | null> {
  const db = getDb();
  if (!db) return null;

  try {
    return await businessForOwner(db, ownerId);
  } catch (error) {
    console.error("Could not load business for owner:", error);
    return null;
  }
}

/** A business by its own id — used by the reminder cron. */
export async function businessByIdId(id: string): Promise<Business | null> {
  const db = getDb();
  if (!db) return null;
  try {
    return await businessById(db, id);
  } catch (error) {
    console.error("Could not load business:", error);
    return null;
  }
}

/** The owner's business plus the line it sends from. */
export async function lineForOwner(
  ownerId: string,
): Promise<{ business: Business | null; line: WhatsAppLine | null }> {
  const business = await businessForOwnerId(ownerId);
  return { business, line: await lineForBusiness(business) };
}
