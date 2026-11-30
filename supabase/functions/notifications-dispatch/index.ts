import { createClient } from "npm:@supabase/supabase-js@2";

type Delivery = {
  delivery_id: string;
  recipient_email: string | null;
  title: string;
  body: string;
  secure_path: string;
  idempotency_key: string;
  attempt_number: number;
};

const MAX_BODY_BYTES = 4096;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("RESEND_FROM_EMAIL") ?? "";
  const appBase = publicBase(Deno.env.get("NOTIFICATION_PUBLIC_APP_URL"));
  if (!serviceKey || !supabaseUrl) return json({ error: "not_configured" }, 503);

  const authHeader = request.headers.get("Authorization") ?? "";
  if (!safeEqual(authHeader, `Bearer ${serviceKey}`)) return json({ error: "unauthorized" }, 401);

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

  if (!apiKey || !from || !appBase) {
    try {
      await rpc(admin, "notification_set_email_channel_ready", { p_ready: false });
      return json({ status: "not_configured" });
    } catch {
      return json({ error: "configuration_status_unavailable" }, 503);
    }
  }

  try {
    await rpc(admin, "notification_set_email_channel_ready", { p_ready: true });
    const deliveries = await rpc<Delivery[]>(admin, "notification_claim_email_deliveries", {
      p_limit: body.limit ?? 25,
    });
    const results = { delivered: 0, failed: 0, skipped: 0 };

    for (const delivery of deliveries ?? []) {
      if (!UUID.test(delivery.delivery_id)) {
        results.failed++;
        continue;
      }

      if (delivery.idempotency_key !== delivery.delivery_id) {
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: false,
          p_retryable: false,
          p_error_code: "bad_destination",
        });
        results.failed++;
        continue;
      }

      if (!delivery.recipient_email || !delivery.recipient_email.includes("@")) {
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: false,
          p_retryable: false,
          p_error_code: "recipient_unavailable",
        });
        results.failed++;
        continue;
      }

      if (!safePath(delivery.secure_path)) {
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: false,
          p_retryable: false,
          p_error_code: "bad_destination",
        });
        results.failed++;
        continue;
      }

      let authorized = false;
      try {
        authorized = await rpc<boolean>(admin, "notification_email_delivery_authorized", {
          p_delivery_id: delivery.delivery_id,
          p_recipient_email: delivery.recipient_email,
        });
      } catch {
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: false,
          p_retryable: true,
          p_error_code: "provider_unavailable",
        }).catch(() => undefined);
        results.failed++;
        continue;
      }

      if (!authorized) {
        await rpc(admin, "notification_skip_email_delivery", { p_delivery_id: delivery.delivery_id }).catch(() => undefined);
        results.skipped++;
        continue;
      }

      const link = `${appBase}${delivery.secure_path}`;
      const title = escapeHtml(delivery.title);
      const message = escapeHtml(delivery.body);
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
            to: [delivery.recipient_email],
            subject: delivery.title,
            text: `${delivery.body}\n\nÖffnen Sie Ihren geschützten Bereich: ${link}\n\nSie können Ihre Benachrichtigungseinstellungen dort jederzeit ändern.`,
            html: `<main><h1>${title}</h1><p>${message}</p><p><a href="${escapeHtml(link)}">Geschützten Bereich öffnen</a></p><p>Sie können Ihre Benachrichtigungseinstellungen dort jederzeit ändern.</p></main>`,
          }),
        });
      } catch {
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: false,
          p_retryable: true,
          p_error_code: "provider_unavailable",
        }).catch(() => undefined);
        results.failed++;
        continue;
      }

      if (response.ok) {
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: true,
          p_retryable: false,
          p_error_code: null,
        });
        results.delivered++;
      } else {
        const retryable = response.status === 429 || response.status >= 500;
        await rpc(admin, "notification_ack_email_delivery", {
          p_delivery_id: delivery.delivery_id,
          p_success: false,
          p_retryable: retryable,
          p_error_code: response.status === 429 ? "rate_limited"
            : response.status >= 500 ? "provider_unavailable"
            : response.status === 400 ? "bad_destination" : "provider_rejected",
        });
        results.failed++;
      }
    }

    return json({ status: "processed", ...results });
  } catch {
    return json({ error: "dispatcher_unavailable" }, 503);
  }
});
