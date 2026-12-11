"use client";

import type { Workspace } from "./types";
import { createSampleWorkspace } from "./sample-data";

/**
 * One place that decides where data lives.
 *
 *  - With a database: the server, through /api/workspace. The browser never
 *    holds DATABASE_URL and never talks to Postgres, so every query is scoped
 *    to the signed-in owner by the server.
 *  - Without one (demo): the browser's localStorage, seeded with the demo
 *    salon, so the whole product can be reviewed before anything is connected.
 */

const LOCAL_KEY = "octo.workspace.v1";
const DRAFT_KEY = "octo.pending.v1";

/** Thrown when the server says the session is gone, so the UI can re-sign-in. */
export class UnauthorizedError extends Error {
  constructor(message = "Please sign in again.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/** Set by the last load: whether this deployment has a database at all. */
let demo = true;

export function isDemoMode(): boolean {
  return demo;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  return data.error ?? fallback;
}

export async function loadWorkspace(): Promise<Workspace | null> {
  let response: Response;
  try {
    response = await fetch("/api/workspace", { cache: "no-store" });
  } catch {
    throw new Error("We could not reach the server. Please check your connection.");
  }

  if (response.status === 401) throw new UnauthorizedError();
  if (!response.ok) {
    throw new Error(await errorMessage(response, "We could not load your business."));
  }

  const data = (await response.json()) as { demo: boolean; workspace: Workspace | null };
  demo = data.demo;

  if (data.demo) return readLocal();
  return data.workspace;
}

export async function saveWorkspace(workspace: Workspace): Promise<void> {
  if (demo) {
    writeLocal(workspace);
    return;
  }

  let response: Response;
  try {
    response = await fetch("/api/workspace", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace }),
    });
  } catch {
    throw new Error("We could not reach the server. Your changes are still here.");
  }

  if (response.status === 401) throw new UnauthorizedError();
  if (!response.ok) {
    throw new Error(await errorMessage(response, "We could not save your changes."));
  }
}

function readLocal(): Workspace | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (raw) return JSON.parse(raw) as Workspace;
  } catch {
    // Corrupt or unavailable storage falls back to fresh demo data.
  }
  return null;
}

function writeLocal(workspace: Workspace) {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(workspace));
  } catch {
    throw new Error("We could not save your changes. Please check your connection.");
  }
}

/** Seed the demo salon on first run. */
export async function seedDemoWorkspace(): Promise<Workspace> {
  const workspace = createSampleWorkspace();
  writeLocal(workspace);
  return workspace;
}

/**
 * Keep unsaved edits on the device while the session is dead.
 *
 * When the server answers 401 there is nowhere to send the workspace, so it is
 * parked here instead of being thrown away with the page.
 */
export function savePendingDraft(workspace: Workspace): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(workspace));
  } catch {
    // Storage full or blocked: the edits stay in memory either way.
  }
}

/** Claim the parked draft, if one survived a re-sign-in. Handed over once. */
export function takePendingDraft(): Workspace | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    window.localStorage.removeItem(DRAFT_KEY);
    return JSON.parse(raw) as Workspace;
  } catch {
    return null;
  }
}

/** Wipe local edits and start the demo again (Settings → Reset sample data). */
export async function resetDemoWorkspace(): Promise<Workspace> {
  try {
    window.localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Nothing to clear.
  }
  const workspace = createSampleWorkspace();
  writeLocal(workspace);
  return workspace;
}
