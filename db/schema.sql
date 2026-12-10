-- Octo database schema — plain Postgres (Neon)
--
-- Run this once in the Neon SQL editor (or paste it into the Neon console's
-- "SQL Editor" for your project). It is safe to run again: every statement is
-- idempotent, so a second run changes nothing and deletes nothing.
--
-- Design notes
--  * Every row is owned through businesses.owner_id, which is the WorkOS user
--    id (text, e.g. "user_01H…").
--  * Ids are text, not uuid: the app generates short readable ids such as
--    "biz_malaika" and "msg_9f2c1a7b" on the client and on the server. Nothing
--    has to round-trip through the database to get one.
--  * There is no row-level security. The browser never talks to Postgres: all
--    reads and writes go through Next.js route handlers that scope every query
--    by the signed-in owner. Only the server holds DATABASE_URL.

-- ---------------------------------------------------------------- tables

create table if not exists businesses (
  id text primary key,
  owner_id text not null,
  name text not null default '',
  type text not null default 'other'
    check (type in ('salon', 'clinic', 'school', 'shop', 'restaurant', 'other')),
  location text not null default '',
  whatsapp_number text,
  whatsapp_phone_id text unique,
  whatsapp_connected boolean not null default false,
  tone text not null default 'friendly'
    check (tone in ('friendly', 'professional', 'casual')),
  language text not null default 'english'
    check (language in ('english', 'swahili', 'mixed')),
  plan text not null default 'starter'
    check (plan in ('starter', 'growth', 'pro')),
  notify_new_booking boolean not null default true,
  notify_escalation boolean not null default true,
  notify_daily_summary boolean not null default false,
  -- The owner's personal number for alerts. Separate from whatsapp_number:
  -- a business line cannot message itself.
  notify_phone text,
  hours jsonb not null default '{}'::jsonb,
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

-- One business per owner in v1. The app looks a business up by owner_id, so a
-- second row for the same owner could never be reached anyway.
create unique index if not exists businesses_owner_idx on businesses (owner_id);

create table if not exists services (
  id text primary key,
  business_id text not null references businesses (id) on delete cascade,
  name text not null,
  price integer not null default 0,
  duration_min integer not null default 30
);

create table if not exists faqs (
  id text primary key,
  business_id text not null references businesses (id) on delete cascade,
  question text not null default '',
  answer text not null default '',
  enabled boolean not null default true
);

create table if not exists conversations (
  id text primary key,
  business_id text not null references businesses (id) on delete cascade,
  customer_name text not null default 'Customer',
  customer_phone text not null,
  last_message_at timestamptz not null default now(),
  ai_paused boolean not null default false,
  needs_attention boolean not null default false,
  unread integer not null default 0
);

create index if not exists conversations_business_idx
  on conversations (business_id, last_message_at desc);
create index if not exists conversations_phone_idx
  on conversations (business_id, customer_phone);

create table if not exists messages (
  id text primary key,
  business_id text not null references businesses (id) on delete cascade,
  conversation_id text not null references conversations (id) on delete cascade,
  author text not null check (author in ('customer', 'ai', 'owner')),
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_idx
  on messages (conversation_id, created_at);

create table if not exists bookings (
  id text primary key,
  business_id text not null references businesses (id) on delete cascade,
  conversation_id text references conversations (id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  service_name text not null,
  price integer not null default 0,
  starts_at timestamptz not null,
  duration_min integer not null default 30,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'cancelled', 'completed')),
  created_by text not null default 'ai' check (created_by in ('ai', 'owner')),
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists bookings_business_idx on bookings (business_id, starts_at);

-- ------------------------------------------------- per-shop Meta token

-- A shop that brings its own Meta app hands us its own access token. It is
-- sealed with AES-256-GCM using OCTO_SECRET_KEY before it ever reaches this
-- table, so the column holds ciphertext only. Only the server reads it, and it
-- is never sent back to a browser.
create table if not exists whatsapp_credentials (
  business_id text primary key references businesses (id) on delete cascade,
  token_cipher text not null,
  updated_at timestamptz not null default now()
);
