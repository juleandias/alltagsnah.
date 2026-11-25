import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  try {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) return json({ error: "unauthorized" }, 401);
    const userId = userData.user.id;

    const body = await req.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.slice(0, 40) : "";
    if (!code) return json({ error: "invalid_request" }, 400);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: ok, error: consumeError } = await admin.rpc("consume_mfa_recovery_code", {
      p_user: userId,
      p_code: code,
    });
    if (consumeError) {
      const limited = (consumeError.message ?? "").includes("Too many attempts");
      if (!limited) console.error("consume recovery code failed", consumeError);
      return json({ error: limited ? "rate_limited" : "failed" }, limited ? 429 : 500);
    }
    if (ok !== true) return json({ error: "invalid_code" }, 400);

    const { data: factors, error: listError } = await admin.auth.admin.mfa.listFactors({ userId });
    if (listError) {
      console.error("list factors failed", listError);
      return json({ error: "failed" }, 500);
    }
    for (const factor of factors?.factors ?? []) {
      const { error: delError } = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
      if (delError) {
        console.error("delete factor failed", delError);
        return json({ error: "failed" }, 500);
      }
    }
    return json({ ok: true });
  } catch (err) {
    console.error("mfa recovery error", err);
    return json({ error: "failed" }, 500);
  }
});
