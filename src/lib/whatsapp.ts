/**
 * WhatsApp Business Cloud API helpers (server only).
 *
 * Secrets live in environment variables and never reach the browser:
 *   WHATSAPP_ACCESS_TOKEN   — the system user token for your Meta app
 *   WHATSAPP_PHONE_NUMBER_ID — the fallback line when a business has none saved
 *   WHATSAPP_VERIFY_TOKEN   — the string Meta repeats during the handshake
 *
 * A "line" is one WhatsApp number the assistant can send from. Each business
 * stores its own Meta phone number ID (Settings → WhatsApp), so two customers
 * on the same Meta app send from their own numbers instead of yours. The env
 * vars stay as the fallback for a single-shop install.
 */

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";

export interface WhatsAppLine {
  /** Meta's phone number ID — not the phone number itself. */
  phoneNumberId: string;
  accessToken: string;
}

/** The line described by the environment variables, if they are complete. */
export function envWhatsAppLine(): WhatsAppLine | null {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!accessToken || !phoneNumberId) return null;
  return { phoneNumberId, accessToken };
}

/** True when the server has any usable line at all (env fallback). */
export function whatsappConfigured() {
  return envWhatsAppLine() !== null;
}

/**
 * A line for one business: its own number ID with the server's token.
 * Two numbers under the same Meta app share the token, which is exactly how
 * a small agency runs several shops from one app.
 */
export function businessLine(
  phoneNumberId: string | null | undefined,
  accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim(),
): WhatsAppLine | null {
  const id = (phoneNumberId ?? "").trim();
  if (!id || !accessToken) return null;
  return { phoneNumberId: id, accessToken };
}

export interface SendResult {
  sent: boolean;
  /** true when no credentials exist yet and nothing left the server. */
  simulated?: boolean;
  message?: string;
}

/**
 * Turn Meta's numeric error into something an owner can act on.
 * Numbers come from Meta's Cloud API error reference; the plain-language
 * sentence matters more than the code.
 */
function explainSendError(status: number, raw: string): string {
  let code = 0;
  let detail = "";
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string } };
    code = parsed.error?.code ?? 0;
    detail = parsed.error?.message ?? "";
  } catch {
    detail = raw.slice(0, 200);
  }

  // 131047: outside the 24-hour customer service window.
  if (code === 131047 || /re-engagement|24 hour|24-hour/i.test(detail)) {
    return "WhatsApp only allows a free-form reply within 24 hours of the customer's last message. Ask them to message you first, or use an approved template.";
  }
  if (code === 190 || /access token|session has expired|invalid oauth/i.test(detail)) {
    return "The WhatsApp access token is invalid or expired. Generate a new Never-expiring token and update WHATSAPP_ACCESS_TOKEN in Vercel, then redeploy.";
  }
  if (code === 131030 || /not in allowed list|allowed list/i.test(detail)) {
    return "That number isn't allowed to receive messages from this test number yet. Add it in Meta → WhatsApp → API Setup → To, and verify it.";
  }
  if (code === 131026 || /not a valid whatsapp|recipient.*whatsapp/i.test(detail)) {
    return "That number isn't on WhatsApp, or it can't receive messages from this business number.";
  }
  if (code === 131021 || /same as the sender|messag(e|ing) your own/i.test(detail)) {
    return "WhatsApp can't deliver a message from a number to itself. Test with a different phone — your own WhatsApp, not the business line.";
  }
  if (code === 133010 || /account not registered|not registered/i.test(detail)) {
    return "This number isn't activated for the Cloud API yet. Meta only activates numbers through an API call, so open Settings → WhatsApp and press Activate (you choose a 6-digit PIN there).";
  }
  if (code === 133005) {
    return "That activation PIN is wrong. It has to match the 6-digit PIN chosen when the number was first activated.";
  }
  if (code === 133006) {
    return "Meta wants this number verified again. Add it in Meta → WhatsApp → Phone numbers, approve the SMS code, then press Activate here.";
  }
  if (code === 133016) {
    return "Meta has temporarily blocked activation for this number (10 tries per 72 hours). Wait a day or two and try again.";
  }
  if (status === 401 || status === 403) {
    return "Meta refused the request. The token is missing a permission — it needs whatsapp_business_messaging.";
  }
  if (code === 131056 || /pair rate limit|spam/i.test(detail)) {
    return "Meta is rate-limiting this number. Wait a few minutes and try again.";
  }
  return "WhatsApp couldn't deliver that message. Please check the number.";
}

/** Send a plain text WhatsApp message. Never throws. */
export async function sendWhatsAppText(
  to: string,
  body: string,
  line: WhatsAppLine | null = envWhatsAppLine(),
): Promise<SendResult> {
  if (!line) {
    return {
      sent: false,
      simulated: true,
      message: "WhatsApp isn't connected yet.",
    };
  }

  const phone = to.replace(/[^\d]/g, "");
  if (phone.length < 9) {
    return { sent: false, message: "That phone number doesn't look complete." };
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${line.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${line.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: phone,
          type: "text",
          text: { preview_url: false, body },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("WhatsApp send failed", response.status, detail.slice(0, 300));
      return { sent: false, message: explainSendError(response.status, detail) };
    }
    return { sent: true };
  } catch (error) {
    console.error("WhatsApp send error", error);
    return { sent: false, message: "We couldn't reach WhatsApp. Please try again." };
  }
}

export interface VerifyResult {
  ok: boolean;
  displayPhoneNumber?: string;
  verifiedName?: string;
  /** Meta's own lifecycle word: CONNECTED, PENDING, … */
  status?: string;
  /** CLOUD_API once activated; NOT_APPLICABLE before that. */
  platformType?: string;
  /** Meta's free +1 555 test line: fine for a demo, useless to customers. */
  isTestNumber?: boolean;
  /** True when Meta will actually deliver messages for this number. */
  registered?: boolean;
  /** Human-readable sentence shown next to the input in Settings. */
  message: string;
}

/**
 * Meta hands every new app one free US test number (+1 555-…). It can send to
 * a handful of verified recipients, but it is not the shop's own line, so the
 * assistant must never be sold as "live" on it.
 */
export function isTestNumber(displayPhoneNumber?: string, verifiedName?: string): boolean {
  // Meta's test numbers are always US 555 numbers, usually named "Test Number".
  // Deliberately not platform_type: a real number that has merely not been
  // activated yet also reports NOT_APPLICABLE, and calling that a test line
  // would send owners chasing the wrong fix.
  const digits = (displayPhoneNumber ?? "").replace(/\D/g, "");
  if (digits.startsWith("1555")) return true;
  return /^test number$/i.test((verifiedName ?? "").trim());
}

/**
 * Ask Meta whether a phone number ID exists and belongs to this app's account.
 *
 * Catches the most common setup mistake: pasting the phone number (or the
 * WhatsApp Business Account ID) where the phone number ID belongs. Without
 * this check the webhook would simply never match a business.
 */
export async function verifyPhoneNumberId(
  phoneNumberId: string,
  line: WhatsAppLine | null = envWhatsAppLine(),
): Promise<VerifyResult> {
  const id = phoneNumberId.replace(/\D/g, "");
  if (id.length < 6) {
    return { ok: false, message: "That doesn't look like a phone number ID. It is a long number with no spaces." };
  }
  if (!line) {
    return {
      ok: false,
      message:
        "The server has no WhatsApp access token yet, so it can't check. Add WHATSAPP_ACCESS_TOKEN in Vercel, redeploy, then try again.",
    };
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${id}?fields=display_phone_number,verified_name,status,platform_type,code_verification_status`,
      {
        headers: { Authorization: `Bearer ${line.accessToken}` },
        signal: AbortSignal.timeout(10_000),
      },
    );

    const data = (await response.json().catch(() => ({}))) as {
      display_phone_number?: string;
      verified_name?: string;
      status?: string;
      platform_type?: string;
      code_verification_status?: string;
      error?: { message?: string };
    };

    if (!response.ok) {
      const detail = data.error?.message ?? "";
      console.error("WhatsApp verify failed", response.status, detail);

      // The three failures people actually hit, in plain language.
      if (/api access blocked/i.test(detail)) {
        return {
          ok: false,
          message:
            "Meta blocked API access for this token. The token exists but isn't allowed to read your WhatsApp account — the system user has no WhatsApp account assigned. In Business settings → System users → octo-server-1 → Assign assets, add the WhatsApp account with full control, then generate a new Never-expiring token with whatsapp_business_messaging and whatsapp_business_management, paste it into Vercel and redeploy.",
        };
      }
      if (/oauth|access token|session has expired/i.test(detail)) {
        return {
          ok: false,
          message:
            "Meta rejected the access token. Generate a new Never-expiring token (Part 1b of the setup guide) and update WHATSAPP_ACCESS_TOKEN in Vercel, then redeploy.",
        };
      }
      if (/does not exist|cannot be found|unsupported get request|unknown path/i.test(detail)) {
        return {
          ok: false,
          message:
            "That ID doesn't exist on your account. Copy the phone number ID from Meta → WhatsApp → API Setup — it is the long number under your test number, not the phone number.",
        };
      }

      return {
        ok: false,
        message: `Meta didn't accept that ID${detail ? ` (${detail})` : ""}. Double-check it in Meta → WhatsApp → API Setup.`,
      };
    }

    const number = data.display_phone_number ?? "this number";
    const test = isTestNumber(data.display_phone_number, data.verified_name);
    // Meta only activates a number through `POST /{id}/register`; until that
    // has run, every send fails with 133010 even though the ID is valid.
    const registered = data.platform_type === "CLOUD_API";
    const who = `${number}${data.verified_name ? ` (${data.verified_name})` : ""}`;

    if (test) {
      return {
        ok: true,
        displayPhoneNumber: data.display_phone_number,
        verifiedName: data.verified_name,
        status: data.status,
        platformType: data.platform_type,
        isTestNumber: true,
        registered,
        message: `Meta confirms this ID belongs to ${who} — that is Meta's free test number, not your business line. You can try the assistant with it, but customers have to message your own number.`,
      };
    }

    return {
      ok: true,
      displayPhoneNumber: data.display_phone_number,
      verifiedName: data.verified_name,
      status: data.status,
      platformType: data.platform_type,
      isTestNumber: false,
      registered,
      message: registered
        ? `Meta confirms this ID belongs to ${who} and the number is activated.`
        : `Meta confirms this ID belongs to ${who}, but the number isn't activated yet — Meta activates numbers only through an API call. Press Activate below and choose a 6-digit PIN.`,
    };
  } catch (error) {
    console.error("WhatsApp verify error", error);
    return { ok: false, message: "Couldn't reach Meta. Check the connection and try again." };
  }
}

export interface RegisterResult {
  ok: boolean;
  message: string;
}

/**
 * Activate a number for the Cloud API.
 *
 * Meta deliberately has no dashboard button for this: `POST /{id}/register` is
 * the only way, and until it runs every send fails with 133010. The PIN becomes
 * the number's two-step-verification PIN (6 digits, chosen here by the owner).
 * Wrong or expired states are translated, never returned raw.
 */
export async function registerPhoneNumber(
  phoneNumberId: string,
  pin: string,
  line: WhatsAppLine | null = envWhatsAppLine(),
): Promise<RegisterResult> {
  const id = (phoneNumberId ?? "").replace(/\D/g, "");
  if (id.length < 6) {
    return { ok: false, message: "That doesn't look like a phone number ID." };
  }
  if (!/^\d{6}$/.test(pin)) {
    return { ok: false, message: "The PIN must be exactly 6 digits." };
  }
  if (!line) {
    return {
      ok: false,
      message: "The server has no WhatsApp access token, so it can't activate anything.",
    };
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${id}/register`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${line.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ messaging_product: "whatsapp", pin }),
        signal: AbortSignal.timeout(15_000),
      },
    );

    const data = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { code?: number; message?: string };
    };

    if (response.ok && data.success !== false) {
      return {
        ok: true,
        message: "Meta activated this number. Customers can message it now.",
      };
    }

    const code = data.error?.code ?? 0;
    const detail = data.error?.message ?? "";
    console.error("WhatsApp register failed", response.status, code, detail.slice(0, 200));

    if (code === 133005) {
      return {
        ok: false,
        message:
          "That PIN doesn't match the one this number already uses. Try the 6 digits you chose earlier, or reset two-step verification in Meta → WhatsApp → Phone numbers.",
      };
    }
    if (code === 133006) {
      return {
        ok: false,
        message:
          "Meta wants this number verified again before it can be activated. Open Meta → WhatsApp → Phone numbers, approve the SMS code for the number, then press Activate here.",
      };
    }
    if (code === 133016) {
      return {
        ok: false,
        message: "Meta has blocked activation for this number for 72 hours (too many tries). Try again tomorrow.",
      };
    }
    if (code === 133015) {
      return {
        ok: false,
        message: "This number was deleted very recently. Wait five minutes, then try again.",
      };
    }
    if (code === 10 || /does not have permission for this action/i.test(detail)) {
      return {
        ok: false,
        message:
          "Meta won't let this app switch that number on. Numbers Meta hands out for testing (+1 555…) are managed by Meta and can never carry your customers. Add your own number in Meta → WhatsApp → Phone numbers, verify the SMS code, and paste its ID here.",
      };
    }
    if (code === 100 && /not available for smb|coexistence/i.test(detail)) {
      return {
        ok: false,
        message:
          "This number is still used in the WhatsApp Business app. Open Meta Business Suite → Inbox → WhatsApp once to move it over, then press Activate again.",
      };
    }

    return {
      ok: false,
      message: `Meta didn't activate this number${detail ? ` (${detail})` : ""}. Check the ID in Meta → WhatsApp → API Setup and try once more.`,
    };
  } catch (error) {
    console.error("WhatsApp register error", error);
    return { ok: false, message: "Couldn't reach Meta. Check the connection and try again." };
  }
}

/** Read a text message out of an inbound webhook payload. */
export function parseInboundMessage(payload: unknown): {
  from: string;
  name: string;
  text: string;
  phoneNumberId: string | null;
} | null {
  try {
    const body = payload as {
      entry?: {
        changes?: {
          value?: {
            metadata?: { phone_number_id?: string };
            contacts?: { profile?: { name?: string } }[];
            messages?: { from?: string; type?: string; text?: { body?: string } }[];
          };
        }[];
      }[];
    };
    const value = body.entry?.[0]?.changes?.[0]?.value;
    const message = value?.messages?.[0];
    if (!message?.from) return null;

    return {
      from: message.from,
      name: value?.contacts?.[0]?.profile?.name ?? "Customer",
      // Only text is supported in v1; voice notes are out of scope.
      text: message.text?.body?.trim() ?? "",
      phoneNumberId: value?.metadata?.phone_number_id ?? null,
    };
  } catch {
    return null;
  }
}
