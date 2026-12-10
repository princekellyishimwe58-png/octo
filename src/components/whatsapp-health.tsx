"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { useOcto } from "@/lib/store";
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
  databaseConfigured?: boolean;
  databaseReachable?: boolean | null;
  schemaReady?: boolean | null;
  phoneNumberId: string | null;
  metaAppId?: string | null;
}

interface Check {
  key: string;
  ok: boolean;
  title: string;
  fix?: string;
  /** Jumps straight to the Meta page where the missing value lives. */
  link?: { href: string; label: string };
  /** The exact clicks, for when the Meta dashboard has been moved again. */
  steps?: string[];
  /** The one Meta-side blocker no amount of clicking will fix. */
  note?: string;
}

export function WhatsAppHealth({
  savedPhoneId,
  connected,
}: {
  savedPhoneId: string | null;
  connected: boolean;
}) {
  const { workspace } = useOcto();
  const [health, setHealth] = React.useState<ServerHealth | null>(null);
  const [failed, setFailed] = React.useState(false);
  /** undefined = no messages loaded (demo mode), null = none yet. */
  const lastMessageAt = React.useMemo(() => {
    if (!workspace.messages.length) return null;
    return workspace.messages.reduce(
      (newest, message) => (message.created_at > newest ? message.created_at : newest),
      workspace.messages[0].created_at,
    );
  }, [workspace.messages]);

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
  // Deep links, so nobody has to hunt through the Meta dashboard again. With no
  // app ID configured we still land on the app list rather than a dead link.
  const appId = (health.metaAppId ?? "").trim();
  const appsUrl = "https://developers.facebook.com/apps/";
  const basicUrl = appId ? `${appsUrl}${appId}/settings/basic/` : appsUrl;
  const consoleUrl = appId
    ? `${appsUrl}${appId}/whatsapp-business/wa-dev-console/`
    : appsUrl;

  const checks: Check[] = [
    {
      key: "token",
      ok: health.tokenConfigured,
      title: "Access token on the server",
      fix: "Add WHATSAPP_ACCESS_TOKEN in Vercel → Environment Variables, then redeploy.",
      link: { href: consoleUrl, label: "Open Meta → API Setup" },
    },
    {
      key: "verify",
      ok: health.verifyTokenConfigured,
      title: "Webhook verify token on the server",
      fix: "Add WHATSAPP_VERIFY_TOKEN in Vercel, then redeploy. It must match the string you gave Meta.",
      link: { href: consoleUrl, label: "Open Meta → Webhook" },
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
      fix: "Add WHATSAPP_APP_SECRET in Vercel, then redeploy — otherwise anyone could send fake customer messages to your webhook.",
      link: { href: basicUrl, label: "Open Meta → App settings → Basic" },
      steps: [
        "On the page this link opens, find the field labelled App secret.",
        "Press Show, then type your Facebook password when Meta asks.",
        "Copy the 32-character code and paste it into WHATSAPP_APP_SECRET in Vercel.",
      ],
      note: "If that page says “Account confirmation needed” or “Developer Platform Blocked User Error”, Meta has flagged your developer account. Finish the confirmation it asks for — until then every developers.facebook.com page redirects there.",
    },
    {
      key: "database",
      ok: health.databaseConfigured !== false,
      title: "Database on the server",
      fix: "Add DATABASE_URL in Vercel (Neon → Connect → the pooled connection string), then redeploy — without it incoming messages are dropped.",
    },
    {
      key: "tables",
      ok: health.schemaReady !== false,
      title: "Database tables",
      fix: "Run db/schema.sql once in the Neon SQL editor (Neon → SQL Editor → paste → Run), then reload this page.",
    },
    {
      key: "connected",
      ok: connected,
      title: "Line switched on",
      fix: "Press Connect WhatsApp above.",
    },
  ];

  if (lastMessageAt === null) {
    // Once every other line is green, the honest suspect is Meta's own publish
    // status: an unpublished app is delivered nothing but dashboard test
    // webhooks, so the badge can be green while real chats never arrive.
    const everythingElseIsSet = checks.every((check) => check.ok);
    checks.push({
      key: "traffic",
      ok: false,
      title: "No messages received yet",
      fix: "Send a WhatsApp message to your business number to finish the test.",
      link: { href: `${appsUrl}${appId}/dashboard/`, label: "Open Meta → App dashboard" },
      steps: everythingElseIsSet
        ? [
            "Check App Publish Status on the right of the dashboard.",
            "If it says Unpublished, no real customer message will ever reach Octo — Meta only delivers dashboard test webhooks until the app is live.",
            "Press Publish / Go live and finish what it asks (privacy policy and data-deletion URLs, icon, category, business verification).",
          ]
        : undefined,
      note: everythingElseIsSet
        ? "Until this is fixed, a message you send yourself may appear here while your customers' messages never do."
        : undefined,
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
              <span>
                <span className="font-medium text-foreground">{problem.title}.</span>{" "}
                {problem.fix}
                {problem.link ? (
                  <>
                    {" "}
                    <a
                      href={problem.link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
                    >
                      {problem.link.label}
                      <ExternalLink className="size-3" />
                    </a>
                  </>
                ) : null}
                {problem.link && problem.steps ? (
                  <ol className="mt-1.5 flex list-decimal flex-col gap-0.5 pl-4 text-[13px]">
                    {problem.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                ) : null}
                {problem.link && problem.note ? (
                  <span className="mt-1.5 block text-[13px] italic">{problem.note}</span>
                ) : null}
              </span>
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
