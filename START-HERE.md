# START HERE — the 5 things left, in order

Octo is already live at <https://octo-black.vercel.app>. Everything is built.
What's left is **not code** — it's four clicks in three websites that only you
can do, because they need your logins.

Read one step at a time. Do the step, then do the "you're done when" check.
If you get lost, run this in a terminal and it will tell you what is still
missing:

```bash
npm run setup
```

It prints a ✓ or ✖ for each thing. Come back here for every ✖.

---

## Step 1 — Give the server its encryption key (5 min)

This is the key that locks up a shop's own WhatsApp password before it's saved.
Without it, the "Use your own Meta app" box refuses to save. That's on purpose:
better to refuse than to store a password in plain text.

1. Open a terminal in this folder.
2. Run:

   ```bash
   npm run secrets
   ```

3. It prints three values. Copy the one under **OCTO_SECRET_KEY**.
4. Go to <https://vercel.com> → click the **octo** project → **Settings** →
   **Environment Variables**.
5. In the **Key** box type exactly `OCTO_SECRET_KEY`. In **Value** paste the
   value. Tick **Production**, **Preview**, **Development**. Click **Save**.
6. Click **Deployments** (top of the page) → the newest one → the **⋯** button
   → **Redeploy** → **Redeploy** again. Wait ~2 minutes.

**You're done when:** you open
<https://octo-black.vercel.app/api/whatsapp/health> and see
`"secretKeyConfigured":true`.

> Never paste that key into a chat, a file, or a message. Only Vercel.

---

## Step 2 — Make one table in Supabase (5 min)

The database is missing one small table. Nothing can be saved there until you
add it by hand.

1. Go to <https://supabase.com/dashboard> → your Octo project.
2. On the left, click **SQL Editor** → **New query**.
3. Open the file [supabase/schema.sql](supabase/schema.sql) in this folder.
   Scroll to near the bottom, find the part that starts with
   `-- per-shop Meta token`.
4. Copy from `create table if not exists public.whatsapp_credentials (` all the
   way down to the last `;` of that section.
5. Paste it into the empty query box. Click **Run** (or press Ctrl+Enter).
6. You should see **Success. No rows returned**.

**You're done when:** you click **Table Editor** on the left and
`whatsapp_credentials` is in the list, or `npm run setup` shows a ✓ next to
"whatsapp_credentials table".

> If you've never run the whole file before, just paste the **entire**
> `schema.sql` instead. It only creates things that don't exist, so running it
> twice is harmless.

---

## Step 3 — Flip the Meta app to Live (2 min + waiting)

Right now Meta's app is in "Unpublished" mode. In that mode **real customers
cannot message you at all** — Meta silently drops their messages. No amount of
green ticks in Octo changes that.

1. Go to <https://developers.facebook.com/apps/1020791123715000/app-settings/basic/>.
2. At the top there is a switch that says **App Mode: Development**. Turn it on
   to **Live**.
3. Meta will ask for a few things it needs before going live (usually a
   **Privacy Policy URL** — any page on your site is fine, e.g.
   `https://octo-black.vercel.app/privacy`, plus a category and an icon).
   Fill them in, then confirm.

**You're done when:** the top of that page says **Live** instead of
**Development**.

> While it says Development, only phone numbers you added as testers can
> message the number. If your own phone is a tester, you can still test with
> Step 4 today.

---

## Step 4 — Send a real message and watch it appear (2 min)

1. Sign in at <https://octo-black.vercel.app/login>.
2. Go to **Settings** → **WhatsApp**.
3. Paste the phone number ID `1433371373195279` and click **Check with Meta**.
   It should say the number is `+1 555 181 8705`.
4. From your own phone, send WhatsApp **"hi"** to **+1 555 181 8705**.
5. Within ~10 seconds, open **Conversations** in Octo.

**You're done when:** your message is sitting there, with a reply from the
assistant under it.

If nothing appears, look at <https://vercel.com> → octo → **Logs** and read the
newest red line. Then check **Step 2** — a missing table is the usual cause.

---

## Step 5 — Final check (1 min)

```bash
npm run setup
```

**You're done when:** every line is a ✓ and it says *"Everything on the server
is set."*

Then, if you want the deeper check:

```bash
npm run smoke
```

It should end with **PASS**.

---

## If something is wrong, it's one of these four

| What you see | What it means | Fix |
| --- | --- | --- |
| `npm run setup` says *App secret MISSING* | Meta's app password isn't in Vercel | Meta → App settings → Basic → **App secret** → Show → copy → add as `WHATSAPP_APP_SECRET` in Vercel → redeploy |
| Settings says *Storing a token needs OCTO_SECRET_KEY* | Step 1 not done yet | Do Step 1 |
| Settings says the table is missing | Step 2 not done yet | Do Step 2 |
| Customers message and nothing appears | Meta app still Unpublished, or the webhook isn't subscribed to **messages** | Step 3, then Meta → WhatsApp → Configuration → Webhook → subscribe to `messages` |

Deeper, older notes live in [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md) — but for
right now, this file is enough.
