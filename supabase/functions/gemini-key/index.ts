// Signed-in owner saves or removes their own AI key (deploy with verify_jwt = true).
import { createClient } from "npm:@supabase/supabase-js@2";
import { encrypt } from "./crypto.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey, authorization, x-client-info" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const jwt = req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user) return reply({ error: "please sign in" }, 401);
  const { data: shop } = await db.from("shops").select("id").eq("owner_id", user.id).maybeSingle();
  if (!shop) return reply({ error: "create your shop first" }, 400);
  const { key, remove } = await req.json();
  if (remove) {
    const { error } = await db.from("shop_secrets").delete().eq("shop_id", shop.id);
    return error ? reply({ error: "could not remove" }, 500) : reply({ ok: true });
  }
  if (typeof key !== "string" || key.length < 20 || key.length > 200) return reply({ error: "that does not look like a key" }, 400);
  const secret = Deno.env.get("KEY_ENCRYPTION_SECRET");
  if (!secret) return reply({ error: "key saving is not set up yet" }, 503);
  const check = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key } });
  if (!check.ok) return reply({ error: "Google did not accept this key" }, 400);
  const { error } = await db.from("shop_secrets").upsert({ shop_id: shop.id, key_cipher: await encrypt(key, secret), updated_at: new Date().toISOString() });
  return error ? reply({ error: "could not save" }, 500) : reply({ ok: true });
});
