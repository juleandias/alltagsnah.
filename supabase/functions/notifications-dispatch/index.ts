import { createClient } from "npm:@supabase/supabase-js@2";

type Delivery = {
  delivery_id: string;
  destination: string | null;
  category: string;
  title: string;
  body: string;
  secure_path: string;
  idempotency_key: string;
  attempt_number: number;
};

type Verification = { user_id: string; phone: string; code: string };
type Channel = "email" | "whatsapp_business" | "telegram";
type ErrorCode = "provider_unavailable" | "recipient_unavailable" | "bad_destination" | "rate_limited" | "provider_rejected";

const MAX_BODY_BYTES = 4096;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_TEXT: Record<string, string> = {
  appointments: "Eine Terminänderung ist verfügbar.",
  reminders: "Eine Terminerinnerung ist verfügbar.",
  helper_requests: "Eine neue Team-Mitteilung ist verfügbar.",
  requests: "Eine neue Betreuungsanfrage ist verfügbar.",
  service_records: "Ein Leistungsnachweis ist verfügbar.",
  qualifications: "Ein Qualifikationshinweis ist verfügbar.",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function safeEqual(left: string, right: string) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function publicBase(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

function safePath(path: string) {
  if (!/^\/(app|helper|provider|senior)\/[A-Za-z0-9/_-]*$/.test(path)) return false;
  if (path.includes("//") || path.split("/").some((part) => part === "." || part === "..")) return false;
  return true;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

async function rpc<T>(client: ReturnType<typeof createClient>, name: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.code || "rpc_failed");
  return data as T;
}

async function setReady(
  admin: ReturnType<typeof createClient>,
  channel: Channel,
  ready: boolean,
  publicHandle?: string | null,
  error?: string | null,
) {
  await rpc(admin, "notification_set_channel_ready", {
    p_channel: channel,
    p_ready: ready,
    p_public_handle: publicHandle ?? null,
    p_error: error ?? null,
  });
}

async function configureTelegramWebhook(
  token: string,
  secret: string,
  supabaseUrl: string,
): Promise<boolean> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/telegram-webhook`,
        secret_token: secret,
        allowed_updates: ["message"],
      }),
    });
    const result = await response.json().catch(() => null);
    return response.ok && result?.ok === true;
  } catch {
    return false;
  }
}

async function providerError(response: Response, payload: unknown): Promise<ErrorCode> {
  if (response.status === 429) return "rate_limited";
  if (response.status >= 500) return "provider_unavailable";
  const serialized = JSON.stringify(payload ?? "").toLowerCase();
  if (response.status === 403 || serialized.includes("blocked") || serialized.includes("undeliverable")) {
    return "recipient_unavailable";
  }
  if (response.status === 400) return "bad_destination";
  return "provider_rejected";
}

async function claimDeliveries(
  admin: ReturnType<typeof createClient>,
  channel: Channel,
  limit: number,
) {
  return await rpc<Delivery[]>(admin, "notification_claim_deliveries", {
    p_channel: channel,
    p_limit: limit,
    p_hourly_limit: channel === "email" ? 30 : 12,
  }) ?? [];
}

async function authorize(
  admin: ReturnType<typeof createClient>,
  delivery: Delivery,
): Promise<boolean> {
  if (!delivery.destination || !safePath(delivery.secure_path)) return false;
  return await rpc<boolean>(admin, "notification_delivery_authorized", {
    p_delivery_id: delivery.delivery_id,
    p_destination: delivery.destination,
  });
}

async function ackExternal(
  admin: ReturnType<typeof createClient>,
  deliveryId: string,
  accepted: boolean,
  retryable: boolean,
  errorCode: ErrorCode | null,
  providerMessageId: string | null = null,
) {
  return await rpc<boolean>(admin, "notification_ack_external_delivery", {
    p_delivery_id: deliveryId,
    p_accepted: accepted,
    p_retryable: retryable,
    p_error_code: errorCode,
    p_provider_message_id: providerMessageId,
  });
}

async function sendEmail(
  admin: ReturnType<typeof createClient>,
  delivery: Delivery,
  apiKey: string,
  from: string,
  appBase: string,
): Promise<"delivered" | "failed" | "skipped"> {
  if (!UUID.test(delivery.delivery_id) || delivery.idempotency_key !== delivery.delivery_id) {
    await rpc(admin, "notification_ack_delivery", {
      p_delivery_id: delivery.delivery_id, p_success: false, p_retryable: false, p_error_code: "bad_destination",
    });
    return "failed";
  }
  if (!delivery.destination?.includes("@")) {
    await rpc(admin, "notification_ack_delivery", {
      p_delivery_id: delivery.delivery_id, p_success: false, p_retryable: false, p_error_code: "recipient_unavailable",
    });
    return "failed";
  }

  let allowed = false;
  try {
    allowed = await authorize(admin, delivery);
  } catch {
    await rpc(admin, "notification_ack_delivery", {
      p_delivery_id: delivery.delivery_id, p_success: false, p_retryable: true, p_error_code: "provider_unavailable",
    }).catch(() => undefined);
    return "failed";
  }
  if (!allowed) {
    await rpc(admin, "notification_skip_delivery", { p_delivery_id: delivery.delivery_id }).catch(() => undefined);
    return "skipped";
  }

  const link = `${appBase}${delivery.secure_path}`;
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": delivery.idempotency_key,
      },
      body: JSON.stringify({
        from,
        to: [delivery.destination],
        subject: delivery.title,
        text: `${delivery.body}\n\nÖffnen Sie Ihren geschützten Bereich: ${link}\n\nSie können Ihre Benachrichtigungseinstellungen dort jederzeit ändern.`,
        html: `<main><h1>${escapeHtml(delivery.title)}</h1><p>${escapeHtml(delivery.body)}</p><p><a href="${escapeHtml(link)}">Geschützten Bereich öffnen</a></p><p>Sie können Ihre Benachrichtigungseinstellungen dort jederzeit ändern.</p></main>`,
      }),
    });
  } catch {
    await rpc(admin, "notification_ack_delivery", {
      p_delivery_id: delivery.delivery_id, p_success: false, p_retryable: true, p_error_code: "provider_unavailable",
    }).catch(() => undefined);
    return "failed";
  }

  if (response.ok) {
    await rpc(admin, "notification_ack_delivery", {
      p_delivery_id: delivery.delivery_id, p_success: true, p_retryable: false, p_error_code: null,
    });
    return "delivered";
  }
  const errorCode = await providerError(response, null);
  await rpc(admin, "notification_ack_delivery", {
    p_delivery_id: delivery.delivery_id,
    p_success: false,
    p_retryable: errorCode === "rate_limited" || errorCode === "provider_unavailable",
    p_error_code: errorCode,
  });
  return "failed";
}

async function sendWhatsApp(
  admin: ReturnType<typeof createClient>,
  delivery: Delivery,
  token: string,
  phoneNumberId: string,
  graphVersion: string,
  templateName: string,
  language: string,
  appBase: string,
): Promise<"delivered" | "failed" | "skipped"> {
  if (!UUID.test(delivery.delivery_id) || !delivery.destination || !safePath(delivery.secure_path)) {
    await ackExternal(admin, delivery.delivery_id, false, false, "bad_destination");
    return "failed";
  }
  let allowed = false;
  try {
    allowed = await authorize(admin, delivery);
  } catch {
    await ackExternal(admin, delivery.delivery_id, false, false, "provider_unavailable").catch(() => undefined);
    return "failed";
  }
  if (!allowed) {
    await rpc(admin, "notification_skip_delivery", { p_delivery_id: delivery.delivery_id }).catch(() => undefined);
    return "skipped";
  }

  let response: Response;
  let payload: unknown = null;
  try {
    response = await fetch(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: delivery.destination.replace(/^\+/, ""),
        type: "template",
        template: {
          name: templateName,
          language: { code: language },
          components: [{
            type: "body",
            parameters: [
              { type: "text", text: MESSAGE_TEXT[delivery.category] ?? "Eine neue Mitteilung ist verfügbar." },
              { type: "text", text: `${appBase}${delivery.secure_path}` },
            ],
          }],
        },
      }),
    });
    payload = await response.json().catch(() => null);
  } catch {
    // The request may have reached Meta; do not retry an ambiguous send.
    await ackExternal(admin, delivery.delivery_id, false, false, "provider_unavailable").catch(() => undefined);
    return "failed";
  }
  if (response.ok) {
    const messageId = (payload as { messages?: Array<{ id?: string }> } | null)?.messages?.[0]?.id ?? null;
    if (!messageId) {
      await ackExternal(admin, delivery.delivery_id, false, false, "provider_rejected");
      return "failed";
    }
    await ackExternal(admin, delivery.delivery_id, true, false, null, messageId);
    return "delivered";
  }
  const errorCode = await providerError(response, payload);
  // Only an explicit rate limit guarantees the provider did not accept the message.
  await ackExternal(admin, delivery.delivery_id, false, errorCode === "rate_limited", errorCode);
  return "failed";
}

async function sendTelegram(
  admin: ReturnType<typeof createClient>,
  delivery: Delivery,
  token: string,
  appBase: string,
): Promise<"delivered" | "failed" | "skipped"> {
  if (!UUID.test(delivery.delivery_id) || !delivery.destination || !/^[0-9]{1,20}$/.test(delivery.destination) || !safePath(delivery.secure_path)) {
    await ackExternal(admin, delivery.delivery_id, false, false, "bad_destination");
    return "failed";
  }
  let allowed = false;
  try {
    allowed = await authorize(admin, delivery);
  } catch {
    await ackExternal(admin, delivery.delivery_id, false, false, "provider_unavailable").catch(() => undefined);
    return "failed";
  }
  if (!allowed) {
    await rpc(admin, "notification_skip_delivery", { p_delivery_id: delivery.delivery_id }).catch(() => undefined);
    return "skipped";
  }

  const text = `${MESSAGE_TEXT[delivery.category] ?? "Eine neue Mitteilung ist verfügbar."}\n\n${appBase}${delivery.secure_path}`;
  let response: Response;
  let payload: unknown = null;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: delivery.destination, text, disable_web_page_preview: true }),
    });
    payload = await response.json().catch(() => null);
  } catch {
    // No Telegram sendMessage idempotency: an ambiguous network failure is not retried.
    await ackExternal(admin, delivery.delivery_id, false, false, "provider_unavailable").catch(() => undefined);
    return "failed";
  }
  if (response.ok && (payload as { ok?: boolean } | null)?.ok === true) {
    await ackExternal(admin, delivery.delivery_id, true, false, null);
    return "delivered";
  }
  const errorCode = await providerError(response, payload);
  await ackExternal(admin, delivery.delivery_id, false, errorCode === "rate_limited", errorCode);
  return "failed";
}

async function sendWhatsAppVerification(
  admin: ReturnType<typeof createClient>,
  verification: Verification,
  token: string,
  phoneNumberId: string,
  graphVersion: string,
  templateName: string,
  language: string,
): Promise<boolean> {
  try {
    const response = await fetch(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: verification.phone.replace(/^\+/, ""),
        type: "template",
        template: {
          name: templateName,
          language: { code: language },
          components: [{ type: "body", parameters: [{ type: "text", text: verification.code }] }],
        },
      }),
    });
    if (response.ok) return true;
    await response.body?.cancel();
    return false;
  } catch {
    return false;
  } finally {
    verification.code = "";
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const emailKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const emailFrom = Deno.env.get("RESEND_FROM_EMAIL") ?? "";
  const waToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
  const waPhoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
  const waGraphVersion = Deno.env.get("WHATSAPP_GRAPH_API_VERSION") ?? "";
  const waTemplate = Deno.env.get("WHATSAPP_TEMPLATE_NAME") ?? "";
  const waVerifyTemplate = Deno.env.get("WHATSAPP_VERIFICATION_TEMPLATE_NAME") ?? "";
  const waLanguage = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "de";
  const waAppSecret = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
  const waVerifyToken = Deno.env.get("WHATSAPP_WEBHOOK_VERIFY_TOKEN") ?? "";
  const telegramToken = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
  const telegramHandle = Deno.env.get("TELEGRAM_BOT_USERNAME") ?? "";
  const telegramWebhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
  const appBase = publicBase(Deno.env.get("NOTIFICATION_PUBLIC_APP_URL"));

  if (!serviceKey || !supabaseUrl) return json({ error: "not_configured" }, 503);
  if (!safeEqual(request.headers.get("Authorization") ?? "", `Bearer ${serviceKey}`)) return json({ error: "unauthorized" }, 401);

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  let body: { limit?: unknown } = {};
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid_body" }, 400);
    body = parsed as { limit?: unknown };
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  if (body.limit !== undefined && (!Number.isInteger(body.limit) || Number(body.limit) < 1 || Number(body.limit) > 50)) {
    return json({ error: "invalid_limit" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const limit = Number(body.limit ?? 25);
  const emailReady = Boolean(emailKey && emailFrom && appBase);
  const waReady = Boolean(waToken && waPhoneId && /^v\d+\.\d+$/.test(waGraphVersion) &&
    waTemplate && waVerifyTemplate && waAppSecret && waVerifyToken && appBase);
  const telegramReady = Boolean(
    telegramToken && telegramHandle && /^[A-Za-z0-9_]{5,64}$/.test(telegramHandle) &&
    telegramWebhookSecret.length >= 32 && appBase
  );

  try {
    const telegramWebhookOk = telegramReady
      ? await configureTelegramWebhook(telegramToken, telegramWebhookSecret, supabaseUrl)
      : false;
    await Promise.all([
      setReady(admin, "email", emailReady, null, emailReady ? null : "invalid_credentials"),
      setReady(admin, "whatsapp_business", waReady, null, waReady ? null : "invalid_credentials"),
      setReady(admin, "telegram", telegramReady && telegramWebhookOk, telegramReady ? telegramHandle : null,
        telegramReady ? telegramWebhookOk ? null : "provider_unavailable" : "invalid_credentials"),
    ]);

    const results: Record<Channel, { delivered: number; failed: number; skipped: number; not_configured: boolean }> = {
      email: { delivered: 0, failed: 0, skipped: 0, not_configured: !emailReady },
      whatsapp_business: { delivered: 0, failed: 0, skipped: 0, not_configured: !waReady },
      telegram: { delivered: 0, failed: 0, skipped: 0, not_configured: !telegramReady || !telegramWebhookOk },
    };

    if (waReady) {
      const verifications = await rpc<Verification[]>(admin, "whatsapp_claim_verifications", { p_limit: Math.min(limit, 10) });
      for (const verification of verifications ?? []) {
        const accepted = await sendWhatsAppVerification(admin, verification, waToken, waPhoneId, waGraphVersion, waVerifyTemplate, waLanguage);
        await rpc(admin, "whatsapp_ack_verification", { p_user_id: verification.user_id, p_success: accepted });
      }
    }

    const channels: Channel[] = ["email", "whatsapp_business", "telegram"];
    for (const channel of channels) {
      if (channel === "email" && !emailReady) continue;
      if (channel === "whatsapp_business" && !waReady) continue;
      if (channel === "telegram" && (!telegramReady || !telegramWebhookOk)) continue;
      const deliveries = await claimDeliveries(admin, channel, limit);
      for (const delivery of deliveries) {
        const result = channel === "email"
          ? await sendEmail(admin, delivery, emailKey, emailFrom, appBase!)
          : channel === "whatsapp_business"
            ? await sendWhatsApp(admin, delivery, waToken, waPhoneId, waGraphVersion, waTemplate, waLanguage, appBase!)
            : await sendTelegram(admin, delivery, telegramToken, appBase!);
        results[channel][result]++;
      }
    }

    return json({ status: "processed", channels: results });
  } catch {
    return json({ error: "dispatcher_unavailable" }, 503);
  }
});
