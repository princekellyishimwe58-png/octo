"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { useOcto } from "@/lib/store";
import { OctoMark } from "@/components/octo-mark";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/**
 * Sign in.
 *
 * WorkOS hosts the actual screen: the owner types an email, receives a
 * six-digit code, and comes back here signed in. With no keys at all the page
 * becomes a friendly door into the demo, so the product can still be reviewed.
 */

interface AuthStatus {
  signedIn: boolean;
  authConfigured: boolean;
  demoMode: boolean;
}

const ERRORS: Record<string, string> = {
  "not-configured": "Sign-in isn't switched on for this deployment yet.",
  cancelled: "Sign-in was cancelled. Nothing changed.",
  state: "That sign-in attempt expired. Please try again.",
  "missing-code": "That sign-in link was incomplete. Please try again.",
  exchange: "That sign-in link didn't work. Please try again.",
  "no-secret": "This server can't keep you signed in yet (a key is missing).",
};

export default function LoginPage() {
  const router = useRouter();
  const { loadSampleData } = useOcto();
  const [status, setStatus] = React.useState<AuthStatus | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [queryError, setQueryError] = React.useState<string | null>(null);

  React.useEffect(() => {
    // Why we came back here, if the callback sent us back with a reason.
    const code = new URLSearchParams(window.location.search).get("error");
    const reason = code ? (ERRORS[code] ?? "Sign-in didn't finish. Please try again.") : null;

    let cancelled = false;
    fetch("/api/auth/status", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("bad status"))))
      .then((data: AuthStatus) => {
        if (cancelled) return;
        if (data.signedIn) {
          router.replace("/home");
          return;
        }
        setStatus(data);
        setQueryError(reason);
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        setQueryError(reason);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const demo = status?.demoMode === true;
  const needsSetup = !demo && status && !status.authConfigured;

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <OctoMark className="size-12 rounded-2xl" />
          <h1 className="text-2xl font-semibold tracking-tight">Welcome to Octo</h1>
          <p className="text-base text-muted-foreground">
            Your WhatsApp assistant, set up in minutes.
          </p>
        </div>

        <Card className="p-5 sm:p-6">
          {queryError ? (
            <p
              role="status"
              className="mb-4 rounded-md bg-accent-soft px-3 py-2.5 text-sm font-medium text-accent"
            >
              {queryError}
            </p>
          ) : null}

          {failed ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                We couldn&apos;t check how this app is set up. Reload the page to try again.
              </p>
              <Button size="lg" onClick={() => window.location.reload()}>
                Reload
              </Button>
            </div>
          ) : !status ? (
            <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Checking…
            </p>
          ) : demo ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-md bg-primary-soft px-4 py-3 text-sm text-primary">
                You&apos;re viewing a preview without accounts. Everything works on
                sample data, saved on this device.
              </div>
              <Button size="lg" onClick={() => router.push("/onboarding")}>
                Set up my business
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={async () => {
                  await loadSampleData();
                  router.push("/home");
                }}
              >
                <Sparkles /> Explore with sample data
              </Button>
            </div>
          ) : needsSetup ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-md bg-accent-soft px-4 py-3 text-sm text-accent">
                This app has a database but no sign-in yet. Add{" "}
                <code className="font-mono">WORKOS_CLIENT_ID</code>,{" "}
                <code className="font-mono">WORKOS_API_KEY</code> and{" "}
                <code className="font-mono">OCTO_SECRET_KEY</code> in Vercel, then redeploy.
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <a href="/api/auth/sign-in" className="block">
                <Button size="lg" className="w-full">
                  <Mail /> Send me a sign-in code <ArrowRight />
                </Button>
              </a>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                Type your email on the next screen and we&apos;ll send a six-digit code.
                No password to remember.
              </p>
            </div>
          )}
        </Card>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Need a hand? Tap &ldquo;Need help?&rdquo; inside the app to message us on
          WhatsApp.
        </p>
      </div>
    </main>
  );
}
