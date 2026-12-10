# Octo

A calm dashboard where a small business owner in Kenya sets up an AI assistant
that answers customers on WhatsApp — and stays in control of it.

Built with Next.js (App Router) + Tailwind CSS, with hand-rolled shadcn-style
primitives, Neon Postgres for data, WorkOS AuthKit for sign-in, and the
WhatsApp Business Cloud API for messaging. The LLM is swappable through n8n or any OpenAI-compatible endpoint.

---

## Run it in 2 minutes (demo mode, no keys needed)

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. With no `.env.local` you are in **demo mode**:

- Everything is saved in the browser (`localStorage`), so you can click around freely.
- "Test my assistant" and "Preview reply" run the built-in grounded engine — no LLM key required.
- Nothing is sent to WhatsApp; the app tells you so instead of pretending.

Two ways in:

1. **"Skip for now"** on the setup screen, then **Settings → Reset sample data** —
   loads *Malaika Hair Studio*, a full demo salon with chats, bookings and a week of history.
2. **Build your own business** through the 4-step wizard (about 2 minutes).

The **light theme is the default**; the sun/moon toggle in the sidebar (desktop)
or top bar (mobile) switches to dark and remembers your choice.

---

## Folder structure

```
src/
  app/
    page.tsx                  landing → /home
    login/page.tsx            sign in (WorkOS email code) + "Explore with sample data"
    onboarding/page.tsx       4-step wizard + "Your assistant is live"
    (app)/
      layout.tsx              sidebar shell, onboarding guard, skeletons
      home/page.tsx           4 big cards + weekly line chart
      conversations/page.tsx  WhatsApp-style inbox, take over / hand back
      bookings/page.tsx       calendar + list, confirm / reschedule / cancel
      replies/page.tsx        FAQ editor, tone + language, preview reply
      settings/page.tsx       profile, hours, notifications, plan, reset
    api/
      whatsapp/webhook/route.ts   Meta verification + inbound messages → AI reply
      whatsapp/send/route.ts      outbound messages (confirmations, reminders)
      whatsapp/test/route.ts      "Test it" button during onboarding
      whatsapp/verify/route.ts    "Check with Meta" — read-only ID check
      whatsapp/credentials/route.ts a shop's own Meta token, sealed at rest
      whatsapp/health/route.ts    which server variables exist, for the checklist
      assistant/reply/route.ts    one reply endpoint (LLM, then local fallback)
      owner-alerts/route.ts       saves the owner's personal alert number
      workspace/route.ts          the only way the browser reads/writes data
      auth/sign-in/route.ts       sends the browser to WorkOS
      auth/callback/route.ts      turns WorkOS' one-time code into a session
      auth/sign-out/route.ts      clears the session cookie
      auth/status/route.ts        "is sign-in configured, am I signed in?"
      cron/reminders/route.ts     daily reminder to tomorrow's customers
      cron/daily-summary/route.ts one evening wrap-up per business
  components/                 app shell, cards, chart, dialogs, UI primitives
  lib/
    types.ts                  the 6 tables, 1:1 with db/schema.sql
    sample-data.ts            demo salon + empty workspace
    templates.ts              starter services & FAQs per business type
    assistant.ts              grounded reply engine + optional LLM call
    repo.ts / store.tsx       one data interface; localStorage or /api/workspace
    analytics.ts              dashboard numbers
    whatsapp.ts               Cloud API helpers (per-business lines)
    whatsapp-server.ts        which line a business sends from
    crypto.ts                 seals a shop's own token (AES-256-GCM)
    cron-auth.ts              Bearer check shared by both cron jobs
    db.ts                     the Neon connection (tagged-template SQL)
    db/queries.ts             every SQL statement, in one place
    auth.ts                   WorkOS sign-in
    session.ts                the signed "you are signed in" cookie
db/schema.sql                 tables (plain Postgres, run once in Neon)
```

### How data flows

Every screen talks to one hook: `useOcto()` from `src/lib/store.tsx`.
That store calls `src/lib/repo.ts`, which writes through `/api/workspace` when a
database exists and to the browser otherwise. Screens never know the difference.

The browser never touches Postgres: `DATABASE_URL` stays on the server, and
every query in `src/lib/db/queries.ts` is scoped to the owner in the signed
cookie. That replaces the row-level security Supabase used to provide.

---

## Going live

Already deployed and only finishing the setup? **[START-HERE.md](START-HERE.md)**
is the five-step, plain-language version. Then `npm run setup` at any point
prints exactly what the live deployment is still missing.

1. Copy the env file and fill in what you have:

   ```bash
   cp .env.example .env.local
   ```

2. **Neon** — create a free project, run `db/schema.sql` in its SQL editor,
   then add `DATABASE_URL` (the pooled connection string). Neon scales to zero
   when idle and wakes on the next query; it never asks you to un-pause it and
   never deletes a project for being quiet.

3. **WorkOS** — create a free project, add
   `https://your-domain/api/auth/callback` under **Redirects**, then set
   `WORKOS_CLIENT_ID`, `WORKOS_API_KEY`, `NEXT_PUBLIC_APP_URL` and
   `OCTO_SECRET_KEY` (`npm run secrets` prints one). Sign-in is an email plus a
   six-digit code, hosted by WorkOS; Octo keeps only a signed cookie.

4. **WhatsApp** — in Meta's app dashboard, add the webhook
   `https://your-domain/api/whatsapp/webhook` with your `WHATSAPP_VERIFY_TOKEN`,
   subscribe to `messages`, and put the phone number id + access token in `.env.local`.
   Then open the app → **Settings → WhatsApp** and paste the same phone number id
   there: that is what tells the webhook which business an incoming message
   belongs to. `Check with Meta` confirms the id before you connect.
   Step-by-step: [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md).

5. **LLM** — either set `N8N_WEBHOOK_URL` / `LLM_API_URL` (a proxy that accepts
   `{ system, message, history, provider, model }` and returns `{ reply, confident, booking? }`),
   or just set `LLM_API_KEY` plus `LLM_PROVIDER` (`openai`, `groq`, `gemini`,
   `openrouter` or `deepseek`) and optionally `LLM_MODEL` — Octo then calls that
   provider's OpenAI-compatible chat endpoint directly, asking for
   `{ reply, confident, booking }` JSON. If the provider is slow, down or unset,
   the grounded local engine answers instead, so a customer is never ignored.

6. **Vercel** — push the repo, add the same variables, and deploy. `vercel.json`
   schedules the reminder job and the evening summary; both refuse to run until
   `CRON_SECRET` is set, because they message real customers.

---

## How to test it, stage by stage

**Setup (onboarding)** — Open the app on a phone-sized window (360px wide).
Tap through the four steps: name/type/location → hours/prices → questions →
WhatsApp number. Answers autosave as a draft, so a refresh mid-way keeps your place.
Finish on "Your assistant is live".

**Conversations** — Pick a chat on the left (stacked on mobile). Messages are
labelled **AI** or **You** and grouped by day. Tap **Take over** — the AI pauses,
a reply box appears, and your message shows as "You". **Hand back to AI** resumes it.

**Bookings** — Calendar dots mark days with bookings. Use **Confirm**,
**Reschedule** or **Cancel**; each change asks before doing anything destructive and
tells you whether the customer was messaged on WhatsApp.

**Replies** — Edit a question or answer: notice the small **Saved** pill.
Change tone or language, then type into "Preview reply" and press **Preview** to see
the exact answer. Ask something the business hasn't covered ("Do you do bridal
makeup?") and the assistant says a person will follow up instead of inventing an answer.

**Dashboard** — Four cards (messages, bookings, AI answers, needs your reply) and a
7-day line chart. **Test my assistant** opens a practice chat that never touches WhatsApp.

**Offline behaviour** — Turn off the network and keep editing: changes stay on the
device and the app says it could not save rather than losing them.

---

## Assumptions made

- **Demo mode first.** With no keys, the app is a fully clickable prototype saved on
  the device. This keeps the first-run experience under 10 minutes, with no setup.
- **One business per account, one WhatsApp line per business.** Each business
  sends from the phone number ID saved in Settings, so two customers never share
  a number. Multi-user teams, payments and voice notes stay out of scope for v1.
- **The AI answers only from the owner's own words.** Prices, hours and FAQs come from
  the database; anything unmatched escalates to the owner and flags the chat.
- **Swahili/mixed language** switches greetings and the escalation line; the FAQ text
  itself is whatever the owner wrote.
- **Reminders run once a day** (Vercel Cron at 05:00 UTC) rather than per-booking timers.

## Scripts

```bash
npm run dev        # local dev server
npm run build      # production build
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm run db:check   # run db/schema.sql + every query on a real Postgres (PGlite)
npm run smoke      # check a deployed URL (default: production); no login needed
npm run setup      # "what is still missing?" — a ✓/✖ list for the live deployment
npm run secrets    # print a ready-to-paste WHATSAPP_VERIFY_TOKEN + CRON_SECRET
```
