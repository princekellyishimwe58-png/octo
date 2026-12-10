import { key } from "./crypto";

/**
 * Sign-in through WorkOS AuthKit.
 *
 * WorkOS hosts the sign-in screen: the owner types an email, WorkOS sends a
 * six-digit code, and on success WorkOS redirects back here with a one-time
 * `code`. That code is exchanged for the owner's identity in one server-side
 * call, and the result is kept in Octo's own signed cookie (see session.ts).
 *
 * Two variables are needed, both from the WorkOS dashboard:
 *   WORKOS_CLIENT_ID  — the project's client id, "client_01…"
 *   WORKOS_API_KEY    — the project's secret key, "sk_…" (server only)
 *
 * The redirect URI registered in WorkOS must be exactly
 *   <your app's URL>/api/auth/callback
 */

const API = "https://api.workos.com";

export function workosClientId(): string | null {
  const id = process.env.WORKOS_CLIENT_ID?.trim();
  return id ? id : null;
}

export function workosApiKey(): string | null {
  const key = process.env.WORKOS_API_KEY?.trim();
  return key ? key : null;
}

/** WorkOS keys present. Without these there is no sign-in at all. */
export function workosConfigured(): boolean {
  return Boolean(workosClientId() && workosApiKey());
}

/** Sign-in works end to end: WorkOS keys plus a key to sign the cookie. */
export function authConfigured(): boolean {
  return workosConfigured() && key() !== null;
}

/**
 * This deployment's own address, used to build the callback URL. An explicit
 * NEXT_PUBLIC_APP_URL wins so that a custom domain and a Vercel preview URL
 * cannot disagree with what is registered in WorkOS; otherwise the request's
 * own origin is used.
 */
export function appOrigin(request: Request): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "").trim();
  if (configured) return configured.replace(/\/$/, "");
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

/** The exact callback URL WorkOS must be told about. */
export function redirectUri(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/auth/callback`;
}

export function authorizeUrl(origin: string, state: string): string | null {
  const clientId = workosClientId();
  if (!clientId) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    provider: "authkit",
    state,
  });
  return `${API}/user_management/authorize?${params.toString()}`;
}

export interface AuthResult {
  owner?: { id: string; email: string };
  error?: string;
}

/**
 * Turn the one-time code from WorkOS into an owner identity.
 *
 * The response carries tokens too, but Octo does not need them: it only needs
 * to know who signed in, once. Nothing from WorkOS is stored in the browser.
 */
export async function exchangeCode(code: string): Promise<AuthResult> {
  const clientId = workosClientId();
  const apiKey = workosApiKey();
  if (!clientId || !apiKey) return { error: "Sign-in is not configured on this server." };

  let response: Response;
  try {
    response = await fetch(`${API}/user_management/authenticate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: apiKey,
        grant_type: "authorization_code",
        code,
      }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error("Could not reach WorkOS to finish sign-in:", error);
    return { error: "Could not reach the sign-in service. Please try again." };
  }

  const body = (await response.json().catch(() => ({}))) as {
    user?: { id?: string; email?: string };
    message?: string;
    error_description?: string;
  };

  if (!response.ok || !body.user?.id || !body.user.email) {
    console.warn(
      "WorkOS refused a sign-in code:",
      response.status,
      body.message ?? body.error_description ?? "",
    );
    return { error: "That sign-in link has expired. Please start again." };
  }

  return { owner: { id: body.user.id, email: body.user.email } };
}
