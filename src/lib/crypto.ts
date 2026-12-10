import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Sealing for the one secret Octo stores on a customer's behalf: their own
 * WhatsApp access token, when a shop brings its own Meta app.
 *
 * AES-256-GCM with a random IV per value, so a leaked database dump is useless
 * without OCTO_SECRET_KEY, which lives only in the server environment. The key
 * is never written to the database, never sent to the browser, and never logged.
 *
 * Format: v1.<iv>.<auth tag>.<ciphertext>, each base64url. The version prefix
 * leaves room to rotate the scheme without guessing at old rows.
 */

const KEY_ENV = "OCTO_SECRET_KEY";

/**
 * The 32-byte server key, from 64 hex characters or base64. Null when not set.
 * Exported so the signed sign-in cookie uses the same key as token sealing.
 */
export function key(): Buffer | null {
  const raw = process.env[KEY_ENV]?.trim();
  if (!raw) return null;

  let buffer: Buffer | null = null;
  if (/^[a-f0-9]{64}$/i.test(raw)) {
    buffer = Buffer.from(raw, "hex");
  } else {
    try {
      buffer = Buffer.from(raw, "base64");
    } catch {
      buffer = null;
    }
  }
  return buffer?.length === 32 ? buffer : null;
}

/** True when a stored token could actually be sealed and opened. */
export function canStoreSecrets() {
  return key() !== null;
}

/** Seal a secret for storage. Returns null when no key is configured. */
export function sealSecret(plain: string): string | null {
  const secretKey = key();
  if (!secretKey) return null;

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey, iv);
  const sealed = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    sealed.toString("base64url"),
  ].join(".");
}

/** Open a sealed secret. Returns null when the key is missing or the row is forged. */
export function openSecret(sealed: string): string | null {
  const secretKey = key();
  if (!secretKey) return null;

  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;

  try {
    const decipher = createDecipheriv("aes-256-gcm", secretKey, Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[3], "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // Wrong key or tampered ciphertext: GCM fails closed.
    return null;
  }
}
