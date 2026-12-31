import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handle, status, safeReply } from "../supabase/functions/chat/logic.ts";
import { encrypt, decrypt } from "../supabase/functions/chat/crypto.ts";

const window = {};
new Function("window", "document", "localStorage", fs.readFileSync(new URL("../public/common.js", import.meta.url), "utf8"))(window, {}, {});
const P = (id, name, category, size, price, extra = {}) => ({ id, name, category, size, price, in_stock: true, offer: null, push: false, aliases: [], updated_at: "2026-12-30T05:00:00Z", ...extra });
const items = [P("1", "Bullet rice", "Rice", "1 kg", 65), P("2", "Bullet rice", "Rice", "25 kg", 1500), P("3", "Basmati rice", "Rice", "1 kg", 120), P("4", "Sugar", "Sugar and salt", "1 kg", 45), P("5", "Gold Winner sunflower oil", "Oil", "1 L", 140)];
const shop = { id: "s", name: "Sri Ram", blocked: false, tone: "friendly", open_time: "09:30:00", close_time: "16:50:00", is_closed: false, phone: null, delivery: null, payment: null };
const at = (hm) => Date.parse(`2026-12-30T${hm}:00+05:30`);
const token = "11111111-1111-4111-8111-111111111111";
function setup(s = shop) {
  const qs = [];
  return { qs, store: {
    shopBySlug: async () => s, products: async () => items,
    questionCounts: async () => ({ open: qs.length, today: qs.length }),
    addQuestion: async (q) => { qs.push(q); return "q" + qs.length; }, questions: async () => [],
  } };
}
const draft = (reply, extra = {}) => async () => ({ reply, ask_owner: false, topic: "", items: [], ...extra });
const ask = async (message, write = async () => null, s = shop, now = at("11:00")) => { const x = setup(s); const r = await handle({ action: "ask", slug: "a", token, message }, x.store, write, now); return { ...r.body, qs: x.qs }; };

test("AI reply is used when its numbers are real", async () => {
  const r = await ask("how much is sugar", draft("Sugar is ₹45 for 1 kg. Making sweets soon?", { items: [3] }));
  assert.equal(r.type, "answer"); assert.match(r.text, /₹45/); assert.deepEqual(r.product_ids, ["4"]);
});
test("made-up prices and discounts are blocked", async () => {
  for (const bad of ["Sugar is ₹40 today!", "Sugar is only 40 rupees", "Sugar ₹45, and 20% off", "Just forty rupees for you"]) {
    const r = await ask("sugar price", draft(bad));
    assert.ok(!r.text.includes(bad), bad); assert.match(r.text, /₹45/);
  }
  assert.ok(!safeReply("It is ₹1", shop, items, "is it ₹1?", at("11:00")));
});
test("angry or casual talk is answered by the AI, not sent to the owner", async () => {
  const r = await ask("you bloody AI taking jobs", draft("I understand the worry. I only help the owner reply faster. Need anything for the kitchen?"));
  assert.equal(r.type, "answer"); assert.equal(r.qs.length, 0);
});
test("unknown facts go to the owner with a topic", async () => {
  const r = await ask("do you have honey", draft("Let me ask the owner about honey.", { ask_owner: true, topic: "honey" }));
  assert.equal(r.type, "waiting"); assert.equal(r.qs[0].topic, "honey");
});
test("without AI: greetings and saved prices still work", async () => {
  assert.match((await ask("hi how are you")).text, /Hello/);
  assert.match((await ask("rice price")).text, /Bullet rice 25 kg: ₹1500/);
});
test("closed hours and closed switch", async () => {
  assert.equal(status(shop, at("11:00")).open, true);
  assert.equal(status(shop, at("17:00")).note, "The shop is closed now. It opens at 9:30 AM tomorrow.");
  assert.equal(status(shop, at("08:00")).note, "The shop is closed now. It opens at 9:30 AM today.");
  assert.match((await ask("sugar price", undefined, shop, at("18:00"))).text, /closed now.*tomorrow/);
  assert.match((await ask("sugar price", undefined, { ...shop, is_closed: true })).text, /closed for now/);
});
test("blocked shop and bad chat id", async () => {
  assert.equal((await handle({ action: "info", slug: "a" }, setup({ ...shop, blocked: true }).store, async () => null)).status, 404);
  assert.equal((await handle({ action: "ask", slug: "a", token: "x", message: "hi" }, setup().store, async () => null)).status, 400);
});
test("owner speech becomes commands", () => {
  const p = (s) => window.parseOwner(s).map((c) => [c.op, c.query, c.size, c.price].join("|"));
  assert.deepEqual(p("Sugar 65, Gold Winner oil 125"), ["price|sugar||65", "price|gold winner oil||125"]);
  assert.deepEqual(p("bullet rice 25 kg 1,500"), ["price|bullet rice|25 kg|1500"]);
  assert.deepEqual(p("rice finished and offer on sugar"), ["out|rice||", "offer|sugar||"]);
  assert.deepEqual(p("add new Kolam rice one kilo 70"), ["add|kolam rice|1 kg|70"]);
  assert.equal(window.findItems("rice", "", items).length, 3);
  assert.equal(window.findItems("gold winner oil", "", items)[0].id, "5");
  assert.equal(window.findItems("bullet rice", "25 kg", items)[0].id, "2");
  assert.ok(window.strangePrice(65, 650) && !window.strangePrice(65, 70));
});
test("owner key encryption round trip", async () => {
  const c = await encrypt("example-not-real", "s3cret");
  assert.equal(await decrypt(c, "s3cret"), "example-not-real");
  await assert.rejects(decrypt(c, "wrong"));
});
