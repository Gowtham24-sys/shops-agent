import { test } from "node:test";
import assert from "node:assert/strict";
import { handle, match, WAIT_MS } from "../supabase/functions/chat/logic.ts";
import { encrypt, decrypt } from "../supabase/functions/chat/crypto.ts";
import fs from "node:fs";

const window = {};
new Function("window", fs.readFileSync(new URL("../public/catalog.js", import.meta.url), "utf8"))(window);
new Function("window", "document", "localStorage", fs.readFileSync(new URL("../public/common.js", import.meta.url), "utf8"))(window, {}, {});
const products = window.CATALOG.map(([name, size, aliases], i) => ({ id: "p" + i, name, size, aliases, price: 40 + i, in_stock: true, updated_at: "2026-12-30T05:00:00Z" }));
const names = (m) => match(m, products)?.map((p) => p.name) ?? null;

test("clear price questions match in English, Tanglish and Tamil", () => {
  assert.deepEqual(names("Sugar price?"), ["Sugar"]);
  assert.deepEqual(names("sakkarai vilai enna anna"), ["Sugar"]);
  assert.deepEqual(names("சர்க்கரை விலை என்ன?"), ["Sugar"]);
  assert.deepEqual(names("do you have 1kg toor dal"), ["Toor dal"]);
  assert.deepEqual(names("rice and salt price").sort(), ["Rice", "Salt"]);
});
test("anything more than price or stock is not guessed", () => {
  for (const m of ["coconut oil price", "do you deliver rice", "palm sugar", "honey irukka", "is the rice good quality", "teapot"])
    assert.equal(match(m, products), null, m);
});

function setup(list = products) {
  const qs = [];
  const store = {
    shopBySlug: async (s) => s === "abc" ? { id: "s1", name: "Murugan Stores", blocked: false } : s === "bad" ? { id: "s2", name: "x", blocked: true } : null,
    products: async () => list,
    questionCounts: async () => ({ open: qs.filter((q) => !q.answer).length, today: qs.length }),
    addQuestion: async (q) => { qs.push({ ...q, id: "q" + qs.length, answer: null, created_at: new Date().toISOString() }); return qs.at(-1).id; },
    questions: async (_, token) => qs.filter((q) => q.chat_token === token),
  };
  return { qs, store };
}
const token = "11111111-1111-4111-8111-111111111111";
const noAi = async () => null;
const ask = (s, message, pick = noAi, extra = {}) => handle({ action: "ask", slug: "abc", token, message, ...extra }, s, pick).then((r) => r.body);

test("saved price is answered with its date", async () => {
  const r = await ask(setup().store, "sugar price");
  assert.equal(r.type, "answer");
  assert.equal(r.text, "Sugar 1 kg: ₹41, In stock (updated 30 Dec 2026)");
});
test("unknown goes to the owner, then the reply comes back; silence is 'not confirmed'", async () => {
  const { qs, store } = setup();
  assert.equal((await ask(store, "honey irukka")).type, "waiting");
  let p = await handle({ action: "poll", slug: "abc", token }, store, noAi);
  assert.equal(p.body.replies[0].expired, false);
  p = await handle({ action: "poll", slug: "abc", token }, store, noAi, Date.now() + WAIT_MS + 1000);
  assert.equal(p.body.replies[0].expired, true);
  qs[0].answer = "Yes, ₹250";
  p = await handle({ action: "poll", slug: "abc", token }, store, noAi);
  assert.equal(p.body.replies[0].answer, "Yes, ₹250");
});
test("the AI can only pick saved items; it cannot write a price", async () => {
  const lying = async () => ({ match: [1], greeting: false, text: "Sugar is ₹1" });
  const r = await ask(setup().store, "sweet crystals cost", lying);
  assert.match(r.text, /₹41/);
  assert.equal((await ask(setup().store, "xyz", async () => ({ match: [99], greeting: false }))).type, "waiting");
});
test("item without a price is asked, not guessed; out of stock is said", async () => {
  const noPrice = products.map((p) => ({ ...p, price: null }));
  assert.equal((await ask(setup(noPrice).store, "sugar price")).type, "waiting");
  const gone = products.map((p) => ({ ...p, in_stock: false }));
  assert.match((await ask(setup(gone).store, "sugar price")).text, /Out of stock/);
});
test("limits, blocked shops and bad input", async () => {
  const { qs, store } = setup();
  for (let i = 0; i < 8; i++) await ask(store, "honey " + i);
  assert.equal(qs.length, 5);
  assert.equal((await handle({ action: "info", slug: "bad" }, store, noAi)).status, 404);
  assert.equal((await handle({ action: "ask", slug: "abc", token: "x", message: "hi" }, store, noAi)).status, 400);
});
test("quick update reads exact items only", () => {
  const r = window.parseQuick("sugar 45, oil ₹89, soap out, ghee 500", products);
  assert.deepEqual(r.map((x) => x.error ? "?" : [x.product.name, x.change.price ?? "out"].join(":")), ["Sugar:45", "Cooking oil:89", "Soap:out", "?"]);
});
test("owner key encryption round trip", async () => {
  const c = await encrypt("AIza-example-not-real", "s3cret");
  assert.ok(!c.includes("AIza"));
  assert.equal(await decrypt(c, "s3cret"), "AIza-example-not-real");
  await assert.rejects(decrypt(c, "wrong"));
});
