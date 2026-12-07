# START HERE — 5 steps, in order

Octo is live at <https://octo-black.vercel.app>. The code is finished. What is
left is five clicks in websites only you can log into.

**Read one step at a time.** Do it, then do the "you're done when" check.
If you get lost, run this and it tells you what is still missing:

```bash
npm run setup
```

✓ = done, ✖ = still to do. Come back here for each ✖.

> **One thing to know before you start:** the database this app was pointing at
> has been **deleted**, so today nobody can sign in and no message can be saved.
> That is Step 0. Nothing else works until it's done, so do it first.

---

## Step 0 — Make a new database (10 min) ⚠️ do this first

Think of the database as the app's notebook. The old notebook was thrown away,
so the app has nothing to write in. We make a new one and give the app its
address.

1. Go to <https://supabase.com/dashboard> and sign in.
2. Click **New project**. Name it `octo`. Pick the region closest to you
   (Europe (Frankfurt) is fine for Kenya). Save the **database password** it
   shows you somewhere safe — you won't need it for Octo, but you can't see it
   again.
3. Wait ~2 minutes until the project finishes building.
4. In the left sidebar click **Project Settings** (the gear) → **API**.
   You need three values from this page. Copy each one:
   - **Project URL** — looks like `https://abcdefgh.supabase.co`
   - **anon / public** key — a very long string
   - **service_role** key — another very long string (click *Reveal* if hidden)
5. Go to <https://vercel.com> → project **octo** → **Settings** →
   **Environment Variables**. For each of the three, click **Edit** on the
   existing name (or **Add New** if it's missing), paste the new value, tick
   **Production**, **Preview** and **Development**, then **Save**:
   - `NEXT_PUBLIC_SUPABASE_URL` ← Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` ← anon / public key
   - `SUPABASE_SERVICE_ROLE_KEY` ← service_role key
6. Still in Supabase: click **SQL Editor** → **New query**. Open the file
   [supabase/schema.sql](supabase/schema.sql) from this folder, select
   **everything** (Ctrl+A), copy it, paste it into the box, click **Run**.
6b. So the sign-in link comes back to the right place: in Supabase click
   **Authentication** → **URL Configuration**. Set **Site URL** to
   `https://octo-black.vercel.app` and add
   `https://octo-black.vercel.app/**` under **Redirect URLs**. Save.

7. Back in Vercel: **Deployments** → newest → **⋯** → **Redeploy** → wait
   ~2 minutes.

**You're done when:** `npm run setup` no longer says the Supabase project does
not exist, and <https://octo-black.vercel.app/login> lets you create an account.

> Your old login is gone with the old database. Make a new account, then finish
> the short setup wizard.

---

## Step 1 — Give the app its encryption key (5 min)

This key locks up a shop's own WhatsApp password before it is saved. Without it
the app refuses to save one. Refusing is safer than saving it unlocked.

1. In a terminal in this folder, run:

   ```bash
   npm run secrets
   ```

2. It prints three values. Copy the one under **OCTO_SECRET_KEY**.
3. Vercel → **octo** → **Settings** → **Environment Variables** → **Add New**.
   Key `OCTO_SECRET_KEY`, value = what you copied, tick all three boxes, **Save**.
4. **Deployments** → newest → **⋯** → **Redeploy**.

**You're done when:** <https://octo-black.vercel.app/api/whatsapp/health> shows
`"secretKeyConfigured":true`.

> Never paste that key into a chat, a file, or a message. Only Vercel.

---

## Step 2 — Flip the Meta app to Live (2 min + waiting)

Right now Meta's app is **Unpublished**. In that mode real customers cannot
message you at all — Meta drops their messages and nobody ever finds out.

1. Go to <https://developers.facebook.com/apps/1020791123715000/app-settings/basic/>.
2. At the top, switch **App Mode** from **Development** to **Live**.
3. Meta will ask for a few things first — usually a **Privacy Policy URL**
   (`https://octo-black.vercel.app/privacy` is fine), a category, and an icon.
   Fill them in and confirm.

**You're done when:** that page says **Live** at the top.

> While it says Development, only phone numbers you added as testers can
> message your number. If your phone is a tester you can still do Step 4 today.

---

## Step 3 — Tell Octo your WhatsApp number (2 min)

1. Sign in at <https://octo-black.vercel.app/login>.
2. Go to **Settings** → **WhatsApp**.
3. Paste the phone number ID `1433371373195279`, then click **Check with Meta**.
   It should come back as `+1 555 181 8705`.

**You're done when:** Octo says the number is connected.

---

## Step 4 — Send a real message (2 min)

1. From your own phone, WhatsApp **"hi"** to **+1 555 181 8705**.
2. Count to ten. Open **Conversations** in Octo.

**You're done when:** your message is there and the assistant has replied under
it.

Nothing there? Vercel → octo → **Logs**, read the newest red line, then re-check
Step 0 (a wrong database address is the usual cause of silence).

---

## Step 5 — Final check (1 min)

```bash
npm run setup
```

**You're done when:** every line is ✓ and it says *"Everything on the server is
set."* For the deeper check, `npm run smoke` should end in **PASS**.

---

## If something is wrong, it's one of these

| What you see | What it means | Fix |
| --- | --- | --- |
| `npm run setup` says *Supabase project … does not exist* | The database address in Vercel points at a deleted project | Step 0 |
| Sign-in email never arrives | Supabase's built-in email sender is slow or limited | Supabase → **Authentication** → **URL Configuration** (see Step 0, part 6b), then check spam; for real use, add your own email sender under **Authentication** → **Emails** |
| `npm run setup` says *App secret MISSING* | Meta's app password isn't in Vercel | Meta → App settings → Basic → **App secret** → Show → add as `WHATSAPP_APP_SECRET` → redeploy |
| Settings says *Storing a token needs OCTO_SECRET_KEY* | Step 1 not done | Step 1 |
| Settings says the table is missing | The SQL in Step 0 wasn't run | Step 0, part 6 |
| Customers message, nothing appears | App still Unpublished, or webhook not subscribed to **messages** | Step 2, then Meta → WhatsApp → Configuration → Webhook → tick `messages` |

Longer, older notes: [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md).
