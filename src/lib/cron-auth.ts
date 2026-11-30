import { timingSafeEqual } from "node:crypto";

/**
 * Cron jobs send WhatsApp messages to real customers, so they must not be
 * callable by anyone who guesses the URL.
 *
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when that variable is
 * set. Without it there is nothing to check, so the job refuses to run rather
 * than becoming an open "text everyone" button — the log line says exactly
 * which variable is missing.
 */
export type CronAuth = { ok: true } | { ok: false; status: 401 | 503; message: string };

export function authorizeCron(request: Request): CronAuth {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    console.error("CRON_SECRET is not set, so the cron job refused to run. Add it in Vercel and redeploy.");
    return {
      ok: false,
      status: 503,
      message: "CRON_SECRET is not set. Add it in Vercel → Environment Variables, then redeploy.",
    };
  }

  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const sameLength = given.length === expected.length;
  const matches =
    sameLength && timingSafeEqual(Buffer.from(given), Buffer.from(expected));

  return matches ? { ok: true } : { ok: false, status: 401, message: "Unauthorized" };
}
