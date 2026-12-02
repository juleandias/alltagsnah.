import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.120.0?target=deno";

const MAX_BODY_BYTES = 32 * 1024;
type AdminClient = SupabaseClient<any, "public">;

function json(status = 200) {
  return new Response(status === 200 ? "ok" : "unavailable", {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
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

async function telegramReply(token: string, chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  }).catch(() => undefined);
}

async function rpc<T>(client: AdminClient, name: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.code || "rpc_failed");
  return data as T;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405);
  const secret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
  const handle = Deno.env.get("TELEGRAM_BOT_USERNAME") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  if (secret.length < 32 || !token || !handle || !serviceKey || !supabaseUrl) return json(503);
  if (!safeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "", secret)) return json(401);

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json(413);
  let update: {
    update_id?: number;
    message?: { text?: string; chat?: { id?: number } };
  };
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return json(400);
    update = value as typeof update;
  } catch {
    return json(400);
  }
  if (!Number.isSafeInteger(update.update_id)) return json(400);
  const chatId = String(update.message?.chat?.id ?? "");
  if (!/^[0-9]{1,20}$/.test(chatId)) return json();

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  try {
    const isNew = await rpc<boolean>(admin, "telegram_claim_webhook_update", { p_update_id: update.update_id });
    if (!isNew) return json();

    const text = (update.message?.text ?? "").trim();
    const start = text.match(/^\/start(?:@\w+)?(?:\s+([0-9a-f]{48}))?$/i);
    if (start?.[1]) {
      const linked = await rpc<boolean>(admin, "telegram_consume_link_token", {
        p_token: start[1],
        p_chat_id: chatId,
      });
      await telegramReply(
        token,
        chatId,
        linked
          ? "Ihr Telegram-Konto ist jetzt mit Alltagsnah verbunden. Sie können die Verbindung jederzeit in Ihren Mitteilungseinstellungen trennen."
          : "Dieser Link ist ungültig oder abgelaufen. Erstellen Sie in Alltagsnah einen neuen Verknüpfungslink.",
      );
      return json();
    }

    if (/^\/stop(?:@\w+)?$/i.test(text)) {
      const disconnected = await rpc<boolean>(admin, "telegram_disconnect_chat", { p_chat_id: chatId });
      await telegramReply(token, chatId, disconnected
        ? "Die Verbindung wurde getrennt. Sie erhalten hier keine Alltagsnah-Mitteilungen mehr."
        : "Dieser Chat ist nicht mit einem Alltagsnah-Konto verbunden.");
      return json();
    }

    const linked = await rpc<boolean>(admin, "telegram_chat_linked", { p_chat_id: chatId });
    if (!linked) {
      await telegramReply(token, chatId, `Um Mitteilungen zu aktivieren, melden Sie sich in Alltagsnah an und verknüpfen Sie Ihr Konto: https://t.me/${handle}`);
    } else {
      await telegramReply(token, chatId, "Ihre Verbindung ist aktiv. Öffnen Sie Alltagsnah, um Mitteilungen und Einstellungen sicher einzusehen.");
    }
    return json();
  } catch {
    return json(503);
  }
});
