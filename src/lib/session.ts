import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { key } from "./crypto";

/**
 * Who is signed in.
 *
 * WorkOS proves the email once, at sign-in; after that the browser holds a
 * small cookie this server signed. The signature is HMAC-SHA256 with the same
 * server key that seals a shop's Meta token (AUTH_SECRET if set, otherwise
 * OCTO_SECRET_KEY). Nothing secret is stored in the cookie — only the WorkOS
 * user id and email — and a tampered cookie fails to verify, so it can never
 * be used to claim someone else's workspace.
 */

export interface Owner {
  /** WorkOS user id, e.g. "user_01H…". Becomes businesses.owner_id. */
  id: string;
  email: string;
}

const COOKIE = "octo_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

/** True when a session cookie could be signed and checked. */
export function sessionSecretConfigured(): boolean {
  return key() !== null;
}

function sign(payload: string): string | null {
  const secret = key();
  if (!secret) return null;
  return createHmac("sha256", secret).update(`octo.session.v1.${payload}`).digest("base64url");
}

export function createSessionToken(owner: Owner): string | null {
  const payload = Buffer.from(
    JSON.stringify({
      sub: owner.id,
      email: owner.email,
      exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS,
    }),
    "utf8",
  ).toString("base64url");

  const signature = sign(payload);
  return signature ? `${payload}.${signature}` : null;
}

/** The owner in a session token, or null when it is forged or expired. */
export function readSessionToken(token: string | undefined | null): Owner | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;

  const expected = sign(payload);
  if (!expected) return null;

  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      sub?: unknown;
      email?: unknown;
      exp?: unknown;
    };
    if (typeof data.sub !== "string" || typeof data.email !== "string") return null;
    if (typeof data.exp !== "number" || data.exp * 1000 < Date.now()) return null;
    return { id: data.sub, email: data.email };
  } catch {
    return null;
  }
}

/** The signed-in owner on this request, or null. */
export async function getOwner(): Promise<Owner | null> {
  const store = await cookies();
  return readSessionToken(store.get(COOKIE)?.value);
}

export async function startSession(owner: Owner): Promise<boolean> {
  const token = createSessionToken(owner);
  if (!token) return false;
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return true;
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/** Short-lived cookie that remembers the OAuth `state` across the redirect. */
export const STATE_COOKIE = "octo_oauth_state";
