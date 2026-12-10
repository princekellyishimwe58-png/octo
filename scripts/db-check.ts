#!/usr/bin/env node
/**
 * npm run db:check
 *
 * Runs db/schema.sql and every query in src/lib/db/queries.ts against a real
 * Postgres engine (PGlite — Postgres compiled to WebAssembly, in memory).
 *
 * The point is to prove three things without needing a Neon account:
 *   1. the schema is valid Postgres and safe to run twice;
 *   2. the workspace save/load round-trip keeps ids, timestamps and nulls;
 *   3. one owner's ids cannot be used to read or overwrite another owner's rows.
 */

import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "../src/lib/db";
import {
  businessByPhoneId,
  businessForOwner,
  confirmedBookingsBetween,
  countsFor,
  deleteSealedToken,
  findConversation,
  getSealedToken,
  insertBooking,
  insertConversation,
  insertMessage,
  lastMessageAt,
  listFaqs,
  listServices,
  loadWorkspace,
  markReminderSent,
  probeSchema,
  putSealedToken,
  saveWorkspace,
  setOwnerPhone,
  summaryBusinesses,
  updateConversation,
} from "../src/lib/db/queries";
import type { Workspace } from "../src/lib/types";

const db = new PGlite();
let checks = 0;

function ok(label: string) {
  checks += 1;
  console.log(`  \x1b[32m✓\x1b[0m ${label}`);
}

/** Adapt PGlite to the tagged-template interface the app uses. */
const sql: Sql = async (strings, ...values) => {
  let text = "";
  const params: unknown[] = [];
  strings.forEach((chunk, index) => {
    text += chunk;
    if (index < values.length) {
      params.push(values[index]);
      text += `$${params.length}`;
    }
  });
  const result = await db.query(text, params);
  return result.rows as never;
};

function workspaceFor(id: string, ownerHint: string): Workspace {
  const now = new Date("2026-03-01T09:00:00.000Z").toISOString();
  return {
    business: {
      id,
      name: `Shop ${ownerHint}`,
      type: "salon",
      location: "Nairobi",
      whatsapp_number: "+254712345678",
      whatsapp_phone_id: null,
      whatsapp_connected: false,
      tone: "friendly",
      language: "english",
      plan: "starter",
      notify_new_booking: true,
      notify_escalation: true,
      notify_daily_summary: false,
      notify_phone: null,
      hours: {
        mon: { open: "09:00", close: "18:00", closed: false },
      } as Workspace["business"]["hours"],
      created_at: now,
    },
    services: [
      { id: `svc_${ownerHint}_1`, business_id: id, name: "Braids", price: 2500, duration_min: 120 },
      { id: `svc_${ownerHint}_2`, business_id: id, name: "Wash", price: 800, duration_min: 30 },
    ],
    faqs: [
      { id: `faq_${ownerHint}_1`, business_id: id, question: "Where?", answer: "Nairobi", enabled: true },
    ],
    conversations: [
      {
        id: `conv_${ownerHint}`,
        business_id: id,
        customer_name: "Wanjiku",
        customer_phone: "+254700000001",
        last_message_at: now,
        ai_paused: false,
        needs_attention: false,
        unread: 1,
      },
    ],
    messages: [
      {
        id: `msg_${ownerHint}`,
        business_id: id,
        conversation_id: `conv_${ownerHint}`,
        author: "customer",
        body: "Hi, how much are braids?",
        created_at: now,
      },
    ],
    bookings: [
      {
        id: `bk_${ownerHint}`,
        business_id: id,
        conversation_id: `conv_${ownerHint}`,
        customer_name: "Wanjiku",
        customer_phone: "+254700000001",
        service_name: "Braids",
        price: 2500,
        starts_at: "2026-03-02T10:00:00.000Z",
        duration_min: 120,
        status: "pending",
        created_by: "ai",
      },
    ],
    onboarded_at: now,
  };
}

async function main() {
  console.log("\nOcto database check (PGlite / real Postgres)\n");
  const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");

  await db.exec(schema);
  ok("db/schema.sql runs on Postgres");

  await db.exec(schema);
  ok("db/schema.sql is safe to run twice");

  const tables = await probeSchema(sql);
  assert.equal(tables.businesses, true);
  assert.equal(tables.credentials, true);
  ok("probeSchema sees both tables");

  // ---------------------------------------------------------- first save
  const ownerA = "user_A";
  await saveWorkspace(sql, ownerA, workspaceFor("biz_new", "a"));
  const loadedA = await loadWorkspace(sql, ownerA);
  assert.ok(loadedA, "workspace should exist after first save");
  assert.equal(loadedA.business.id, "biz_new");
  assert.equal(loadedA.services.length, 2);
  assert.equal(loadedA.faqs.length, 1);
  assert.equal(loadedA.conversations.length, 1);
  assert.equal(loadedA.messages.length, 1);
  assert.equal(loadedA.bookings.length, 1);
  assert.equal(loadedA.onboarded_at, "2026-03-01T09:00:00.000Z");
  assert.deepEqual(loadedA.business.hours, { mon: { open: "09:00", close: "18:00", closed: false } });
  ok("first save creates the business and every child row");

  // --------------------------------------------------- edit, add, remove
  const edited = structuredClone(loadedA);
  edited.business.name = "Renamed Salon";
  edited.business.notify_phone = "+254799999999";
  edited.services = edited.services.slice(0, 1);
  edited.messages.push({
    id: "msg_a_2",
    business_id: "biz_new",
    conversation_id: "conv_a",
    author: "ai",
    body: "Braids are KSh 2,500.",
    created_at: "2026-03-01T09:01:00.000Z",
  });
  // The client never sends notify_phone through the workspace; it has its own
  // endpoint. That endpoint must still be the one that works.
  const workspaceToSave = { ...edited, business: { ...edited.business, notify_phone: null } };
  await saveWorkspace(sql, ownerA, workspaceToSave);
  await setOwnerPhone(sql, ownerA, "+254799999999");

  const reloaded = await loadWorkspace(sql, ownerA);
  assert.ok(reloaded);
  assert.equal(reloaded.business.name, "Renamed Salon");
  assert.equal(reloaded.services.length, 1, "the deleted service is gone");
  assert.equal(reloaded.messages.length, 2);
  assert.equal(reloaded.business.notify_phone, "+254799999999");
  ok("second save updates, inserts and deletes without touching other rows");

  // ------------------------------------------------------ a second owner
  const ownerB = "user_B";
  await saveWorkspace(sql, ownerB, workspaceFor("biz_new", "b"));
  const loadedB = await loadWorkspace(sql, ownerB);
  assert.ok(loadedB);
  assert.notEqual(loadedB.business.id, "biz_new", "a taken id is replaced, not shared");
  assert.equal(loadedB.services.length, 2, "owner B's own rows, not A's");
  assert.equal(loadedB.business.name, "Shop b");
  assert.equal((await loadWorkspace(sql, ownerA))?.business.name, "Renamed Salon");
  ok("two owners are isolated from each other");

  // ------------------------------------------- forged ids cannot move rows
  const forged = structuredClone(loadedA);
  forged.business.id = loadedB.business.id; // explicitly claims B's business
  forged.business.name = "Owner A rename";
  forged.services[0] = {
    ...forged.services[0],
    id: "svc_b_1", // a row that belongs to B
    name: "Stolen",
  };
  await saveWorkspace(sql, ownerA, forged);
  const afterForgeOwnerB = await loadWorkspace(sql, ownerB);
  assert.ok(afterForgeOwnerB);
  assert.equal(afterForgeOwnerB.business.name, "Shop b", "A's save must not rename B's business");
  assert.equal(
    afterForgeOwnerB.services.find((row) => row.id === "svc_b_1")?.name,
    "Braids",
    "A's save must not overwrite B's service",
  );
  ok("a forged business/service id cannot write another owner's rows");

  const businessA = await businessForOwner(sql, ownerA);
  assert.ok(businessA);
  // A forged id is ignored, so the write lands on A's own business instead.
  assert.equal(businessA.name, "Owner A rename");

  // ------------------------------------------------------- webhook helpers
  await db.query(`update businesses set whatsapp_phone_id = $1, whatsapp_connected = true where id = $2`, [
    "1433371373195279",
    businessA.id,
  ]);
  const routed = await businessByPhoneId(sql, "1433371373195279");
  assert.equal(routed?.id, businessA.id);
  ok("the webhook finds the business by phone number id");

  const conversation =
    (await findConversation(sql, businessA.id, "+254711111111")) ??
    ({
      id: "conv_live",
      business_id: businessA.id,
      customer_name: "Brian",
      customer_phone: "+254711111111",
      last_message_at: new Date().toISOString(),
      ai_paused: false,
      needs_attention: false,
      unread: 0,
    } as const);
  await insertConversation(sql, { ...conversation });
  await insertMessage(sql, {
    id: "msg_live_1",
    business_id: businessA.id,
    conversation_id: conversation.id,
    author: "customer",
    body: "Do you open on Sunday?",
    created_at: new Date().toISOString(),
  });
  await updateConversation(sql, conversation.id, { unread: 3, needs_attention: true });
  const liveConversation = await findConversation(sql, businessA.id, "+254711111111");
  assert.equal(liveConversation?.unread, 3);
  assert.equal(liveConversation?.needs_attention, true);
  ok("incoming messages and conversation flags are stored");

  const services = await listServices(sql, businessA.id);
  const faqs = await listFaqs(sql, businessA.id);
  assert.equal(services.length, 1);
  assert.equal(faqs.length, 1);

  await insertBooking(sql, {
    id: "bk_live",
    business_id: businessA.id,
    conversation_id: conversation.id,
    customer_name: "Brian",
    customer_phone: "+254711111111",
    service_name: "Braids",
    price: 2500,
    starts_at: "2026-03-05T08:00:00.000Z",
    duration_min: 120,
  });
  const due = await confirmedBookingsBetween(
    sql,
    "2026-03-04T00:00:00.000Z",
    "2026-03-06T00:00:00.000Z",
  );
  assert.equal(due.length, 0, "only confirmed bookings are reminded");
  await db.query(`update bookings set status = 'confirmed' where id = 'bk_live'`);
  const confirmed = await confirmedBookingsBetween(
    sql,
    "2026-03-04T00:00:00.000Z",
    "2026-03-06T00:00:00.000Z",
  );
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].business_id, businessA.id);
  await markReminderSent(sql, "bk_live");
  const afterReminder = await confirmedBookingsBetween(
    sql,
    "2026-03-04T00:00:00.000Z",
    "2026-03-06T00:00:00.000Z",
  );
  assert.equal(afterReminder.length, 0, "a reminded booking is not reminded twice");
  ok("the reminder job finds tomorrow's confirmed bookings exactly once");

  const counts = await countsFor(sql, businessA.id, "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z");
  assert.equal(counts.bookings, 2);
  assert.equal(counts.confirmed, 1);
  assert.equal(counts.messages, 2, "only customer messages are counted");
  assert.equal(counts.waiting, 1);
  ok("the daily summary counts are correct");

  await db.query(
    `update businesses set notify_daily_summary = true, notify_phone = '+254799999999' where id = $1`,
    [businessA.id],
  );
  const summary = await summaryBusinesses(sql);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].id, businessA.id);
  ok("the daily summary only messages businesses that asked for it");

  const newest = await lastMessageAt(sql, ownerA);
  assert.ok(newest && newest >= "2026-03-01T09:01:00.000Z");
  ok("the settings checklist can read the newest message");

  // ------------------------------------------------------- sealed token row
  await putSealedToken(sql, businessA.id, "v1.iv.tag.cipher");
  assert.equal(await getSealedToken(sql, businessA.id), "v1.iv.tag.cipher");
  await putSealedToken(sql, businessA.id, "v1.iv.tag.cipher2");
  assert.equal(await getSealedToken(sql, businessA.id), "v1.iv.tag.cipher2");
  await deleteSealedToken(sql, businessA.id);
  assert.equal(await getSealedToken(sql, businessA.id), null);
  ok("a shop's own token is stored once, replaced, and removable");

  // ------------------------------------------------------------- session cookie
  // The sign-in cookie is the only thing standing between two owners' data, so
  // check that it is signed, that a tampered one is refused, and that an
  // expired one is refused too.
  process.env.OCTO_SECRET_KEY = "ab".repeat(32);
  const { createSessionToken, readSessionToken } = await import("../src/lib/session");

  const token = createSessionToken({ id: "user_A", email: "a@example.com" });
  assert.ok(token, "a token is produced when the key exists");
  assert.equal(readSessionToken(token)?.id, "user_A");
  ok("a session cookie round-trips");

  const [payload, signature] = token.split(".");
  const flipped = signature.slice(0, -2) + (signature.endsWith("AA") ? "BB" : "AA");
  assert.equal(readSessionToken(`${payload}.${flipped}`), null);

  const swapped = Buffer.from(
    JSON.stringify({ sub: "user_B", email: "b@example.com", exp: 9_999_999_999 }),
  ).toString("base64url");
  assert.equal(readSessionToken(`${swapped}.${signature}`), null, "payload edits break the signature");
  ok("a tampered session cookie is refused");

  const expired = Buffer.from(
    JSON.stringify({ sub: "user_A", email: "a@example.com", exp: 1 }),
  ).toString("base64url");
  // Sign the expired payload properly: an old cookie must fail on time, not luck.
  const { createHmac } = await import("node:crypto");
  const expiredSignature = createHmac("sha256", Buffer.from("ab".repeat(32), "hex"))
    .update(`octo.session.v1.${expired}`)
    .digest("base64url");
  assert.equal(readSessionToken(`${expired}.${expiredSignature}`), null);
  ok("an expired session cookie is refused");

  assert.equal(readSessionToken(undefined), null);
  delete process.env.OCTO_SECRET_KEY;
  assert.equal(createSessionToken({ id: "user_A", email: "a@example.com" }), null);
  ok("no server key means no session at all");

  console.log(`\n\x1b[32mPASS\x1b[0m — ${checks} checks\n`);
  await db.close();
}

main().catch(async (error) => {
  console.error("\n\x1b[31mFAIL\x1b[0m", error);
  await db.close().catch(() => undefined);
  process.exit(1);
});
