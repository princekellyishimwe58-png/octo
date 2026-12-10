import { NextResponse } from "next/server";
import { authConfigured, redirectUri, appOrigin } from "@/lib/auth";
import { databaseConfigured } from "@/lib/db";
import { getOwner } from "@/lib/session";

/**
 * GET /api/auth/status
 *
 * Tells the sign-in page which world it is in: a signed-in owner, a deployment
 * with accounts, or a demo install with no database at all. Also reports the
 * exact callback URL, so the WorkOS dashboard can be checked against it without
 * anyone guessing.
 */
export async function GET(request: Request) {
  const owner = await getOwner();
  const origin = appOrigin(request);

  return NextResponse.json(
    {
      signedIn: Boolean(owner),
      authConfigured: authConfigured(),
      demoMode: !databaseConfigured(),
      redirectUri: redirectUri(origin),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
