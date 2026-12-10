#!/usr/bin/env node
/**
 * npm run db:live
 *
 * Proves the real Neon connection works with the real queries: it writes a
 * throwaway workspace, reads it back, edits it, then deletes every row it made.
 *
 * db:check proves the SQL against Postgres in memory; this proves the *driver*
 * — the https path, js types, jsonb, timestamptz and `on conflict ... where` —
 * against the database the app actually uses.
 *
 * It only ever touches rows whose owner_id is a random "user_selftest_…" and
 * removes them at the end, even when an assertion fails.
 */

import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import type { Sql } from "../src/lib/db";
import {
  businessForOwner,
  loadWorkspace,
  saveWorkspace,
  setOwnerPhone,
} from "../src/lib/db/queries";
import type { Workspace } from "../src/lib/types";

const ok = "\x1b[32m✓\x1b[0m";
const bad = "\x1b[31m✖\x1b[0m";

async function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 1) continue;
      const name = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[name]) process.env[name] = value;
    }
  }
}

const owner = `user_selftest_${Math.random().toString(36).slice(2, 10)}`;
const businessId = `biz_selftest_${Math.random().toString(36).slice(2, 8)}`;
const now = new Date().toISOString();

function sample(): Workspace {
  return {
    business: {
      id: businessId,
      name: "Neon selftest",
      type: "salon",
      location: "Test",
      whatsapp_number: "+254700000000",
      whatsapp_phone_id: null,
      whatsapp_connected: false,
      tone: "friendly",
      language: "english",
      plan: "starter",
      notify_new_booking: true,
      notify_escalation: true,
      notify_daily_summary: false,
      notify_phone: null,
      hours: { mon: { open: "09:00", close: "17:00", closed: false } } as Workspace["business"]["hours"],
      created_at: now,
    },
    services: [
      { id: `${businessId}_s1`, business_id: businessId, name: "One", price: 100, duration_min: 30 },
      { id: `${businessId}_s2`, business_id: businessId, name: "Two", price: 200, duration_min: 45 },
    ],
    faqs: [{ id: `${businessId}_f1`, business_id: businessId, question: "Q?", answer: "A.", enabled: true }],
    conversations: [
      {
        id: `${businessId}_c1`,
        business_id: businessId,
        customer_name: "Test",
        customer_phone: "+254700000001",
        last_message_at: now,
        ai_paused: false,
        needs_attention: false,
        unread: 1,
      },
    ],
    messages: [
      {
        id: `${businessId}_m1`,
        business_id: businessId,
        conversation_id: `${businessId}_c1`,
        author: "customer",
        body: "hello",
        created_at: now,
      },
    ],
    bookings: [
      {
        id: `${businessId}_b1`,
        business_id: businessId,
        conversation_id: `${businessId}_c1`,
        customer_name: "Test",
        customer_phone: "+254700000001",
        service_name: "One",
        price: 100,
        starts_at: now,
        duration_min: 30,
        status: "pending",
        created_by: "ai",
      },
    ],
    onboarded_at: now,
  };
}

async function main() {
  await loadEnv();
  const { getDb, databaseHost } = await import("../src/lib/db");
  const db = getDb() as Sql | null;
  assert.ok(db, "DATABASE_URL must be set (run neon init, or npm run db:migrate)");

  console.log(`\nOcto — live check against Neon (${databaseHost() ?? "database"})\n`);

  try {
    await saveWorkspace(db!, owner, sample());
    console.log(`  ${ok} wrote a workspace`);

    const loaded = await loadWorkspace(db!, owner);
    assert.ok(loaded, "workspace should read back");
    assert.equal(loaded.business.id, businessId);
    assert.equal(loaded.services.length, 2);
    assert.deepEqual(loaded.business.hours, { mon: { open: "09:00", close: "17:00", closed: false } });
    assert.equal(loaded.onboarded_at, now, "timestamptz round-trips as a Date");
    assert.equal(loaded.bookings[0].starts_at, now);
    console.log(`  ${ok} read it back (jsonb, timestamptz and booleans intact)`);

    const edited = structuredClone(loaded);
    edited.business.name = "Neon selftest renamed";
    edited.services = edited.services.slice(0, 1);
    await saveWorkspace(db!, owner, edited);
    const reloaded = await loadWorkspace(db!, owner);
    assert.ok(reloaded);
    assert.equal(reloaded.business.name, "Neon selftest renamed");
    assert.equal(reloaded.services.length, 1, "the removed service is deleted");
    console.log(`  ${ok} updated and deleted rows`);

    await setOwnerPhone(db!, owner, "+254711222333");
    assert.equal((await businessForOwner(db!, owner))?.notify_phone, "+254711222333");
    console.log(`  ${ok} saved the owner's alert number`);

    console.log(`\n\x1b[32mLive database works.\x1b[0m\n`);
  } finally {
    // Always clean up, pass or fail.
    const rows = await db!`select id from businesses where owner_id = ${owner}`;
    for (const row of rows) {
      await db!`delete from businesses where id = ${String(row.id)} and owner_id = ${owner}`;
    }
    if (rows.length) console.log(`  ${ok} removed the ${rows.length} test row(s)\n`);
  }
}

main().catch((error) => {
  console.error(`\n  ${bad} ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
