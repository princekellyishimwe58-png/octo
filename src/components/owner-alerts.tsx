"use client";

import * as React from "react";
import { BellRing, Loader2 } from "lucide-react";
import { useOcto } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";

/**
 * The one number Octo is allowed to message about the business itself.
 *
 * It is saved through its own endpoint rather than the autosave, so a database
 * that predates the column keeps working and the owner gets the exact SQL to
 * run instead of a cryptic save error.
 */
export function OwnerAlerts() {
  const { workspace, updateBusiness } = useOcto();
  const saved = workspace.business.notify_phone ?? "";
  const [value, setValue] = React.useState(saved);
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState<{ ok: boolean; text: string } | null>(null);

  // The workspace loads after this mounts, so adopt the saved number when it
  // arrives (adjusting state during render is React's own pattern for this).
  const [seenSaved, setSeenSaved] = React.useState(saved);
  if (saved !== seenSaved) {
    setSeenSaved(saved);
    setValue(saved);
  }

  const dirty = value.trim() !== saved.trim();

  async function save() {
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch("/api/owner-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: value.trim() || null }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        phone?: string | null;
      };
      if (!response.ok || !data.ok) {
        setStatus({ ok: false, text: data.message ?? "We couldn't save that. Please try again." });
        return;
      }
      updateBusiness({ notify_phone: data.phone ?? null });
      setStatus({
        ok: true,
        text: data.phone
          ? "Saved. Alerts will come from your business line to this number."
          : "Alerts are off until you add a number.",
      });
    } catch {
      setStatus({ ok: false, text: "Couldn't reach the server. Check your connection." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-b border-border pb-4">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 size-5 text-muted-foreground" />
        <div>
          <p className="text-[15px] font-medium">Where alerts go</p>
          <p className="text-sm text-muted-foreground">
            Your own WhatsApp number. Use a personal number — the business line can&apos;t message
            itself.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Your WhatsApp number" htmlFor="notify-phone" className="flex-1">
          <Input
            id="notify-phone"
            inputMode="tel"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setStatus(null);
            }}
            placeholder="+254 712 345 678"
          />
        </Field>
        <Button variant="secondary" onClick={save} disabled={busy || !dirty}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {busy ? "Saving…" : "Save number"}
        </Button>
      </div>
      {status ? (
        <p
          role="status"
          className={cn(
            "text-sm font-medium whitespace-pre-line",
            status.ok ? "text-primary" : "text-accent",
          )}
        >
          {status.text}
        </p>
      ) : null}
      {!saved ? (
        <p className="text-sm text-muted-foreground">
          The switches below stay quiet until a number is saved here.
        </p>
      ) : null}
    </div>
  );
}
