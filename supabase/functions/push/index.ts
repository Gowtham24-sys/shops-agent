// Notifications. Deploy with verify_jwt = false: customers have no login; owner actions check the token here.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handlePush, type PushStore } from "./actions.ts";
import { sendPush, vapidKeys, type Keys, type Sub } from "./webpush.ts";

const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(Deno.env.get("SUPABASE_URL")!, service);
const must = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };

// The signing keys are made here on first use and stay in a table only the server can read.
async function keys(): Promise<Keys> {
  const read = async () => must(await db.from("push_config").select("public_key,private_key").maybeSingle()) as { public_key: string; private_key: string } | null;
  let row = await read();
  if (!row) {
    const k = await vapidKeys();
    must(await db.from("push_config").upsert({ id: true, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true }));
    row = (await read())!;
  }
  return { publicKey: row.public_key, privateKey: row.private_key };
}

const linked = async (kind: string, ref: string) => {
  const rows = must(await db.from("push_links").select("push_subs(endpoint,p256dh,auth)").eq("kind", kind).eq("ref", ref).limit(500)) as unknown as { push_subs: Sub }[];
  return rows.map((r) => r.push_subs);
};

const store: PushStore = {
  publicKey: async () => (await keys()).publicKey,
  ownShop: async (id) => must(await db.from("shops").select("id,name,slug").eq("owner_id", id).eq("blocked", false).maybeSingle()),
  shopsBySlug: async (slugs) => slugs.length ? must(await db.from("shops").select("id,name,slug").in("slug", slugs).eq("blocked", false))! : [],
  shopById: async (id) => must(await db.from("shops").select("id,name,slug").eq("id", id).maybeSingle()),
  saveSub: async (sub, shopId) => { must(await db.from("push_subs").upsert({ ...sub, ...(shopId && { shop_id: shopId }) }, { onConflict: "endpoint" })); },
  unownSub: async (endpoint) => { must(await db.from("push_subs").update({ shop_id: null }).eq("endpoint", endpoint)); },
  setFollows: async (endpoint, ids) => {
    must(await db.from("push_links").delete().eq("endpoint", endpoint).eq("kind", "follow"));
    if (ids.length) must(await db.from("push_links").insert(ids.map((id) => ({ endpoint, kind: "follow", ref: id, shop_id: id }))));
  },
  addChats: async (endpoint, chats) => { if (chats.length) must(await db.from("push_links").upsert(chats.map((c) => ({ endpoint, kind: "chat", ref: c.token, shop_id: c.shopId })), { onConflict: "endpoint,kind,ref" })); },
  sub: async (endpoint) => must(await db.from("push_subs").select("endpoint,p256dh,auth").eq("endpoint", endpoint).maybeSingle()),
  ownerSubs: async (id) => must(await db.from("push_subs").select("endpoint,p256dh,auth").eq("shop_id", id).limit(20))!,
  followerSubs: (id) => linked("follow", id),
  chatSubs: (token) => linked("chat", token),
  dropSub: async (endpoint) => { must(await db.from("push_subs").delete().eq("endpoint", endpoint)); },
  question: async (id) => (await db.from("questions").select("shop_id,chat_token,question,answer").eq("id", id).maybeSingle()).data,
  product: async (id) => (await db.from("products").select("shop_id,name,size,price").eq("id", id).maybeSingle()).data,
  offersSince: async (ids, since) => ids.length ? must(await db.from("offers").select("shop_id,kind,product_id,text,created_at").in("shop_id", ids).gte("created_at", since).order("created_at", { ascending: false }).limit(100))! : [],
  addOffer: async (o) => { must(await db.from("offers").insert(o)); },
};

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey, authorization, x-client-info" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const input = await req.json();
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    const internal = token === service;
    const userId = token && !internal ? (await db.auth.getUser(token)).data.user?.id ?? null : null;
    let pair: Keys | undefined;
    const out = await handlePush(input, { userId, internal }, store, async (sub, message) => sendPush(sub, pair ??= await keys(), message));
    return Response.json(out.body, { status: out.status, headers: cors });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "something went wrong" }, { status: 500, headers: cors });
  }
});
