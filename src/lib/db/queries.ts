import { randomUUID } from "node:crypto";
import type { Sql } from "../db";
import type {
  Booking,
  Business,
  Conversation,
  Faq,
  Message,
  Service,
  Workspace,
} from "../types";

/**
 * Every SQL statement in Octo, in one file.
 *
 * The rule that keeps one business's data away from another's is simple and
 * repeated everywhere: a query filters by `owner_id`, or by a `business_id`
 * that was itself looked up from `owner_id`. No id that arrives from a browser
 * is ever trusted as proof of ownership — it is only used to choose which of
 * *this owner's* rows to write.
 */

type Row = Record<string, unknown>;

/** Postgres timestamps arrive as Date or text depending on the driver. */
function iso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function isoOrNow(value: unknown): string {
  return iso(value) ?? new Date().toISOString();
}

function hours(value: unknown): Business["hours"] {
  if (!value) return {} as Business["hours"];
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as Business["hours"];
    } catch {
      return {} as Business["hours"];
    }
  }
  return value as Business["hours"];
}

function normalizeBusiness(row: Row): Business & { onboarded_at?: string | null } {
  return {
    ...(row as unknown as Business),
    whatsapp_number: (row.whatsapp_number as string | null) ?? null,
    whatsapp_phone_id: (row.whatsapp_phone_id as string | null) ?? null,
    notify_phone: (row.notify_phone as string | null) ?? null,
    hours: hours(row.hours),
    created_at: isoOrNow(row.created_at),
    onboarded_at: iso(row.onboarded_at),
  };
}

// ------------------------------------------------------------------ business

export async function businessForOwner(
  db: Sql,
  ownerId: string,
): Promise<(Business & { onboarded_at?: string | null }) | null> {
  const rows = await db<Row>`select * from businesses where owner_id = ${ownerId} limit 1`;
  return rows[0] ? normalizeBusiness(rows[0]) : null;
}

export async function businessById(db: Sql, id: string): Promise<Business | null> {
  const rows = await db<Row>`select * from businesses where id = ${id} limit 1`;
  return rows[0] ? normalizeBusiness(rows[0]) : null;
}

/** Which business owns a WhatsApp line. Used by the webhook only. */
export async function businessByPhoneId(db: Sql, phoneNumberId: string): Promise<Business | null> {
  const rows = await db<Row>`
    select * from businesses where whatsapp_phone_id = ${phoneNumberId} limit 1`;
  return rows[0] ? normalizeBusiness(rows[0]) : null;
}

// ----------------------------------------------------------------- workspace

export async function loadWorkspace(db: Sql, ownerId: string): Promise<Workspace | null> {
  const business = await businessForOwner(db, ownerId);
  if (!business) return null;

  const id = business.id;
  const [services, faqs, conversations, messages, bookings] = await Promise.all([
    db<Row>`select * from services where business_id = ${id}`,
    db<Row>`select * from faqs where business_id = ${id}`,
    db<Row>`select * from conversations where business_id = ${id} order by last_message_at desc`,
    db<Row>`select * from messages where business_id = ${id} order by created_at`,
    db<Row>`select * from bookings where business_id = ${id} order by starts_at`,
  ]);

  return {
    business,
    services: services as unknown as Service[],
    faqs: faqs as unknown as Faq[],
    conversations: conversations.map((row) => ({
      ...(row as unknown as Conversation),
      last_message_at: isoOrNow(row.last_message_at),
    })),
    messages: messages.map((row) => ({
      ...(row as unknown as Message),
      created_at: isoOrNow(row.created_at),
    })),
    bookings: bookings.map((row) => ({
      ...(row as unknown as Booking),
      conversation_id: (row.conversation_id as string | null) ?? null,
      starts_at: isoOrNow(row.starts_at),
    })),
    onboarded_at: business.onboarded_at ?? null,
  };
}

/**
 * Delete the rows the owner removed in the UI.
 *
 * One id at a time rather than `not (id = any($1))`, because the Neon HTTP
 * driver sends every parameter as JSON and an array parameter is not a text[]
 * there. The tables hold tens of rows, not millions, and each delete repeats
 * the business id so a stray id can only ever remove this owner's own row.
 */
async function deleteRemovedServices(db: Sql, businessId: string, keepIds: string[]) {
  const keep = new Set(keepIds);
  const rows = await db<{ id: string }>`select id from services where business_id = ${businessId}`;
  for (const row of rows) {
    if (!keep.has(row.id)) {
      await db`delete from services where id = ${row.id} and business_id = ${businessId}`;
    }
  }
}

async function deleteRemovedFaqs(db: Sql, businessId: string, keepIds: string[]) {
  const keep = new Set(keepIds);
  const rows = await db<{ id: string }>`select id from faqs where business_id = ${businessId}`;
  for (const row of rows) {
    if (!keep.has(row.id)) {
      await db`delete from faqs where id = ${row.id} and business_id = ${businessId}`;
    }
  }
}

async function deleteRemovedConversations(db: Sql, businessId: string, keepIds: string[]) {
  const keep = new Set(keepIds);
  const rows = await db<{ id: string }>`select id from conversations where business_id = ${businessId}`;
  for (const row of rows) {
    if (!keep.has(row.id)) {
      await db`delete from conversations where id = ${row.id} and business_id = ${businessId}`;
    }
  }
}

async function deleteRemovedMessages(db: Sql, businessId: string, keepIds: string[]) {
  const keep = new Set(keepIds);
  const rows = await db<{ id: string }>`select id from messages where business_id = ${businessId}`;
  for (const row of rows) {
    if (!keep.has(row.id)) {
      await db`delete from messages where id = ${row.id} and business_id = ${businessId}`;
    }
  }
}

async function deleteRemovedBookings(db: Sql, businessId: string, keepIds: string[]) {
  const keep = new Set(keepIds);
  const rows = await db<{ id: string }>`select id from bookings where business_id = ${businessId}`;
  for (const row of rows) {
    if (!keep.has(row.id)) {
      await db`delete from bookings where id = ${row.id} and business_id = ${businessId}`;
    }
  }
}

/**
 * Write the whole workspace, then read it back.
 *
 * The browser sends ids it made up (a new service, a new message) and may also
 * send a stale business id; the business id that wins is always the one this
 * owner already owns, so a forged id cannot move rows between businesses.
 */
export async function saveWorkspace(
  db: Sql,
  ownerId: string,
  workspace: Workspace,
): Promise<Workspace> {
  const existing = await businessForOwner(db, ownerId);
  const business: Business = {
    ...workspace.business,
    id: existing?.id ?? (await freeBusinessId(db, workspace.business.id)),
  };
  const onboardedAt = workspace.onboarded_at;

  if (existing) {
    await db`
      update businesses set
        name = ${business.name},
        type = ${business.type},
        location = ${business.location},
        whatsapp_number = ${business.whatsapp_number ?? null},
        whatsapp_phone_id = ${business.whatsapp_phone_id ?? null},
        whatsapp_connected = ${Boolean(business.whatsapp_connected)},
        tone = ${business.tone},
        language = ${business.language},
        plan = ${business.plan},
        notify_new_booking = ${Boolean(business.notify_new_booking)},
        notify_escalation = ${Boolean(business.notify_escalation)},
        notify_daily_summary = ${Boolean(business.notify_daily_summary)},
        hours = ${JSON.stringify(business.hours ?? {})}::jsonb,
        onboarded_at = ${onboardedAt ?? null}
      where id = ${business.id} and owner_id = ${ownerId}`;
  } else {
    await db`
      insert into businesses (
        id, owner_id, name, type, location, whatsapp_number, whatsapp_phone_id,
        whatsapp_connected, tone, language, plan, notify_new_booking,
        notify_escalation, notify_daily_summary, hours, onboarded_at
      ) values (
        ${business.id}, ${ownerId}, ${business.name}, ${business.type},
        ${business.location}, ${business.whatsapp_number ?? null},
        ${business.whatsapp_phone_id ?? null}, ${Boolean(business.whatsapp_connected)},
        ${business.tone}, ${business.language}, ${business.plan},
        ${Boolean(business.notify_new_booking)}, ${Boolean(business.notify_escalation)},
        ${Boolean(business.notify_daily_summary)},
        ${JSON.stringify(business.hours ?? {})}::jsonb, ${onboardedAt ?? null}
      )`;
  }

  const id = business.id;

  for (const service of workspace.services) {
    await db`
      insert into services (id, business_id, name, price, duration_min)
      values (${service.id}, ${id}, ${service.name}, ${service.price}, ${service.duration_min})
      on conflict (id) do update set
        name = excluded.name, price = excluded.price, duration_min = excluded.duration_min
      where services.business_id = ${id}`;
  }
  await deleteRemovedServices(db, id, workspace.services.map((row) => row.id));

  for (const faq of workspace.faqs) {
    await db`
      insert into faqs (id, business_id, question, answer, enabled)
      values (${faq.id}, ${id}, ${faq.question}, ${faq.answer}, ${Boolean(faq.enabled)})
      on conflict (id) do update set
        question = excluded.question, answer = excluded.answer, enabled = excluded.enabled
      where faqs.business_id = ${id}`;
  }
  await deleteRemovedFaqs(db, id, workspace.faqs.map((row) => row.id));

  for (const conversation of workspace.conversations) {
    await db`
      insert into conversations (
        id, business_id, customer_name, customer_phone, last_message_at,
        ai_paused, needs_attention, unread
      ) values (
        ${conversation.id}, ${id}, ${conversation.customer_name},
        ${conversation.customer_phone}, ${conversation.last_message_at},
        ${Boolean(conversation.ai_paused)}, ${Boolean(conversation.needs_attention)},
        ${conversation.unread ?? 0}
      )
      on conflict (id) do update set
        customer_name = excluded.customer_name,
        customer_phone = excluded.customer_phone,
        last_message_at = excluded.last_message_at,
        ai_paused = excluded.ai_paused,
        needs_attention = excluded.needs_attention,
        unread = excluded.unread
      where conversations.business_id = ${id}`;
  }
  await deleteRemovedConversations(db, id, workspace.conversations.map((row) => row.id));

  for (const message of workspace.messages) {
    await db`
      insert into messages (id, business_id, conversation_id, author, body, created_at)
      values (
        ${message.id}, ${id}, ${message.conversation_id}, ${message.author},
        ${message.body}, ${message.created_at}
      )
      on conflict (id) do update set body = excluded.body
      where messages.business_id = ${id}`;
  }
  await deleteRemovedMessages(db, id, workspace.messages.map((row) => row.id));

  for (const booking of workspace.bookings) {
    await db`
      insert into bookings (
        id, business_id, conversation_id, customer_name, customer_phone,
        service_name, price, starts_at, duration_min, status, created_by
      ) values (
        ${booking.id}, ${id}, ${booking.conversation_id ?? null},
        ${booking.customer_name}, ${booking.customer_phone}, ${booking.service_name},
        ${booking.price}, ${booking.starts_at}, ${booking.duration_min},
        ${booking.status}, ${booking.created_by}
      )
      on conflict (id) do update set
        conversation_id = excluded.conversation_id,
        customer_name = excluded.customer_name,
        customer_phone = excluded.customer_phone,
        service_name = excluded.service_name,
        price = excluded.price,
        starts_at = excluded.starts_at,
        duration_min = excluded.duration_min,
        status = excluded.status,
        created_by = excluded.created_by
      where bookings.business_id = ${id}`;
  }
  await deleteRemovedBookings(db, id, workspace.bookings.map((row) => row.id));

  return (await loadWorkspace(db, ownerId)) ?? { ...workspace, business, onboarded_at: onboardedAt };
}

/**
 * An id no other business is using.
 *
 * A brand-new browser starts with the placeholder id "biz_new", and two people
 * setting up on the same day would otherwise collide on the primary key. The
 * placeholder is used when it is free, so the common case keeps its id.
 */
async function freeBusinessId(db: Sql, wanted: string): Promise<string> {
  const candidate = wanted.trim() || `biz_${randomUUID().slice(0, 8)}`;
  const taken = await db`select 1 from businesses where id = ${candidate} limit 1`;
  return taken.length ? `biz_${randomUUID().replaceAll("-", "").slice(0, 12)}` : candidate;
}

// ------------------------------------------------------------ owner alert no.

export async function setOwnerPhone(db: Sql, ownerId: string, phone: string | null) {
  await db`update businesses set notify_phone = ${phone} where owner_id = ${ownerId}`;
}

/**
 * Record that Meta has activated a line for this owner.
 * Scoped by owner_id, and only when the saved id is the one just activated, so
 * a stale tab cannot switch a different number on.
 */
export async function markLineActivated(db: Sql, ownerId: string, phoneNumberId: string) {
  await db`
    update businesses set whatsapp_connected = true
    where owner_id = ${ownerId} and whatsapp_phone_id = ${phoneNumberId}`;
}

// ------------------------------------------------------- conversations + chat

export async function findConversation(
  db: Sql,
  businessId: string,
  customerPhone: string,
): Promise<Conversation | null> {
  const rows = await db<Row>`
    select * from conversations
    where business_id = ${businessId} and customer_phone = ${customerPhone}
    order by last_message_at desc limit 1`;
  if (!rows[0]) return null;
  return {
    ...(rows[0] as unknown as Conversation),
    last_message_at: isoOrNow(rows[0].last_message_at),
  };
}

export async function insertConversation(db: Sql, conversation: Conversation) {
  await db`
    insert into conversations (
      id, business_id, customer_name, customer_phone, last_message_at,
      ai_paused, needs_attention, unread
    ) values (
      ${conversation.id}, ${conversation.business_id}, ${conversation.customer_name},
      ${conversation.customer_phone}, ${conversation.last_message_at},
      ${Boolean(conversation.ai_paused)}, ${Boolean(conversation.needs_attention)},
      ${conversation.unread}
    )
    on conflict (id) do nothing`;
}

export async function insertMessage(db: Sql, message: Message) {
  await db`
    insert into messages (id, business_id, conversation_id, author, body, created_at)
    values (
      ${message.id}, ${message.business_id}, ${message.conversation_id},
      ${message.author}, ${message.body}, ${message.created_at}
    )`;
}

export async function updateConversation(
  db: Sql,
  id: string,
  patch: { unread?: number; last_message_at?: string; needs_attention?: boolean },
) {
  if (patch.unread === undefined && patch.last_message_at === undefined && patch.needs_attention === undefined) {
    return;
  }
  const unread = patch.unread ?? null;
  const lastMessageAt = patch.last_message_at ?? null;
  const needsAttention = patch.needs_attention ?? null;
  await db`
    update conversations set
      unread = coalesce(${unread}::int, unread),
      last_message_at = coalesce(${lastMessageAt}::timestamptz, last_message_at),
      needs_attention = coalesce(${needsAttention}::boolean, needs_attention)
    where id = ${id}`;
}

// ----------------------------------------------------------- assistant inputs

export async function listFaqs(db: Sql, businessId: string): Promise<Faq[]> {
  const rows = await db<Row>`
    select * from faqs where business_id = ${businessId} and enabled`;
  return rows as unknown as Faq[];
}

export async function listServices(db: Sql, businessId: string): Promise<Service[]> {
  const rows = await db<Row>`select * from services where business_id = ${businessId}`;
  return rows as unknown as Service[];
}

export async function insertBooking(
  db: Sql,
  input: {
    id: string;
    business_id: string;
    conversation_id: string | null;
    customer_name: string;
    customer_phone: string;
    service_name: string;
    price: number;
    starts_at: string;
    duration_min: number;
  },
) {
  await db`
    insert into bookings (
      id, business_id, conversation_id, customer_name, customer_phone,
      service_name, price, starts_at, duration_min, status, created_by
    ) values (
      ${input.id}, ${input.business_id}, ${input.conversation_id},
      ${input.customer_name}, ${input.customer_phone}, ${input.service_name},
      ${input.price}, ${input.starts_at}, ${input.duration_min}, 'pending', 'ai'
    )`;
}

// ------------------------------------------------------------------- readings

/** The newest customer or assistant message, for the Settings checklist. */
export async function lastMessageAt(db: Sql, ownerId: string): Promise<string | null> {
  const rows = await db<{ created_at: unknown }>`
    select m.created_at from messages m
    join businesses b on b.id = m.business_id
    where b.owner_id = ${ownerId}
    order by m.created_at desc limit 1`;
  return iso(rows[0]?.created_at);
}

// ------------------------------------------------------------------ cron jobs

export async function confirmedBookingsBetween(db: Sql, start: string, end: string) {
  const rows = await db<Row>`
    select id, business_id, customer_name, customer_phone, service_name, starts_at
    from bookings
    where status = 'confirmed'
      and reminder_sent_at is null
      and starts_at >= ${start} and starts_at < ${end}
    order by starts_at`;
  return rows.map((row) => ({
    id: String(row.id),
    business_id: String(row.business_id),
    customer_name: String(row.customer_name),
    customer_phone: String(row.customer_phone),
    service_name: String(row.service_name),
    starts_at: isoOrNow(row.starts_at),
  }));
}

export async function markReminderSent(db: Sql, bookingId: string) {
  await db`update bookings set reminder_sent_at = now() where id = ${bookingId}`;
}

export async function summaryBusinesses(db: Sql): Promise<Business[]> {
  const rows = await db<Row>`
    select * from businesses
    where notify_daily_summary and notify_phone is not null`;
  return rows.map(normalizeBusiness);
}

export async function countsFor(db: Sql, businessId: string, start: string, end: string) {
  const rows = await db<{
    bookings: number;
    confirmed: number;
    messages: number;
    waiting: number;
  }>`
    select
      (select count(*) from bookings
        where business_id = ${businessId}
          and starts_at >= ${start} and starts_at < ${end})::int as bookings,
      (select count(*) from bookings
        where business_id = ${businessId} and status = 'confirmed'
          and starts_at >= ${start} and starts_at < ${end})::int as confirmed,
      (select count(*) from messages
        where business_id = ${businessId} and author = 'customer'
          and created_at >= ${start} and created_at < ${end})::int as messages,
      (select count(*) from conversations
        where business_id = ${businessId} and needs_attention)::int as waiting`;
  const row = rows[0];
  return {
    bookings: Number(row?.bookings ?? 0),
    confirmed: Number(row?.confirmed ?? 0),
    messages: Number(row?.messages ?? 0),
    waiting: Number(row?.waiting ?? 0),
  };
}

// -------------------------------------------------- per-shop Meta credentials

export async function getSealedToken(db: Sql, businessId: string): Promise<string | null> {
  const rows = await db<{ token_cipher: string }>`
    select token_cipher from whatsapp_credentials where business_id = ${businessId} limit 1`;
  return rows[0]?.token_cipher ?? null;
}

export async function putSealedToken(db: Sql, businessId: string, cipher: string) {
  await db`
    insert into whatsapp_credentials (business_id, token_cipher, updated_at)
    values (${businessId}, ${cipher}, now())
    on conflict (business_id) do update set
      token_cipher = excluded.token_cipher, updated_at = now()`;
}

export async function deleteSealedToken(db: Sql, businessId: string) {
  await db`delete from whatsapp_credentials where business_id = ${businessId}`;
}

// --------------------------------------------------------------------- health

/**
 * Which tables exist. `to_regclass` answers null instead of throwing when a
 * table is missing, so one query can report both without a failed request.
 */
export async function probeSchema(db: Sql) {
  const rows = await db<{ businesses: string | null; credentials: string | null }>`
    select to_regclass('public.businesses')::text as businesses,
           to_regclass('public.whatsapp_credentials')::text as credentials`;
  return {
    businesses: Boolean(rows[0]?.businesses),
    credentials: Boolean(rows[0]?.credentials),
  };
}
