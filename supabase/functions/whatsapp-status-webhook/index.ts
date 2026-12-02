import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.120.0?target=deno";

const MAX_BODY_BYTES = 256 * 1024;
type AdminClient = SupabaseClient<any, "public">;

function text(body: string, status = 200) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function signature(secret: string, body: Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = new ArrayBuffer(body.byteLength);
  new Uint8Array(message).set(body);
  return `sha256=${toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, message)))}`;
}

async function rpc<T>(client: AdminClient, name: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.code || "rpc_failed");
  return data as T;
}

Deno.serve(async (request) => {
  const verifyToken = Deno.env.get("WHATSAPP_WEBHOOK_VERIFY_TOKEN") ?? "";
  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  if (!verifyToken || !appSecret || !serviceKey || !supabaseUrl) return text("not configured", 503);

  if (request.method === "GET") {
    const url = new URL(request.url);
    if (
      url.searchParams.get("hub.mode") === "subscribe" &&
      url.searchParams.get("hub.verify_token") === verifyToken &&
      url.searchParams.get("hub.challenge")
    ) {
      return text(url.searchParams.get("hub.challenge")!);
    }
    return text("forbidden", 403);
  }
  if (request.method !== "POST") return text("method not allowed", 405);

  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength > MAX_BODY_BYTES) return text("payload too large", 413);
  const supplied = request.headers.get("X-Hub-Signature-256") ?? "";
  const expected = await signature(appSecret, raw);
  if (supplied.length !== expected.length) return text("unauthorized", 401);
  let mismatch = 0;
  for (let i = 0; i < supplied.length; i += 1) mismatch |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  if (mismatch !== 0) return text("unauthorized", 401);

  let event: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          statuses?: Array<{
            id?: string;
            status?: string;
            errors?: Array<{ code?: number }>;
          }>;
        };
      }>;
    }>;
  };
  try {
    event = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return text("invalid payload", 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  try {
    for (const entry of event.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const status of change.value?.statuses ?? []) {
          if (!status.id || !["delivered", "failed", "undelivered"].includes(status.status ?? "")) continue;
          const recipientUnavailable = status.errors?.some((error) => error.code === 131026) ?? false;
          await rpc(admin, "whatsapp_update_delivery_status", {
            p_provider_message_id: status.id,
            p_provider_status: status.status,
            p_error_code: recipientUnavailable ? "recipient_unavailable" : "provider_rejected",
          });
        }
      }
    }
    return text("ok");
  } catch {
    return text("unavailable", 503);
  }
});
