// Who may notify whom. The database and the sending are passed in, so this can be tested.
import { allowedEndpoint, type Sub } from "./webpush.ts";

export type Shop = { id: string; name: string; slug: string };
export type Offer = { shop_id: string; kind: string; product_id: string | null; text: string; created_at: string };
export type Message = { title: string; body: string; url: string };
export interface PushStore {
  publicKey(): Promise<string>;
  ownShop(userId: string): Promise<Shop | null>;
  shopsBySlug(slugs: string[]): Promise<Shop[]>;
  shopById(id: string): Promise<Shop | null>;
  /** shopId set means: this browser belongs to that shop's owner. */
  saveSub(sub: Sub, shopId?: string): Promise<void>;
  unownSub(endpoint: string): Promise<void>;
  setFollows(endpoint: string, shopIds: string[]): Promise<void>;
  addChats(endpoint: string, chats: { token: string; shopId: string }[]): Promise<void>;
  sub(endpoint: string): Promise<Sub | null>;
  ownerSubs(shopId: string): Promise<Sub[]>;
  followerSubs(shopId: string): Promise<Sub[]>;
  chatSubs(token: string): Promise<Sub[]>;
  dropSub(endpoint: string): Promise<void>;
  question(id: string): Promise<{ shop_id: string; chat_token: string; question: string; answer: string | null } | null>;
  product(id: string): Promise<{ shop_id: string; name: string; size: string; price: number | null } | null>;
  offersSince(shopIds: string[], since: string): Promise<Offer[]>;
  addOffer(o: Omit<Offer, "created_at">): Promise<void>;
}
export type Send = (sub: Sub, message: Message) => Promise<number>;
export type Caller = { userId: string | null; internal: boolean };

const OFFERS_A_DAY = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = (body: Record<string, unknown> = {}) => ({ status: 200, body });
const fail = (status: number, error: string) => ({ status, body: { error } });

export async function handlePush(input: any, who: Caller, store: PushStore, send: Send, now = Date.now()) {
  const deliver = async (subs: Sub[], message: Message) => {
    const done = await Promise.all(subs.slice(0, 500).map(async (s) => {
      const status = await send(s, message);
      if (status === 404 || status === 410) await store.dropSub(s.endpoint);
      return status >= 200 && status < 300;
    }));
    return done.filter(Boolean).length;
  };
  const slugs = (list: unknown) => (Array.isArray(list) ? list.slice(0, 50).map(String) : []);
  const mine = () => who.userId ? store.ownShop(who.userId) : null;

  switch (input?.action) {
    case "key":
      return ok({ key: await store.publicKey() });
    case "subscribe": {
      const s = input.sub;
      const sub = { endpoint: String(s?.endpoint ?? ""), p256dh: String(s?.keys?.p256dh ?? ""), auth: String(s?.keys?.auth ?? "") };
      if (!allowedEndpoint(sub.endpoint) || !/^[\w-]{80,100}$/.test(sub.p256dh) || !/^[\w-]{16,40}$/.test(sub.auth)) return fail(400, "bad subscription");
      let shop: Shop | null = null;
      if (input.owner) { shop = await mine(); if (!shop) return fail(401, "sign in as the shop owner"); }
      await store.saveSub(sub, shop?.id);
      if (Array.isArray(input.follows)) await store.setFollows(sub.endpoint, (await store.shopsBySlug(slugs(input.follows))).map((x) => x.id));
      if (Array.isArray(input.chats)) {
        const chats = input.chats.slice(0, 20).filter((c: any) => UUID.test(String(c?.token)));
        const found = await store.shopsBySlug(slugs(chats.map((c: any) => c.slug)));
        await store.addChats(sub.endpoint, chats.flatMap((c: any) => { const x = found.find((f) => f.slug === c.slug); return x ? [{ token: c.token, shopId: x.id }] : []; }));
      }
      return ok();
    }
    case "ownerOff":
      await store.unownSub(String(input.endpoint ?? ""));
      return ok();
    case "test": {
      const sub = await store.sub(String(input.endpoint ?? ""));
      if (!sub) return fail(404, "this phone is not registered");
      return ok({ status: await send(sub, { title: "NearShop", body: "Notifications are working.", url: "shops.html" }) });
    }
    case "inbox": {
      const shops = await store.shopsBySlug(slugs(input.slugs));
      const offers = await store.offersSince(shops.map((s) => s.id), new Date(now - 7 * 86400000).toISOString());
      return ok({ offers: offers.slice(0, 30).map((o) => { const s = shops.find((x) => x.id === o.shop_id)!; return { shop: s.name, slug: s.slug, text: o.text, created_at: o.created_at }; }) });
    }
    case "asked": { // from our own chat function only
      if (!who.internal) return fail(401, "not allowed");
      const q = await store.question(String(input.question_id));
      if (!q) return fail(404, "no such question");
      return ok({ sent: await deliver(await store.ownerSubs(q.shop_id), { title: "Customer question", body: q.question.slice(0, 180), url: "./" }) });
    }
    case "chatting": { // from our own chat function only
      if (!who.internal) return fail(401, "not allowed");
      return ok({ sent: await deliver(await store.ownerSubs(String(input.shop_id)), { title: "A customer is chatting", body: String(input.text ?? "").slice(0, 180), url: "./" }) });
    }
    case "answered": {
      const shop = await mine();
      const q = shop && await store.question(String(input.question_id));
      if (!shop || !q || q.shop_id !== shop.id || !q.answer) return fail(401, "not allowed");
      return ok({ sent: await deliver(await store.chatSubs(q.chat_token), { title: `${shop.name} replied`, body: q.answer.slice(0, 180), url: `shop.html?s=${encodeURIComponent(shop.slug)}` }) });
    }
    case "offer":
    case "drop": {
      const shop = await mine();
      if (!shop) return fail(401, "sign in as the shop owner");
      const today = await store.offersSince([shop.id], new Date(now - 86400000).toISOString());
      const same = today.filter((o) => o.kind === input.action);
      let text: string, product_id: string | null = null;
      if (input.action === "offer") {
        text = String(input.text ?? "").trim().slice(0, 200);
        if (!text) return fail(400, "empty offer");
        if (same.length >= OFFERS_A_DAY) return fail(429, "3 offers a day is the limit");
      } else {
        const p = await store.product(String(input.product_id));
        if (!p || p.shop_id !== shop.id || p.price === null) return fail(400, "unknown item");
        product_id = String(input.product_id);
        if (same.length >= 10 || same.some((o) => o.product_id === product_id)) return ok({ sent: 0 });
        text = `${`${p.name} ${p.size}`.trim()} is now ₹${p.price}`;
      }
      await store.addOffer({ shop_id: shop.id, kind: input.action, product_id, text });
      // Price drops notify only 3 times a day; the rest are still listed in the app.
      const sent = input.action === "drop" && same.length >= OFFERS_A_DAY ? 0
        : await deliver(await store.followerSubs(shop.id), { title: input.action === "offer" ? `Offer from ${shop.name}` : `Price drop at ${shop.name}`, body: text, url: `shop.html?s=${encodeURIComponent(shop.slug)}` });
      return ok({ sent });
    }
    default:
      return fail(400, "unknown action");
  }
}
