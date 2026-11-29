import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Integration-Secret, X-Integration-Timestamp, X-Integration-Signature",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function safeEqual(a: string, b: string) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;

  for (let i = 0; i < Math.max(ea.length, eb.length); i++) {
    diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  }

  return diff === 0;
}

const MAX_SKEW_SECONDS = 300;

function hexToBytes(hex: string) {
  const out = new Uint8Array(hex.length / 2);

  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  return out;
}

async function verifySignature(
  signingSecret: string,
  message: string,
  signatureHex: string,
) {
  if (!/^[0-9a-f]{64}$/.test(signatureHex)) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );

  return crypto.subtle.verify(
    "HMAC",
    key,
    hexToBytes(signatureHex),
    new TextEncoder().encode(message),
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const secret = Deno.env.get("INTEGRATION_SHARED_SECRET") ?? "";
    const signingSecret = Deno.env.get("INTEGRATION_SIGNING_SECRET") ?? "";

    if (
      secret.length < 32 ||
      signingSecret.length < 32 ||
      signingSecret === secret
    ) {
      return json({ error: "not_configured" }, 503);
    }

    if (!safeEqual(req.headers.get("X-Integration-Secret") ?? "", secret)) {
      return json({ error: "unauthorized" }, 401);
    }

    // Timestamp aus dem Request lesen
    const tsHeader = req.headers.get("X-Integration-Timestamp") ?? "";
    const ts = /^\d{10}$/.test(tsHeader) ? Number(tsHeader) : NaN;

    // TEMPORÄRE DIAGNOSE: Zeitstempel und Serverzeit protokollieren
    const serverNow = Math.floor(Date.now() / 1000);

    console.log("TIMESTAMP_DIAGNOSTIC", {
      received: tsHeader,
      parsed: ts,
      serverNow,
      difference: Number.isFinite(ts) ? serverNow - ts : null,
      maxSkew: MAX_SKEW_SECONDS,
    });

    // Ursprüngliche Sicherheitsprüfung bleibt aktiv
    if (
      !Number.isFinite(ts) ||
      Math.abs(serverNow - ts) > MAX_SKEW_SECONDS
    ) {
      return json({ error: "stale_request" }, 401);
    }

    const rawBody = req.method === "POST" ? await req.text() : "";

    if (rawBody.length > 65536) {
      return json({ error: "payload_too_large" }, 413);
    }

    const signature = (
      req.headers.get("X-Integration-Signature") ?? ""
    ).toLowerCase();

    const message =
      `${tsHeader}.${req.method}.${new URL(req.url).search}.${rawBody}`;

    if (!(await verifySignature(signingSecret, message, signature))) {
      return json({ error: "unauthorized" }, 401);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: gate, error: gateError } = await admin.rpc(
      "integration_register_request",
      { p_signature: signature },
    );

    if (gateError) {
      console.error("request registration failed", gateError);
      return json({ error: "unavailable" }, 503);
    }

    if (gate === "replay") {
      return json({ error: "replayed_request" }, 409);
    }

    if (gate === "rate_limited") {
      return new Response(JSON.stringify({ error: "rate_limited" }), {
        status: 429,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Retry-After": "60",
        },
      });
    }

    if (gate !== "ok") {
      return json({ error: "unavailable" }, 503);
    }

    const { data: enabled, error: flagError } = await admin.rpc(
      "feature_enabled",
      { p_key: "n8n_automation" },
    );

    if (flagError) {
      console.error("flag check failed", flagError);
      return json({ error: "unavailable" }, 503);
    }

    if (enabled !== true) {
      return json({ error: "disabled" }, 503);
    }

    if (req.method === "GET") {
      const url = new URL(req.url);
      const eventId = url.searchParams.get("event_id");

      // Gezielter Abruf eines einzelnen Events
      if (eventId !== null) {
        if (!UUID.test(eventId)) {
          return json({ error: "invalid_event_id" }, 400);
        }

        const { data, error } = await admin.rpc(
          "integration_claim_event_by_id",
          { p_event_id: eventId },
        );

        if (error) {
          console.error("single event claim failed", error);
          return json({ error: "internal" }, 500);
        }

        return json({ events: data ?? [] });
      }

      // Bisheriger allgemeiner Abruf bleibt erhalten
      const limit = Math.min(
        200,
        Math.max(
          1,
          Number(url.searchParams.get("limit")) || 50,
        ),
      );

      console.info("CLAIM_RPC_START", { limit });

      const { data, error } = await admin.rpc(
        "integration_claim_events",
        { p_limit: limit },
      );

      console.info("CLAIM_RPC_RESULT", {
        dataIsArray: Array.isArray(data),
        eventCount: Array.isArray(data) ? data.length : null,
        error: error ? {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        } : null,
      });

      if (error) {
        console.error("claim failed", error);
        return json({ error: "internal" }, 500);
      }

      return json({ events: data ?? [] });
    }

    if (req.method === "POST") {
      let body: {
        ids?: unknown;
        ok?: unknown;
        error?: unknown;
      } | null = null;

      try {
        body = JSON.parse(rawBody);
      } catch {
        body = null;
      }

      const ids = Array.isArray(body?.ids) ? body.ids : null;

      if (
        !ids ||
        ids.length === 0 ||
        ids.length > 200 ||
        !ids.every(
          (i: unknown) => typeof i === "string" && UUID.test(i),
        ) ||
        typeof body?.ok !== "boolean"
      ) {
        return json({ error: "invalid_body" }, 400);
      }

      const errorText =
        typeof body?.error === "string" ? body.error.slice(0, 500) : null;

      const { data, error } = await admin.rpc(
        "integration_ack_events",
        {
          p_ids: ids,
          p_ok: body?.ok,
          p_error: errorText,
        },
      );

      if (error) {
        console.error("ack failed", error);
        return json({ error: "internal" }, 500);
      }

      return json({ updated: data ?? 0 });
    }

    return json({ error: "method_not_allowed" }, 405);
  } catch (err) {
    console.error("integration-events failed", err);
    return json({ error: "internal" }, 500);
  }
});
