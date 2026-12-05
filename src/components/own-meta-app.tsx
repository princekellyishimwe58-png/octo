"use client";

import * as React from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";

/**
 * "Use your own Meta app" — for a shop that would rather not send through the
 * operator's Meta app and token.
 *
 * The token is posted once and never comes back: this panel only knows whether
 * one exists. It is sealed on the server, so a database dump alone is useless.
 */

interface State {
  /** false on a demo install: no accounts, no database, nothing to store. */
  available?: boolean;
  hasOwnToken: boolean;
  canStore: boolean;
  tableReady?: boolean;
}

export function OwnMetaApp() {
  const [state, setState] = React.useState<State | null>(null);
  const [open, setOpen] = React.useState(false);
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/whatsapp/credentials")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("bad status"))))
      .then((data: State) => {
        if (!cancelled) setState(data);
      })
      .catch(() => {
        // Demo mode with no auth has nothing to report; stay quiet.
        if (!cancelled) setState({ hasOwnToken: false, canStore: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/whatsapp/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await response.json()) as { ok?: boolean; message?: string };
      setResult({ ok: Boolean(data.ok), text: data.message ?? "The server didn't answer." });
      if (data.ok) {
        setState((prev) => ({ ...(prev ?? { canStore: true }), hasOwnToken: true }));
        setToken("");
      }
    } catch {
      setResult({ ok: false, text: "Couldn't reach the server. Check your connection." });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/whatsapp/credentials", { method: "DELETE" });
      const data = (await response.json()) as { ok?: boolean; message?: string };
      setResult({
        ok: Boolean(data.ok),
        text: data.ok
          ? "Removed. This shop sends with the shared app again."
          : (data.message ?? "Couldn't remove it."),
      });
      if (data.ok) setState((prev) => ({ ...(prev ?? { canStore: true }), hasOwnToken: false }));
    } catch {
      setResult({ ok: false, text: "Couldn't reach the server. Check your connection." });
    } finally {
      setBusy(false);
    }
  }

  // A demo install has no owner to attach a token to, so the panel stays out
  // of the way rather than offering a button that cannot work.
  if (!state || state.available === false) return null;

  return (
    <div className="rounded-md border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 place-items-center rounded-full bg-muted text-muted-foreground">
            <KeyRound className="size-5" />
          </span>
          <div>
            <p className="text-[15px] font-semibold">
              {state.hasOwnToken ? "This shop uses its own Meta app" : "Use your own Meta app"}
            </p>
            <p className="text-sm text-muted-foreground">
              {state.hasOwnToken
                ? "Messages leave through this shop's own token, so their Meta account never depends on ours."
                : "Optional. Paste this shop's own access token and their messages stop flowing through ours."}
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setOpen((value) => !value)}>
          {open ? "Hide" : state.hasOwnToken ? "Manage" : "Set up"}
        </Button>
      </div>

      {open ? (
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4">
          {state.hasOwnToken ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={remove} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                Remove this shop&apos;s token
              </Button>
              <span className="text-[13px] text-muted-foreground">
                Removing it switches the shop back to the shared app on the next message.
              </span>
            </div>
          ) : (
            <>
              <Field
                label="This shop's Meta access token"
                htmlFor="own-token"
                hint="Meta → App dashboard → WhatsApp → API setup → your permanent token. It is encrypted before it is stored and never shown again."
              >
                <Input
                  id="own-token"
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="EAAG…"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="soft"
                  size="sm"
                  onClick={save}
                  disabled={busy || token.trim().length < 40 || state.tableReady === false}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                  {busy ? "Checking with Meta…" : "Check and save"}
                </Button>
                <span className="text-[13px] text-muted-foreground">
                  Nothing is saved unless Meta confirms the token.
                </span>
              </div>
              {state.canStore ? null : (
                <p className="text-[13px] text-muted-foreground">
                  Storing a token needs <code className="font-mono">OCTO_SECRET_KEY</code> on the
                  server — run <code className="font-mono">npm run secrets</code> to generate one.
                </p>
              )}
              {state.tableReady === false ? (
                <p className="text-[13px] text-muted-foreground">
                  This install is missing the credentials table, so nothing can be saved yet. Run
                  the <code className="font-mono">whatsapp_credentials</code> block of{" "}
                  <code className="font-mono">supabase/schema.sql</code> in Supabase, then reload.
                </p>
              ) : null}
            </>
          )}

          {result ? (
            <p
              role="status"
              className={cn(
                "rounded-md px-3 py-2.5 text-sm font-medium",
                result.ok ? "bg-primary-soft text-primary" : "bg-accent-soft text-accent",
              )}
            >
              {result.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
