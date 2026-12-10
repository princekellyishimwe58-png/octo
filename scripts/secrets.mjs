#!/usr/bin/env node
/**
 * npm run secrets
 *
 * Prints the secrets that nobody else can give you — the webhook verify token,
 * the cron secret, and the server key that signs you in and encrypts a shop's
 * own Meta token — already generated. The app secret is the only one Meta hands
 * out (Meta → App settings → Basic → App secret → Show).
 *
 * Nothing is written to disk and nothing is sent anywhere: copy the values into
 * Vercel → Settings → Environment Variables, tick Production, Preview and
 * Development, then redeploy.
 */

import { randomBytes } from "node:crypto";

const verifyToken = randomBytes(24).toString("hex");
const cronSecret = randomBytes(24).toString("hex");
// 32 bytes, hex: the AES-256 key that seals a shop's own Meta token at rest.
const secretKey = randomBytes(32).toString("hex");

const line = "─".repeat(64);

console.log(`
${line}
  Octo — generated secrets (copy all three into Vercel)
${line}

  WHATSAPP_VERIFY_TOKEN
  ${verifyToken}

  CRON_SECRET
  ${cronSecret}

  OCTO_SECRET_KEY   (signs you in; also seals a shop's own Meta token)
  ${secretKey}

${line}
  Next steps
${line}
  1. vercel.com → your octo project → Settings → Environment Variables
  2. Add each name with the value above; tick Production, Preview, Development.
  3. Paste the SAME verify token into Meta when it asks for the Callback URL
     verify token (Meta → WhatsApp → Configuration → Webhook → Edit).
  4. Deployments → newest → ⋯ → Redeploy.

  Still missing: WHATSAPP_APP_SECRET, which only Meta can give you:
  https://developers.facebook.com/apps/1020791123715000/settings/basic/
  → "App secret" → Show → confirm your Facebook password → copy.

  Check what the server still lacks, any time:
  curl -s https://octo-black.vercel.app/api/whatsapp/health
${line}
`);
