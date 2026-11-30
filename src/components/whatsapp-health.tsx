"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * A short, honest checklist under Settings → WhatsApp.
 *
 * Every line is something that has to be true before a customer message gets a
 * reply. When everything passes it collapses to one quiet line, so it is only
 * loud when something is actually broken.
 */

interface ServerHealth {
  tokenConfigured: boolean;
  verifyTokenConfigured: boolean;
  appSecretConfigured: boolean;
  phoneNumberId: string | null;
}

interface Check {
  key: string;
  ok: boolean;
  title: string;
  fix?: string;
}

export function WhatsAppHealth({
  savedPhoneId,
  connected,
}: {
  savedPhoneId: string | null;
  connected: boolean;
}) {
  const [health, setHealth] = React.useState<ServerHealth | null>(null);
  const [failed, setFailed] = React.useState(false);
  /** undefined = not checked (demo mode has no database to ask). */
  const [lastMessageAt, setLastMessageAt] = React.useState<string | null | undefined>(undefined);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/whatsapp/health")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("bad status"))))
      .then((data: ServerHealth) => {
        if (!cancelled) setHealth(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    // Row-level security already limits this to the signed-in owner's messages.
    supabase
      .from("messages")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setLastMessageAt(data?.created_at ?? null));
  }, []);

  if (failed) {
    return (
      <Muted>Couldn&apos;t check the server just now. Reload the page to try again.</Muted>
    );
  }

  if (!health) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Checking your WhatsApp setup…
      </p>
    );
  }

  const saved = (savedPhoneId ?? "").trim();
  const fallbackId = health.phoneNumberId ?? "";

  const checks: Check[] = [
    {
      key: "token",
      ok: health.tokenConfigured,
      title: "Access token on the server",
      fix: "Add WHATSAPP_ACCESS_TOKEN in Vercel → Environment Variables, then redeploy.",
    },
    {
      key: "verify",
      ok: health.verifyTokenConfigured,
      title: "Webhook verify token on the server",
      fix: "Add WHATSAPP_VERIFY_TOKEN in Vercel, then redeploy. It must match the string you gave Meta.",
    },
    {
      key: "saved",
      ok: saved.length > 0,
      title: "Phone number ID saved in Octo",
      fix: "Paste the Meta phone number ID above, then press Connect WhatsApp.",
    },
    {
      key: "signature",
      ok: health.appSecretConfigured,
      title: "Webhook signature check",
      fix: "Add WHATSAPP_APP_SECRET in Vercel (Meta → App settings → Basic → App secret), then redeploy — otherwise anyone could send fake customer messages to your webhook.",
    },
    {
      key: "connected",
      ok: connected,
      title: "Line switched on",
      fix: "Press Connect WhatsApp above.",
    },
  ];

  if (lastMessageAt === null) {
    checks.push({
      key: "traffic",
      ok: false,
      title: "No messages received yet",
      fix: "Send a WhatsApp message to your business number to finish the test.",
    });
  }

  const problems = checks.filter((check) => !check.ok);

  if (problems.length === 0) {
    return (
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2 text-sm font-medium text-primary">
          <CheckCircle2 className="size-4" />
          Everything WhatsApp needs is in place
          {lastMessageAt ? ` — last message ${formatWhen(lastMessageAt)}` : ""}.
        </p>
        {fallbackId && fallbackId !== saved ? (
          <p className="text-sm text-muted-foreground">
            Sends leave from {saved}. The server fallback {fallbackId} is only used when no ID is
            saved here.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted px-3 py-3">
      <p className="text-sm font-semibold text-foreground">
        {problems.length === 1 ? "One thing still to fix" : `${problems.length} things still to fix`}
      </p>
      <ul className="flex flex-col gap-2">
        {problems.map((problem) => (
          <li key={problem.key} className="flex items-start gap-2">
            <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", "text-accent")} />
            <span className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{problem.title}.</span> {problem.fix}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/** "3 minutes ago", "just now", or the date when it is older than a day. */
function formatWhen(iso: string) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "just now";
  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `on ${new Date(iso).toLocaleDateString()}`;
}
