import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, X-Integration-Secret, X-Integration-Timestamp, X-Integration-Signature",
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_SKEW_SECONDS = 300;
const MAX_BODY_LENGTH = 65536;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function safeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const ea = encoder.encode(a);
  const eb = encoder.encode(b);

  let diff = ea.length ^ eb.length;

  for (let i = 0; i < Math.max(ea.length, eb.length); i++) {
    diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  }

  return diff === 0;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);

  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  return out;
}

async function verifySignature(
  secret: string,
  message: string,
  signatureHex: string,
): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(signatureHex)) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["verify"],
  );

  const signatureBytes = hexToBytes(signatureHex);
  const signatureBuffer = new ArrayBuffer(signatureBytes.byteLength);
  new Uint8Array(signatureBuffer).set(signatureBytes);

  return await crypto.subtle.verify(
    "HMAC",
    key,
    signatureBuffer,
    new TextEncoder().encode(message),
  );
}

function validAnalysis(a: any): boolean {
  if (!a || typeof a !== "object" || Array.isArray(a)) {
    return false;
  }

  const required = [
    "summary",
    "suggested_category",
    "urgency",
    "urgency_reason",
    "requirements_detected",
    "missing_information",
    "suggested_questions",
    "matching_hints",
    "confidence",
  ];

  if (!required.every((key) => Object.hasOwn(a, key))) {
    return false;
  }

  if (
    typeof a.summary !== "string" ||
    a.summary.length > 2000 ||
    !(
      a.suggested_category === null ||
      (
        typeof a.suggested_category === "string" &&
        a.suggested_category.length <= 200
      )
    ) ||
    !["low", "normal", "high", "unknown"].includes(a.urgency) ||
    !(
      a.urgency_reason === null ||
      (
        typeof a.urgency_reason === "string" &&
        a.urgency_reason.length <= 1000
      )
    ) ||
    !Number.isFinite(a.confidence) ||
    a.confidence < 0 ||
    a.confidence > 1
  ) {
    return false;
  }

  const arrayFields = [
    "requirements_detected",
    "missing_information",
    "suggested_questions",
    "matching_hints",
  ];

  return arrayFields.every((key) =>
    Array.isArray(a[key]) &&
    a[key].length <= 20 &&
    a[key].every((item: unknown) =>
      typeof item === "string" && item.length <= 1000
    )
  );
}

Deno.serve(async (req: Request): Promise<Response> => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: corsHeaders,
    });
  }

  // Nur POST zulassen
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  try {
    // --------------------------------------------------
    // 1. Secrets laden und Konfiguration prüfen
    // --------------------------------------------------

    const sharedSecret =
      Deno.env.get("INTEGRATION_SHARED_SECRET") ?? "";

    const signingSecret =
      Deno.env.get("INTEGRATION_SIGNING_SECRET") ?? "";

    if (
      sharedSecret.length < 32 ||
      signingSecret.length < 32 ||
      sharedSecret === signingSecret
    ) {
      console.error("AUTH_CONFIG_ERROR", {
        sharedSecretConfigured: sharedSecret.length >= 32,
        signingSecretConfigured: signingSecret.length >= 32,
        secretsAreDistinct: sharedSecret !== signingSecret,
      });

      return json({ error: "not_configured" }, 503);
    }

    // --------------------------------------------------
    // 2. Shared Secret prüfen
    // --------------------------------------------------

    const receivedSharedSecret =
      req.headers.get("X-Integration-Secret") ?? "";

    const sharedSecretMatches = safeEqual(
      receivedSharedSecret,
      sharedSecret,
    );

    console.log("AUTH_DIAG", {
      sharedHeaderPresent: receivedSharedSecret.length > 0,
      sharedHeaderLength: receivedSharedSecret.length,
      sharedSecretMatches,
    });

    if (!sharedSecretMatches) {
      // TEMPORÄRE DIAGNOSE: nach erfolgreichem Test entfernen
      return json({ error: "shared_secret_mismatch" }, 401);
    }

    // --------------------------------------------------
    // 3. Timestamp prüfen
    // --------------------------------------------------

    const tsHeader =
      req.headers.get("X-Integration-Timestamp") ?? "";

    const ts = /^\d{10}$/.test(tsHeader)
      ? Number(tsHeader)
      : NaN;

    const currentTimestamp = Math.floor(Date.now() / 1000);

    const timestampDifference = Number.isFinite(ts)
      ? Math.abs(currentTimestamp - ts)
      : null;

    console.log("TIMESTAMP_DIAG", {
      timestampPresent: tsHeader.length > 0,
      timestampFormatValid: Number.isFinite(ts),
      differenceSeconds: timestampDifference,
    });

    if (
      !Number.isFinite(ts) ||
      Math.abs(currentTimestamp - ts) > MAX_SKEW_SECONDS
    ) {
      return json({ error: "stale_request" }, 401);
    }

    // --------------------------------------------------
    // 4. Original-Request-Body lesen
    // --------------------------------------------------

    const rawBody = await req.text();

    if (rawBody.length > MAX_BODY_LENGTH) {
      return json({ error: "payload_too_large" }, 413);
    }

    // --------------------------------------------------
    // 5. HMAC-Signatur prüfen
    // --------------------------------------------------

    const signature = (
      req.headers.get("X-Integration-Signature") ?? ""
    ).toLowerCase();

    const query = new URL(req.url).search;

    const message =
      `${tsHeader}.${req.method}.${query}.${rawBody}`;

    const signatureValid = await verifySignature(
      signingSecret,
      message,
      signature,
    );

    console.log("HMAC_DIAG", {
      signatureHeaderPresent: signature.length > 0,
      signatureLength: signature.length,
      signatureValid,
      method: req.method,
      queryLength: query.length,
      bodyLength: rawBody.length,
    });

    if (!signatureValid) {
      // TEMPORÄRE DIAGNOSE: nach erfolgreichem Test entfernen
      return json({ error: "signature_mismatch" }, 401);
    }

    // --------------------------------------------------
    // 6. Supabase Admin Client
    // --------------------------------------------------

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";

    const serviceRoleKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !serviceRoleKey) {
      console.error("SUPABASE_CONFIG_ERROR", {
        urlConfigured: supabaseUrl.length > 0,
        serviceRoleConfigured: serviceRoleKey.length > 0,
      });

      return json({ error: "not_configured" }, 503);
    }

    const admin = createClient(
      supabaseUrl,
      serviceRoleKey,
    );

    // --------------------------------------------------
    // 7. Replay-Schutz und Rate-Limit
    // --------------------------------------------------

    const { data: gate, error: gateError } = await admin.rpc(
      "integration_register_request",
      {
        p_signature: signature,
      },
    );

    if (gateError) {
      console.error("REQUEST_REGISTRATION_FAILED", gateError);

      return json({ error: "unavailable" }, 503);
    }

    if (gate === "replay") {
      return json({ error: "replayed_request" }, 409);
    }

    if (gate === "rate_limited") {
      return new Response(
        JSON.stringify({ error: "rate_limited" }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
            "Retry-After": "60",
          },
        },
      );
    }

    if (gate !== "ok") {
      console.error("REQUEST_GATE_UNEXPECTED", {
        gate,
      });

      return json({ error: "unavailable" }, 503);
    }

    // --------------------------------------------------
    // 8. Feature Flag prüfen
    // --------------------------------------------------

    const { data: enabled, error: flagError } =
      await admin.rpc(
        "feature_enabled",
        {
          p_key: "n8n_automation",
        },
      );

    if (flagError) {
      console.error("FEATURE_FLAG_ERROR", flagError);

      return json({ error: "unavailable" }, 503);
    }

    if (enabled !== true) {
      return json({ error: "disabled" }, 503);
    }

    // --------------------------------------------------
    // 9. JSON Body validieren
    // --------------------------------------------------

    let body: any;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({ error: "invalid_json" }, 400);
    }

    const mode = body?.mode ?? "save";
    const requestId = body?.request_id;
    const analysis = body?.analysis;

    if (
      typeof requestId !== "string" ||
      !UUID.test(requestId)
    ) {
      return json({ error: "invalid_request_id" }, 400);
    }

    // --------------------------------------------------
    // 9a. Lesender Status-Check vor der KI-Analyse
    // --------------------------------------------------

    if (mode === "status") {
      const {
        data: existing,
        error: statusError,
      } = await admin
        .from("care_requests")
        .select("id, ai_extraction")
        .eq("id", requestId)
        .maybeSingle();

      if (statusError) {
        console.error("AI_EXTRACTION_STATUS_CHECK_FAILED", statusError);
        return json({ error: "internal" }, 500);
      }

      if (!existing) {
        return json({ error: "request_not_found" }, 404);
      }

      return json({
        already_processed: existing.ai_extraction !== null,
        request_id: existing.id,
      });
    }

    // Nur der bisherige Save-Modus ist zusätzlich erlaubt.
    if (mode !== "save" || !validAnalysis(analysis)) {
      console.error("INVALID_AI_EXTRACTION_BODY", {
        mode,
        analysisValid: validAnalysis(analysis),
      });

      return json({ error: "invalid_body" }, 400);
    }

    // --------------------------------------------------
    // 10. AI-Analyse speichern
    //     Nur wenn ai_extraction noch NULL ist
    // --------------------------------------------------

    const { data, error } = await admin
      .from("care_requests")
      .update({
        ai_extraction: analysis,
      })
      .eq("id", requestId)
      .is("ai_extraction", null)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("AI_EXTRACTION_UPDATE_FAILED", error);

      return json({ error: "internal" }, 500);
    }

    if (!data) {
      // Prüfen, ob die Anfrage bereits erfolgreich analysiert wurde.
      const {
        data: existing,
        error: existingError,
      } = await admin
        .from("care_requests")
        .select("id, ai_extraction")
        .eq("id", requestId)
        .maybeSingle();

      if (existingError) {
        console.error("AI_EXTRACTION_EXISTING_CHECK_FAILED", existingError);
        return json({ error: "internal" }, 500);
      }

      if (!existing) {
        return json({ error: "request_not_found" }, 404);
      }

      if (existing.ai_extraction !== null) {
        console.log("AI_EXTRACTION_ALREADY_PROCESSED", {
          requestId: existing.id,
        });

        return json({
          updated: 0,
          already_processed: true,
          request_id: existing.id,
        });
      }

      // Keine erfolgreiche Verarbeitung vortäuschen.
      return json({ error: "not_processed" }, 409);
    }

    // --------------------------------------------------
    // 11. Erfolg
    // --------------------------------------------------

    console.log("AI_EXTRACTION_SAVED", {
      requestId: data.id,
    });

    return json({
      updated: 1,
      request_id: data.id,
    });
  } catch (error) {
    console.error("AI_EXTRACTION_FUNCTION_FAILED", error);

    return json({ error: "internal" }, 500);
  }
});
