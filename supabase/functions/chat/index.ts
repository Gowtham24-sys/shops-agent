// Public endpoint for customers (deploy with verify_jwt = false).
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, geminiWriter, geminiHearer, type Store } from "./logic.ts";
import { decrypt } from "./crypto.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const must = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };

// ponytail: reads every priced item per search. Fine for some tens of shops; filter in SQL after that.
const listItems: Store["listItems"] = async (ids) => {
  const all = [];
  for (let from = 0; ids.length && from < 20000; from += 1000) {
    const page = must(await db.from("products").select("id,shop_id,name,category,size,price,in_stock,aliases,updated_at,brand").in("shop_id", ids).eq("in_stock", true).not("price", "is", null).order("id").range(from, from + 999))!;
    all.push(...page);
    if (page.length < 1000) break;
  }
  return all as Awaited<ReturnType<Store["listItems"]>>;
};

// Tell the owner's phone. A failed notification must not fail the customer's message.
const notify = (body: unknown) => fetch(Deno.env.get("SUPABASE_URL")! + "/functions/v1/push", { method: "POST", signal: AbortSignal.timeout(4000), headers: { "content-type": "application/json", authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }, body: JSON.stringify(body) }).then(() => {}, (e) => console.error("notify", String(e)));

const store: Store = {
  listShops: async () => must(await db.from("shops").select("id,slug,name,lat,lng,photo,blocked,tone,open_time,close_time,is_closed,phone,delivery,payment").eq("basic_done", true).eq("blocked", false).eq("hidden", false).order("name").limit(500))!,
  listItems,
  shopBySlug: async (slug) => must(await db.from("shops").select("id,name,lat,lng,blocked,tone,open_time,close_time,is_closed,phone,delivery,payment").eq("slug", slug).maybeSingle()),
  products: async (id) => must(await db.from("products").select("id,name,category,size,price,in_stock,offer,push,aliases,updated_at,brand,mrp,photo").eq("shop_id", id).order("name"))!,
  questionCounts: async (id, token) => {
    const since = new Date(Date.now() - 86400000).toISOString();
    const open = await db.from("questions").select("id", { count: "exact", head: true }).eq("shop_id", id).eq("chat_token", token).is("answer", null);
    const today = await db.from("questions").select("id", { count: "exact", head: true }).eq("shop_id", id).gte("created_at", since);
    if (open.error || today.error) throw open.error ?? today.error;
    return { open: open.count ?? 0, today: today.count ?? 0 };
  },
  addQuestion: async (q) => {
    const id = must(await db.from("questions").insert(q).select("id").single())!.id;
    await notify({ action: "asked", question_id: id });
    return id;
  },
  questions: async (id, token) => must(await db.from("questions").select("id,answer,created_at").eq("shop_id", id).eq("chat_token", token).order("created_at").limit(20))!,
  chat: {
    add: async (shop_id, chat_token, who, text) => {
      await db.from("chats").delete().eq("shop_id", shop_id).lt("last_at", new Date(Date.now() - 86400000).toISOString());
      // A new or returning customer alerts the owner, at most once a minute for a shop.
      const recent = who === "c" ? must(await db.from("chats").select("chat_token,last_at").eq("shop_id", shop_id).gte("last_at", new Date(Date.now() - 600000).toISOString()))! : [];
      const alert = who === "c" && !recent.some((r) => r.chat_token === chat_token || Date.parse(r.last_at) > Date.now() - 60000);
      const chat = must(await db.from("chats").upsert({ shop_id, chat_token, last_at: new Date().toISOString() }, { onConflict: "shop_id,chat_token" }).select("live_until").single())!;
      // A ceiling per shop, so nobody can fill the database through the public chat.
      const { count } = await db.from("chat_lines").select("id", { count: "exact", head: true }).eq("shop_id", shop_id);
      if ((count ?? 0) < 3000) must(await db.from("chat_lines").insert({ shop_id, chat_token, who, text }));
      if (alert) {
        const sending = notify({ action: "chatting", shop_id, text });
        // Sent after the reply where the server allows it, so the customer does not wait.
        const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
        if (runtime) runtime.waitUntil(sending); else await sending;
      }
      return !!chat.live_until && Date.parse(chat.live_until) > Date.now();
    },
    since: async (shop_id, chat_token, after) => {
      const chat = must(await db.from("chats").select("live_until").eq("shop_id", shop_id).eq("chat_token", chat_token).maybeSingle());
      if (!chat) return { live: false, lines: [] };
      const lines = must(await db.from("chat_lines").select("id,text").eq("shop_id", shop_id).eq("chat_token", chat_token).eq("who", "o").gt("id", after).order("id").limit(50))!;
      return { live: !!chat.live_until && Date.parse(chat.live_until) > Date.now(), lines };
    },
  },
};

const keyFor = async (shopId: string) => {
  // The all-shops assistant always uses the app's key, with its own daily limit.
  if (shopId === "main") {
    const key = Deno.env.get("GEMINI_API_KEY");
    return key && must(await db.rpc("bump_app_usage", { p_limit: 500 })) ? key : null;
  }
  const own = must(await db.from("shop_secrets").select("key_cipher").eq("shop_id", shopId).maybeSingle());
  const secret = Deno.env.get("KEY_ENCRYPTION_SECRET");
  let key = Deno.env.get("GEMINI_API_KEY") ?? null;
  if (own && secret) key = await decrypt(own.key_cipher, secret);
  if (!key) return null;
  return must(await db.rpc("bump_ai_usage", { p_shop: shopId, p_limit: own ? 1000 : 200 })) ? key : null;
};
const model = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const write = geminiWriter(keyFor, model), hear = geminiHearer(keyFor, model);

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey, authorization, x-client-info" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const input = await req.json();
    // A shop's own chat link is open to all. The all-shops assistant (the app) needs a logged-in customer.
    if (input?.action === "main") {
      const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
      const user = jwt ? (await db.auth.getUser(jwt)).data.user : null;
      if (!user) return Response.json({ error: "login needed" }, { status: 401, headers: cors });
      if (!must(await db.rpc("bump_user_usage", { p_user: user.id, p_limit: 100 }))) return Response.json({ error: "daily limit reached" }, { status: 429, headers: cors });
    }
    const out = await handle(input, store, write, Date.now(), hear);
    return Response.json(out.body, { status: out.status, headers: cors });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "something went wrong" }, { status: 500, headers: cors });
  }
});
