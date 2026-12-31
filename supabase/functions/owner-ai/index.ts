// Turns the owner's free speech into simple commands. It changes nothing itself:
// the owner's browser applies them with the owner's own permissions. (verify_jwt = true)
import { createClient } from "npm:@supabase/supabase-js@2";
import { decrypt } from "./crypto.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey, authorization, x-client-info" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const SYSTEM = 'A grocery shop owner in India speaks or types to update the shop. Turn it into JSON {"commands":[{"op":"price"|"out"|"in"|"offer"|"nooffer"|"add","query":string,"size":string,"price":number|null}]}. ' +
  'query is the item or type, using the name from the list when it clearly means one, else the words said (keep it general, e.g. "rice", if the type is not said). size like "1 kg", "500 g", "1 L" or "". Never invent a price. If it is not a shop update, return no commands.';

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const { data: { user } } = await db.auth.getUser(req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "");
    if (!user) return reply({ error: "please sign in" }, 401);
    const { data: shop } = await db.from("shops").select("id").eq("owner_id", user.id).maybeSingle();
    if (!shop) return reply({ error: "create your shop first" }, 400);
    const text = String((await req.json()).text ?? "").slice(0, 500);
    const { data: own } = await db.from("shop_secrets").select("key_cipher").eq("shop_id", shop.id).maybeSingle();
    const secret = Deno.env.get("KEY_ENCRYPTION_SECRET");
    const key = own && secret ? await decrypt(own.key_cipher, secret) : Deno.env.get("GEMINI_API_KEY");
    const { data: allowed } = await db.rpc("bump_ai_usage", { p_shop: shop.id, p_limit: own ? 1000 : 200 });
    if (!key || !allowed || !text) return reply({ commands: [], ai: false });
    const { data: items } = await db.from("products").select("name,size,brand").eq("shop_id", shop.id).limit(1000);
    const model = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: "user", parts: [{ text: `LIST:\n${(items ?? []).map((p) => `${p.name} ${p.size}${p.brand ? ` (${p.brand})` : ""}`).join("\n")}\n\nOWNER SAID: ${JSON.stringify(text)}` }] }], generationConfig: { responseMimeType: "application/json" } }),
    });
    if (!res.ok) return reply({ commands: [], ai: false });
    const out = JSON.parse((await res.json()).candidates[0].content.parts[0].text);
    return reply({ commands: Array.isArray(out.commands) ? out.commands.slice(0, 20) : [], ai: true });
  } catch (e) {
    console.error(e);
    return reply({ commands: [], ai: false });
  }
});
