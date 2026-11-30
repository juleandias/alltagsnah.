import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 10 * 1024 * 1024;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function tailIncludes(bytes: Uint8Array, needle: number[], window: number) {
  const from = Math.max(0, bytes.length - window);
  for (let index = bytes.length - needle.length; index >= from; index--) {
    if (startsWith(bytes, needle, index)) return true;
  }
  return false;
}

const PDF_ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|AA|OpenAction\s*<<[^>]*\/S\s*\/JavaScript)\b/;

function checkContent(bytes: Uint8Array, mime: string): string | null {
  if (bytes.length === 0) return "empty_file";
  if (bytes.length > MAX_BYTES) return "too_large";
  if (mime === "application/pdf") {
    if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "signature_mismatch";
    if (!tailIncludes(bytes, [0x25, 0x25, 0x45, 0x4f, 0x46], 2048)) return "malformed_file";
    if (PDF_ACTIVE.test(new TextDecoder("latin1").decode(bytes))) return "active_content";
    return null;
  }
  if (mime === "image/png") {
    if (!startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "signature_mismatch";
    if (!startsWith(bytes, [0x49, 0x48, 0x44, 0x52], 12)) return "malformed_file";
    if (!tailIncludes(bytes, [0x49, 0x45, 0x4e, 0x44], 64)) return "malformed_file";
    return null;
  }
  if (mime === "image/jpeg") {
    if (!startsWith(bytes, [0xff, 0xd8, 0xff])) return "signature_mismatch";
    if (!tailIncludes(bytes, [0xff, 0xd9], 64)) return "malformed_file";
    return null;
  }
  return "type_not_allowed";
}

async function scanForMalware(bytes: Uint8Array): Promise<"clean" | "infected" | "failed" | "not_configured"> {
  const url = Deno.env.get("MALWARE_SCAN_URL") ?? "";
  const token = Deno.env.get("MALWARE_SCAN_TOKEN") ?? "";
  if (!url || !token) return "not_configured";
  if (!url.startsWith("https://")) return "failed";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: bytes,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return "failed";
    const body = await response.json().catch(() => null);
    if (body?.status === "clean") return "clean";
    if (body?.status === "infected") return "infected";
    return "failed";
  } catch (err) {
    console.error("neighborhood malware scan failed", err instanceof Error ? err.name : "unknown");
    return "failed";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  try {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => null);
    const id = typeof body?.document_id === "string" && UUID.test(body.document_id) ? body.document_id : null;
    if (!id) return json({ error: "invalid_body" }, 400);

    const { data: doc, error: docError } = await userClient
      .from("neighborhood_assistance_documents")
      .select("id, uploaded_by, storage_path, mime_type, size_bytes, status")
      .eq("id", id)
      .maybeSingle();
    if (docError) {
      console.error("neighborhood document lookup failed", docError.code);
      return json({ error: "unavailable" }, 503);
    }
    if (!doc || doc.uploaded_by !== userData.user.id) return json({ error: "not_found" }, 404);
    if (doc.status !== "quarantined") return json({ status: doc.status });

    const admin = createClient(url, serviceKey);
    const { data: blob, error: downloadError } = await admin.storage.from("neighborhood-assistance").download(doc.storage_path);
    if (downloadError || !blob) {
      console.error("neighborhood quarantine download failed", downloadError?.name);
      return json({ status: "quarantined" }, 202);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());

    const reject = async (reason: string, scan: string) => {
      const { error: removeError } = await admin.storage.from("neighborhood-assistance").remove([doc.storage_path]);
      if (removeError) console.error("neighborhood rejected file removal failed", removeError.name);
      const { error } = await admin.rpc("neighborhood_document_set_verification", {
        p_id: id, p_status: "rejected", p_reason: reason, p_scan: scan,
      });
      if (error) console.error("neighborhood verification update failed", error.code);
      return json({ status: "rejected", reason });
    };

    const problem = bytes.length !== Number(doc.size_bytes) ? "size_mismatch" : checkContent(bytes, doc.mime_type);
    if (problem) return await reject(problem, "pending");

    const scan = await scanForMalware(bytes);
    if (scan === "infected") return await reject("malware_detected", "infected");
    const { data: required, error: flagError } = await admin.rpc("feature_enabled", { p_key: "malware_scan_required" });
    if (flagError) console.error("neighborhood malware scan setting failed", flagError.code);
    const mustScan = flagError ? true : required === true;
    const next = scan === "clean" || (!mustScan && scan === "not_configured") ? "available" : "quarantined";
    const { data: final, error: setError } = await admin.rpc("neighborhood_document_set_verification", {
      p_id: id, p_status: next, p_reason: null, p_scan: scan,
    });
    if (setError) {
      console.error("neighborhood verification update failed", setError.code);
      return json({ error: "internal" }, 500);
    }
    return json({ status: final, scan });
  } catch (err) {
    console.error("neighborhood-document-verify failed", err instanceof Error ? err.name : "unknown");
    return json({ error: "internal" }, 500);
  }
});
