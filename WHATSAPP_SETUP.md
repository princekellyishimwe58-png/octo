# WhatsApp go-live checklist

The server side is done: secrets are in Vercel, the webhook is registered with
Meta, and the assistant answers a genuinely signed webhook payload in
production. What is left is the part only you can do — give Meta a real phone
number, then switch it on.

Read only the part you are on. Each part ends with a **checkpoint**: something
you should actually see. If you don't see it, stop there and read the
troubleshooting table at the bottom instead of carrying on.

---

## The one thing that cannot be skipped

**Meta's free test number can never carry a customer.** It shows as
`+1 555 181 8705`, Meta owns it, and Meta refuses every attempt to switch it on
(error `#10` — application does not have permission). It is for demos only.

That is why the last setup run failed. Nothing was wrong with the code, the ID
or the token: the number itself was not eligible.

---

## What already exists (no action needed)

| Thing | Value |
| --- | --- |
| Meta app | **Octo Assistant** — app ID `1020791123715000` |
| Business portfolio | **Octo** — `1333252978890329` |
| System user | `octo-server-1` (`61596949982994`) — *Messages* access on the WhatsApp account, *Manage app* on the app |
| The salon's own number | **+254 783 377 120** |
| Webhook callback | `https://octo-black.vercel.app/api/whatsapp/webhook` |
| Webhook field | `messages`, `active: true` |

Two numbers in Meta look alike and must not be swapped:

| What | Where Meta shows it | Goes into |
| --- | --- | --- |
| **Phone number ID** | API Setup, same line as the number | Octo → Settings → **Meta phone number ID** |
| **WhatsApp Business Account ID** | API Setup, the *WhatsApp Business Account* line | Octo → Settings → **Deliver customer messages to Octo** |

The old test account (`2179881482923576` / `1433371373195279`) is retired. Any
document, screenshot or note still pointing at it is out of date.

---

## Part 1 — Get the access token (do this first)

The token is the only real secret here. It must never be typed into the app,
committed to a file, or pasted into a chat. It only goes into Vercel.

### 1a. Open the system user

<https://business.facebook.com/latest/settings/system_users?business_id=1333252978890329>

You should see a list containing **octo-server-1**.

### 1b. Generate a permanent token

1. Click **octo-server-1**.
2. Click **Generate token**.
3. App: **Octo Assistant** → **Next**.
4. Expiry: **Never** → **Next**.
5. Tick both `whatsapp_business_messaging` and `whatsapp_business_management`.
6. Click **Generate token**.
7. Click **Copy**. It is shown only once — if you lose it, generate a new one.

**Checkpoint:** you have a long string starting with `EAA` on your clipboard.
Keep it there for the next step.

### 1d. If "Check with Meta" says *API access blocked*

This is the one error that is not about the ID. The token exists but is not
allowed to read your WhatsApp account, because a system user only sees the
assets you give it.

1. Business settings → **Users → System users** → **octo-server-1** →
   **Assign assets** (or **Add assets**).
2. Tab **WhatsApp Accounts** → tick `Octo` / `2179881482923576` →
   **Full control** → **Assign**.
3. Then redo 1b: **Generate token** → expiry **Never** → both
   `whatsapp_business_messaging` and `whatsapp_business_management`.
4. Replace `WHATSAPP_ACCESS_TOKEN` in Vercel and redeploy.

A token made before the asset was assigned stays broken forever — it has to be
generated again after the assignment, not just pasted again.

### 1c. If the Generate token button does nothing

This happens in some browsers. Use the Graph API Explorer instead and accept
that the token dies in about two hours, or open the business settings page in a
normal (non-automated) browser window and try again:

<https://developers.facebook.com/tools/explorer/>

App **Octo Assistant** → permissions `whatsapp_business_messaging`,
`whatsapp_business_management` → **Generate Access Token** → **Copy Token**.

---

## Part 2 — Put five variables into Vercel

1. Open <https://vercel.com/dashboard> and click the **octo** project.
2. **Settings** → **Environment Variables**.
3. Add these variables, one at a time. For each one, tick **Production**,
   **Preview** and **Development** so all three environments match.

| Name | Value |
| --- | --- |
| `WHATSAPP_PHONE_NUMBER_ID` | `1433371373195279` |
| `WHATSAPP_VERIFY_TOKEN` | any long random string **you invent**. Keep a copy — you type the same string into Meta in Part 5. |
| `WHATSAPP_ACCESS_TOKEN` | the `EAA…` token from Part 1 |
| `WHATSAPP_APP_SECRET` | 32-character code from Meta — **Part 2b below**. Without it the webhook cannot tell a real Meta call from someone forging one, and the Settings checklist shows it as missing. |
| `WHATSAPP_APP_ID` | `1020791123715000` — optional, and not a secret. It only makes the links in Settings → WhatsApp open the right Meta page in one click. |
| `CRON_SECRET` | generated for you by `npm run secrets` (Part 2c). Without it the reminder and daily-summary jobs refuse to run — they message real customers, so an open URL would be a "text everyone" button. Vercel sends this value automatically once it is saved. |

### 2b. Find the App secret (the one Meta hides)

The App secret is not on the WhatsApp page and not in Business Settings — it
lives in the developer dashboard, under a menu that is easy to miss.

1. Open <https://developers.facebook.com/apps/1020791123715000/settings/basic/>
   (that link goes straight to the right page for **Octo Assistant**).
   If the link bounces you to the app list, click **Octo Assistant**, then in
   the left sidebar scroll down to **App settings** → **Basic**.
2. Find the row labelled **App secret**. It shows dots and a **Show** button.
3. Press **Show**. Meta asks you to type your Facebook password again — this is
   normal, it is how it protects the key.
4. Select the 32-character code (lowercase letters and numbers) and copy it.
5. In Vercel, add it as `WHATSAPP_APP_SECRET`.

**Checkpoint:** you have 32 characters on your clipboard. Nothing else in the
dashboard looks like it — the *App ID* next to it is longer and numeric, and the
*token* from Part 1 starts with `EAA`. If you paste the wrong one the webhook
rejects every real message, so copy carefully.

Why you may not see it:

| What you see | What is happening |
| --- | --- |
| The link opens a list of apps | Your browser is signed in to a different account, or you landed on `business.facebook.com`. Click the app row, or go to <https://developers.facebook.com/apps/> and pick **Octo Assistant**. |
| No left sidebar at all | The window is too narrow. Widen it, or press the **☰** menu button. |
| “App settings” is missing | You are in the *business portfolio* (Business Settings), not the app dashboard. Business Settings has no app secret — go back to `developers.facebook.com`. |
| **Show** asks for a password and then nothing happens | The account signed in is not an admin of the app. Sign in as the account that created it, or ask to be added under **App roles → Roles**. |
| **“Account confirmation needed”** or **“Developer Platform Blocked User Error”** | Meta flagged the developer account for “unusual activity” and now redirects every `developers.facebook.com` page to that screen. Business Settings still works, so Part 1 is fine — but the app secret cannot be read until you press **Confirm Account** and finish the steps (usually a phone number and a selfie/ID). Nothing on your side is broken and no code change helps; this is the one blocker only you can clear. |
| The page says the app is restricted | Add the app secret anyway; the restriction is about permissions, not the secret. |

### 2c. Generate the two random secrets

You never have to invent these by hand. In the project folder run:

```bash
npm run secrets
```

It prints a ready-to-copy `WHATSAPP_VERIFY_TOKEN` and `CRON_SECRET`, plus the
link to the app-secret page. Nothing is written to disk and nothing is sent
anywhere.

4. Go to **Deployments**, open the newest deployment, **⋯** → **Redeploy**.

**Checkpoint:** the newest deployment says **Ready**. Environment variables only
reach the app after a redeploy — this is the most common reason a later step
fails.

---

## Part 3 — Connect the number inside Octo

This is the part that used to need a manual SQL edit. It no longer does: the
webhook looks up a business by the Meta phone number ID, and until that ID is
saved the webhook has no idea which business a message belongs to.

First, a warning that saves hours: **Meta's free test number (+1 555-…) can
never carry your customers.** Meta manages it, our app is not permitted to
switch it on, and it is not your business line. It is fine for a demo, useless
for go-live. Use the shop's own number.

1. Open the app: <https://octo-black.vercel.app> and sign in.
2. Go to **Settings** (bottom bar, or the gear icon).
3. In **Business profile**, find the **WhatsApp** box.
4. In **Number customers message**, put the shop's real number, e.g.
   `+254 783 377 120`.
5. In **Meta phone number ID**, paste the ID of *that* number — the long number
   on the same line as the number in Meta → WhatsApp → API Setup. Not the phone
   number, and not the WhatsApp Business Account ID.
6. Press **Check with Meta**. It now replies with the number Meta thinks the ID
   belongs to, whether the number is activated, and whether it is a test line.
7. If Meta says the number isn't activated yet, type a 6-digit PIN in the box
   that appears and press **Activate number**. Meta has no dashboard button for
   this step — activation is API-only, and until it runs every send fails with
   error 133010.
8. Press **Connect WhatsApp**.

**Checkpoint:** the box says **WhatsApp is connected** with a green **Live**
badge, and **Check with Meta** names the shop's own number and says it is
activated.

### Why 133010 "not registered" appears

Three different situations produce it, and only one is a typo:

| What you see | What it actually means | Fix |
| --- | --- | --- |
| Correct ID, test number (`+1 555…`) | Meta's test line is not yours to activate. | Add the shop's own number in Meta, then use its ID. |
| Correct ID, own number | The number was added but never registered. | Press **Activate number** with a 6-digit PIN. |
| Wrong ID | The ID belongs to another number or account. | Copy the ID from the same line as the number in API Setup. |

Underneath the buttons there is a short checklist that reads the server's own
settings. When everything is right it says **"Everything WhatsApp needs is in
place."** If it lists something instead, that line is the missing piece — for
example *"Webhook signature check. Add WHATSAPP_APP_SECRET…"* means Part 2 is
missing that variable. Each line also carries a link (**Open Meta → App settings
→ Basic**) that opens the exact page the value lives on, and the app-secret line
spells out the three clicks after that. Nothing has to be dug out of logs, and
nothing has to be found by hunting through the Meta dashboard.

Because every business keeps its own number ID, the server variable
`WHATSAPP_PHONE_NUMBER_ID` is only a fallback. Messages leave from the ID saved
here, so a second customer can use this same deployment with their own number.

If **Check with Meta** says the server has no access token, Part 2 did not
finish — check the variable name and that you redeployed after adding it.

If it says Meta didn't recognise the ID, you most likely pasted the phone
number or the WhatsApp Business Account ID instead. Three long numbers look
alike: the **phone number ID** (use this one), the **WhatsApp Business Account
ID** (goes in **Deliver customer messages to Octo**), and the **App ID** (goes
nowhere). Copy the ID from the same line as the number in API Setup.

---

## Part 3b — Get alerts on your own phone (optional, 2 minutes)

The three switches under **Settings → Notifications** stay silent until Octo
knows where to send them. The business number cannot message itself, so this is
a separate, personal number.

1. **Settings** → **Notifications** → **Your WhatsApp number**.
2. Type your personal number with the country code, e.g. `+254 712 345 678`.
3. Press **Save number**.

**Checkpoint:** a green line says *"Saved. Alerts will come from your business
line to this number."*

If it says the database is missing a column, run this once in Neon → **SQL
Editor**, then press **Save number** again:

```sql
alter table public.businesses add column if not exists notify_phone text;
```

New installs get the column from `db/schema.sql` automatically. Until you
run it, everything else keeps saving normally — only the alert number waits.

What each switch sends:

| Switch | When |
| --- | --- |
| **New booking** | The assistant took a booking: who, which service, when. |
| **Customer needs you** | The assistant wasn't sure, so the chat is flagged. It includes the customer's words. |
| **Daily summary** | One message each evening (19:00 Nairobi time) with today's bookings, customer messages and chats waiting for you. |

---

## Part 4 — Add the shop's own number to the WhatsApp account

This is the one step that needs a human, because the code arrives by SMS or
call on the shop's phone.

1. Open <https://business.facebook.com/wa/manage/phone-numbers/>.
2. **Add phone number** → enter the shop's number with country code.
3. Choose **SMS** or **Call**, type the code Meta sends, and give the number a
   display name (the shop name).
4. Back on **Meta → WhatsApp → API Setup**, the new number appears with its own
   **Phone number ID** — copy it.

**Checkpoint:** the number is listed as *Verified*, and its phone number ID is
the one you paste in Octo.

If Meta says the number is already on WhatsApp: a number used in the WhatsApp
Business app has to be removed from the app first (WhatsApp Business → Settings
→ Account → Delete my account), or moved with Meta's coexistence onboarding.
Either way Meta owns that decision, not this app.

### Allow a test recipient (only needed while demoing with the test number)

Meta only lets a test number message numbers verified on that page (up to five).
Add your own phone under the test number's **To** field if you are still trying
the demo line.

---

## Part 5 — Two subscriptions, both required

Meta has two separate switches. The app's webhook is already configured for
this deployment (callback `https://octo-black.vercel.app/api/whatsapp/webhook`,
field `messages`, `active: true`), so only the second one is left.

1. **Settings → WhatsApp → Deliver customer messages to Octo.**
2. Paste the **WhatsApp Business Account ID** (the long number on the
   *WhatsApp Business Account* line in Meta → WhatsApp → API Setup).
3. Press **Subscribe account**.

**Checkpoint:** *"Meta will now deliver this account's messages to Octo."*

Without this step Meta receives the customer's message and forwards it nowhere —
the phone is fine, the number is activated, and nothing ever arrives. It is the
single most common reason a "finished" setup stays silent.

If you would rather do it in Meta's dashboard: **WhatsApp → Configuration →
Webhook → Manage**, where the account appears with a **Subscribe** button.

If verification fails there: `WHATSAPP_VERIFY_TOKEN` in Vercel must be the
exact string you type in Meta, character for character.

---

## Part 6 — Send a real message

1. From a different phone, message the shop's own number: *"Hi, how much is a
   haircut?"* The business line cannot message itself, so a test from the same
   handset will fail with error 131021.
2. Wait a few seconds.

**Checkpoint:** a reply arrives on WhatsApp, and the chat appears in Octo under
**Conversations**.

If the reply never arrives, open **Vercel → your project → Logs** and search for
the lines the webhook prints. They are deliberately explicit:

| Log line | What it means | Fix |
| --- | --- | --- |
| `No business has whatsapp_phone_id = …` | The message arrived but no business claims that number ID. | Settings → WhatsApp → paste the ID → **Connect WhatsApp**. |
| `WhatsApp is disconnected for business …` | The message was saved, but the line is switched off, so nothing replied. | Press **Connect WhatsApp** (it now verifies and activates first). |
| `Webhook message had no metadata.phone_number_id` | Meta sent a payload without a number ID, so routing is impossible. | Usually a test payload from Meta's own console — send a real message. |
| `No business …` never appears at all | The webhook is not being called. | Re-check Part 5's callback URL and the `messages` subscription. |
| `WhatsApp send failed 401` | The token is expired or lacks permission. | Generate a permanent token (Part 1b) and update `WHATSAPP_ACCESS_TOKEN`. |

---

One more case that isn't a webhook log: if **Settings** shows a red bar saying
`column "whatsapp_phone_id" does not exist`, your database was created before
that column existed. Run this once in Neon → SQL Editor:

```sql
alter table public.businesses
  add column if not exists whatsapp_phone_id text unique;
```

Then press **Connect WhatsApp** again.

---

## Part 7 — A shop with its own Meta app (optional)

By default every shop sends through the operator's Meta app and token. A larger
customer may insist on their own. Then:

1. Run `db/schema.sql` in Neon → SQL Editor (it creates the
   `whatsapp_credentials` table too, and is safe to run twice). Only the server
   can read that table — the browser has no database access at all.
2. Generate a storage key once: `npm run secrets` prints `OCTO_SECRET_KEY`.
   Add it in Vercel and redeploy. Without it nothing is stored, on purpose: a
   token is never written in clear text.
3. In Octo → **Settings → WhatsApp → Use your own Meta app**, paste that shop's
   token and press **Check and save**. The server asks Meta whether the token
   can read this shop's phone number ID; only then is it sealed with AES-256-GCM
   and stored.

The token is never sent back to a browser. If `OCTO_SECRET_KEY` is ever lost,
the stored tokens cannot be opened — the shop falls back to the shared app and
you re-enter the token.

---

## Part 8 — Publish the app (nothing real is delivered before this)

This is the step people miss, because every checklist in Octo can be green while
the app remains **Unpublished**. Meta's own Configuration page says it plainly:

> Apps will only be able to receive test webhooks sent from the app dashboard
> while the app is unpublished. No production data, including from app admins,
> developers or testers, will be delivered unless the app has been published.

So a test message from Meta's dashboard may arrive while a real customer's
message never does. To go live:

1. Meta → **App dashboard** → **App Publish Status** → **Publish** / **Go live**.
2. Supply what it asks for: a **privacy policy URL**, a **data deletion
   instructions URL**, an **app icon**, and a **category**.
3. Finish **business verification** (App dashboard → Required actions). Meta
   will not deliver production traffic at scale without it.

Octo's Settings checklist calls this out when the server is fully configured but
no message has ever arrived — that combination is almost always this one.

---

## How the pieces fit (so you can debug it later)

- **Meta phone number ID** (`1433371373195279`) → identifies *your WhatsApp
  line*. The webhook receives it in every message, looks it up in
  `businesses.whatsapp_phone_id`, and that is how it knows whose assistant
  should answer. This is why Part 3 matters more than the phone number.
- **WhatsApp number** (`whatsapp_number`) → just text shown to you. Nothing
  routes on it.
- **`whatsapp_connected`** → the on/off switch behind the **Disconnect**
  button. When it is off, incoming messages are still saved so nothing is lost,
  but the assistant stays silent.

The `whatsapp_phone_id` column is `unique`, so one Meta number can only belong
to one business. Incoming messages are routed by that ID, and outgoing messages
leave from the same ID, so two customers sharing a deployment never send from
each other's number.

The access token is per-install by default: each customer's number is added to
the same Meta app, so one system-user token reaches all of them. A shop that
would rather not depend on that can bring its own app — see **Part 7**.

---

## Check the whole thing in one command

With the repository checked out and Node installed:

```bash
npm run smoke
```

It loads the app, reads the health endpoint, confirms the webhook rejects a
wrong verify token and unsigned payloads, and checks that every endpoint which
can send a message refuses a caller who is not signed in. It never sends a
WhatsApp message. Use `npm run smoke -- http://localhost:3000` to test a local
build instead of production.
