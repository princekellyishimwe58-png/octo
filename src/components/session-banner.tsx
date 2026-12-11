"use client";

import { LogIn, ShieldAlert } from "lucide-react";
import { useOcto } from "@/lib/store";
import { Button } from "@/components/ui/button";

/**
 * Shown when the server stops recognising the session.
 *
 * Nothing is thrown away: the edits the owner was typing are parked on the
 * device, and signing in again replays them. A hard redirect to /login would
 * have silently lost them, which is the exact thing this replaces.
 */
export function SessionBanner() {
  const { sessionExpired, demoMode } = useOcto();
  if (!sessionExpired || demoMode) return null;

  return (
    <div
      role="alert"
      className="mb-5 flex flex-col gap-3 rounded-md border border-accent/25 bg-accent-soft px-4 py-3 text-sm text-accent sm:flex-row sm:items-center"
    >
      <ShieldAlert className="size-5 shrink-0" />
      <p className="min-w-0 flex-1 leading-relaxed">
        <span className="font-semibold">You&apos;ve been signed out.</span> Your
        changes are kept on this device — sign in again and we&apos;ll save them.
      </p>
      {/* A real navigation: the WorkOS round-trip needs a fresh page, and the
          parked draft in localStorage is what makes that safe. */}
      <Button asChild size="sm" variant="secondary" className="shrink-0">
        <a href="/api/auth/sign-in">
          <LogIn /> Sign in again
        </a>
      </Button>
    </div>
  );
}
