// Public endpoint for customers (deploy with verify_jwt = false).
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, geminiWriter, type Store } from "./logic.ts";
import { decrypt } from "./crypto.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const must = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };

const store: Store = {
  shopBySlug: async (slug) => must(await db.from("shops").select("id,name,blocked,tone,open_time,close_time,is_closed,phone,delivery,payment").eq("slug", slug).maybeSingle()),
  products: async (id) => must(await db.from("products").select("id,name,category,size,price,in_stock,offer,push,aliases,updated_at,brand,mrp,photo").eq("shop_id", id).order("name"))!,
  questionCounts: async (id, token) => {
    const since = new Date(Date.now() - 86400000).toISOString();
    const open = await db.from("questions").select("id", { count: "exact", head: true }).eq("shop_id", id).eq("chat_token", token).is("answer", null);
    const today = await db.from("questions").select("id", { count: "exact", head: true }).eq("shop_id", id).gte("created_at", since);
    if (open.error || today.error) throw open.error ?? today.error;
    return { open: open.count ?? 0, today: today.count ?? 0 };
  },
  addQuestion: async (q) => must(await db.from("questions").insert(q).select("id").single())!.id,
  questions: async (id, token) => must(await db.from("questions").select("id,answer,created_at").eq("shop_id", id).eq("chat_token", token).order("created_at").limit(20))!,
};

const write = geminiWriter(async (shopId) => {
  const own = must(await db.from("shop_secrets").select("key_cipher").eq("shop_id", shopId).maybeSingle());
  const secret = Deno.env.get("KEY_ENCRYPTION_SECRET");
  let key = Deno.env.get("GEMINI_API_KEY") ?? null;
  if (own && secret) key = await decrypt(own.key_cipher, secret);
  if (!key) return null;
  return must(await db.rpc("bump_ai_usage", { p_shop: shopId, p_limit: own ? 1000 : 200 })) ? key : null;
}, Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite");

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey, authorization, x-client-info" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const out = await handle(await req.json(), store, write);
    return Response.json(out.body, { status: out.status, headers: cors });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "something went wrong" }, { status: 500, headers: cors });
  }
});
