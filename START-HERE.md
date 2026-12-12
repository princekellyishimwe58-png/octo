# START HERE — 4 steps, in order

Octo is live at <https://octo-black.vercel.app>. The code is finished. What is
left is turning on three things in websites only you can log into.

The app no longer uses Supabase. Supabase puts free projects to sleep after a
week of quiet, and a sleeping notebook is useless. It now uses **Neon** for the
database (free, never asks you to wake it up) and **WorkOS** for logging in
(free, sends the six-digit code by email).

**Read one step at a time.** Do it, then do the "you're done when" check.
If you get lost, run this and it lists what is still missing:

```bash
npm run setup
```

✓ = done, ✖ = still to do. Come back here for each ✖.

---

## Step 1 — Make the database (Neon, about 5 min)

Think of the database as the app's notebook. Right now the app has no notebook,
so nobody can sign in and no message can be saved.

1. Open <https://neon.com> and sign up (Google sign-in is fine).
2. Click **New Project**. Name it `octo`, pick the region closest to you
   (Europe (Frankfurt) or AWS Africa (Cape Town) is fine), click **Create**.
3. When it finishes, a box appears with a long line starting
   `postgresql://`. That is the address of your notebook. Click **Copy**.
   - If the box is gone: click **Connect** at the top → copy the
     **Pooled connection** string.
4. Open <https://vercel.com> → project **octo** → **Settings** →
   **Environment Variables**. Click **Add New**:
   - Name: `DATABASE_URL`
   - Value: paste the `postgresql://…` line
   - Tick **Production**, **Preview** and **Development**, then **Save**.
5. Go back to Neon. In the left menu click **SQL Editor**. Open the file
   [db/schema.sql](db/schema.sql) from this folder, select **everything**
   (Ctrl+A), copy it, paste it into the big box, click **Run**.
   You should see "Success".

**You're done when:** `npm run setup` shows a ✓ next to `DATABASE_URL` and
`database tables`.

---

## Step 2 — Turn on sign-in (WorkOS, about 5 min)

You log in with an email and a six-digit code. WorkOS sends that code for you,
so you never need to buy a website name or set up email sending.

1. Open <https://dashboard.workos.com> and sign up. Create a project when it
   asks (name it `octo`).
2. On the project page, copy two values from **API Keys**:
   - **Client ID** — starts with `client_`
   - **API Key** — starts with `sk_`, click reveal/copy
3. In WorkOS, open **Redirects** (sometimes under **Authentication →
   Redirects**) and add this exact line:

   ```
   https://octo-black.vercel.app/api/auth/callback
   ```

   It must match **exactly** — no extra slash at the end.
4. Still in WorkOS, open **Authentication** and make sure the **Email code**
   option (also called **Magic Auth**) is switched **on**.
5. Open a terminal in this folder and run:

   ```bash
   npm run secrets
   ```

   Copy the long value under **OCTO_SECRET_KEY**. This key is what keeps you
   signed in; without it nobody can log in.
6. In Vercel → **Settings** → **Environment Variables**, add three more:

   | Name | Value |
   | --- | --- |
   | `WORKOS_CLIENT_ID` | the `client_…` value |
   | `WORKOS_API_KEY` | the `sk_…` value |
   | `OCTO_SECRET_KEY` | the long value `npm run secrets` printed |
   | `NEXT_PUBLIC_APP_URL` | `https://octo-black.vercel.app` |

   Tick all three boxes (Production, Preview, Development) for each, then
   **Save**.

7. In Vercel: **Deployments** → newest one → **⋯** → **Redeploy**. Wait about
   2 minutes.

**You're done when:** `npm run setup` shows ✓ next to `WorkOS client + API key`
and next to `sign-in is ready`, and <https://octo-black.vercel.app/login> shows
a **Send me a sign-in code** button. Press it, type your email, and the code
arrives in a minute or two (check spam).

> Your old login is gone with the old database. This is a new account.

While you are in Vercel you can delete the old `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` variables —
nothing reads them any more, and deleting them means nobody wonders later.

---

## Step 3 — Flip Meta to Live (2 min)

Until Meta's app is **Live**, real customers' messages are thrown away before
they reach Octo. You may have done this already — check.

1. Open
   <https://developers.facebook.com/apps/1020791123715000/app-settings/basic/>.
2. Find **App Mode** at the top and switch **Development** → **Live**.
   It will ask for a privacy policy URL, a category and an icon; anything
   reasonable works.

**You're done when:** the page says **Live** (not Development).

---

## Step 4 — Connect the number and send one message (2 min)

Meta's free `+1 555 181 8705` test number cannot be used for real customers —
Meta refuses to switch it on. Add the salon's own number in Meta first; see
[WHATSAPP_SETUP.md](WHATSAPP_SETUP.md) Part 3 for the exact clicks.

1. Sign in at <https://octo-black.vercel.app/login>.
2. Finish the short setup wizard if it appears.
3. Go to **Settings → WhatsApp**. Paste the **phone number ID** of the salon's
own number — the long number on the same line as the number in Meta → WhatsApp
→ API Setup. Not the phone number, and not the WhatsApp Business Account ID.
4. Press **Check with Meta**.
5. Type a 6-digit PIN and press **Activate number** — Meta has no dashboard
   button for this, so this is the only way a number starts working.
6. Press **Connect WhatsApp**, then paste the **WhatsApp Business Account ID**
   under **Deliver customer messages to Octo** and press **Subscribe account**.
7. From a different phone, send a WhatsApp message to **+254 783 377 120**.
   Count to ten. Open **Conversations** in Octo.

**You're done when:** your message is there and the assistant has replied under
it.

Nothing there? Vercel → octo → **Logs**, read the newest red line. A wrong
`DATABASE_URL` and an Unpublished Meta app are the two usual causes of silence.

---

## Step 5 — The check that tells you the truth (1 min)

```bash
npm run setup
```

**You're done when:** every line is ✓ and it says *"Everything on the server is
set."* For the deeper check, `npm run smoke` should end in **PASS**.

---

## If something is wrong, it's one of these

| What you see | What it means | Fix |
| --- | --- | --- |
| `npm run setup` says *DATABASE_URL* ✖ | Vercel has no database address | Step 1, part 4 |
| `npm run setup` says the database *could not be reached* | The connection string is wrong or was reset | Neon → **Connect** → copy the **pooled** string again, replace `DATABASE_URL`, redeploy |
| `npm run setup` says *database tables* ✖ | The SQL was never run | Step 1, part 5 |
| Login says *Sign-in isn't switched on* | The WorkOS values are missing in Vercel | Step 2, part 6 |
| WorkOS says *redirect_uri mismatch* | The address in WorkOS is not exactly right | Step 2, part 3 — copy it from the error, it must end `/api/auth/callback` |
| The code email never arrives | WorkOS blocked the address, or you typed it wrong | Try again, check spam, and look at WorkOS → **Events** for the attempt |
| `npm run setup` says *App secret* ✖ | Meta's app password isn't in Vercel | Meta → App settings → Basic → **App secret** → Show → add as `WHATSAPP_APP_SECRET` → redeploy |
| Settings says *Run db/schema.sql* | The SQL in Step 1 wasn't run | Step 1, part 5 |
| Customers message, nothing appears | App still Unpublished, or webhook not subscribed to **messages** | Step 3, then Meta → WhatsApp → Configuration → Webhook → tick `messages` |

Longer, older notes: [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md).
