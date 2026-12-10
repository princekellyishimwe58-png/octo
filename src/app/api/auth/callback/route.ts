import { NextResponse } from "next/server";
import { exchangeCode, appOrigin, redirectUri, workosConfigured } from "@/lib/auth";
import { STATE_COOKIE, startSession } from "@/lib/session";

/**
 * GET /api/auth/callback
 *
 * Where WorkOS sends the owner back. The one-time code is exchanged for an
 * identity on the server, a signed cookie is set, and the browser is handed to
 * the app — no token from WorkOS ever reaches the browser.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = appOrigin(request);
  const login = new URL("/login", origin);
  login.searchParams.set("redirectUri", redirectUri(origin));

  const cancelled = url.searchParams.get("error");
  if (cancelled) {
    login.searchParams.set("error", "cancelled");
    return NextResponse.redirect(login);
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = request.headers.get("cookie")?.match(
    new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([^;]+)`),
  )?.[1];

  if (!code) {
    login.searchParams.set("error", "missing-code");
    return NextResponse.redirect(login);
  }

  // A missing or different state means this callback did not start here.
  if (!state || !expected || state !== expected) {
    console.warn("Refused a sign-in callback whose state did not match the cookie.");
    login.searchParams.set("error", "state");
    return NextResponse.redirect(login);
  }

  if (!workosConfigured()) {
    login.searchParams.set("error", "not-configured");
    return NextResponse.redirect(login);
  }

  const { owner, error } = await exchangeCode(code);
  if (!owner) {
    login.searchParams.set("error", "exchange");
    console.warn("Sign-in failed:", error);
    return NextResponse.redirect(login);
  }

  if (!(await startSession(owner))) {
    // No server key, so no cookie can be signed: say so instead of looping.
    login.searchParams.set("error", "no-secret");
    return NextResponse.redirect(login);
  }

  const home = NextResponse.redirect(new URL("/home", origin));
  home.cookies.set(STATE_COOKIE, "", { path: "/", maxAge: 0 });
  return home;
}
