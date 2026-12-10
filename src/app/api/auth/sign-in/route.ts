import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { authorizeUrl, appOrigin, workosConfigured } from "@/lib/auth";
import { STATE_COOKIE } from "@/lib/session";

/**
 * GET /api/auth/sign-in
 *
 * Sends the browser to WorkOS, which hosts the email-and-code screen. The
 * `state` value is remembered in a short-lived cookie and checked on the way
 * back, so a link from somewhere else cannot land in someone's session.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const login = new URL("/login", origin);

  if (!workosConfigured()) {
    login.searchParams.set("error", "not-configured");
    return NextResponse.redirect(login);
  }

  const state = randomBytes(16).toString("base64url");
  const url = authorizeUrl(origin, state);
  if (!url) {
    login.searchParams.set("error", "not-configured");
    return NextResponse.redirect(login);
  }

  const response = NextResponse.redirect(url);
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  });
  return response;
}
