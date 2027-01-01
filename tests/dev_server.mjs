// Local demo only: the real pages and chat rules, with an in-memory database
// standing in for Supabase. No sign-in, no AI. Run: node tests/dev_server.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { handle } from "../supabase/functions/chat/logic.ts";

import { handlePush } from "../supabase/functions/push/actions.ts";

const root = new URL("../public/", import.meta.url).pathname;
const db = { shops: [], products: [], questions: [], money_entries: [], offers: [], subs: [], chats: [], chat_lines: [] };
const live = (c) => !!c?.live_until && Date.parse(c.live_until) > Date.now();
const theChat = (sid, t) => db.chats.find((c) => c.shop_id === sid && c.chat_token === t);
function addLine(l) {
  let c = theChat(l.shop_id, l.chat_token);
  if (!c) db.chats.push(c = { shop_id: l.shop_id, chat_token: l.chat_token, live_until: null });
  c.last_at = now();
  if (l.who === "o") c.live_until = new Date(Date.now() + 300000).toISOString();
  return live(c);
}
export const sent = [];
let n = 0, hasKey = false;
export const photos = new Map();
const now = () => new Date().toISOString();
const id = () => "00000000-0000-4000-8000-" + String(++n).padStart(12, "0");

const store = {
  shopBySlug: async (s) => db.shops.find((x) => x.slug === s) ?? null,
  listShops: async () => db.shops.filter((s) => s.basic_done && !s.blocked && !s.hidden),
  listItems: async (ids) => db.products.filter((p) => ids.includes(p.shop_id) && p.in_stock && p.price !== null),
  products: async (sid) => db.products.filter((p) => p.shop_id === sid),
  questionCounts: async (sid, t) => ({ open: db.questions.filter((q) => q.chat_token === t && !q.answer).length, today: db.questions.length }),
  addQuestion: async (q) => { const row = { id: id(), answer: null, created_at: now(), ...q }; db.questions.push(row); return row.id; },
  questions: async (sid, t) => db.questions.filter((q) => q.shop_id === sid && q.chat_token === t),
  chat: {
    add: async (shop_id, chat_token, who, text) => { const on = addLine({ shop_id, chat_token, who }); db.chat_lines.push({ id: ++n, shop_id, chat_token, who, text, created_at: now() }); return on; },
    since: async (sid, t, after) => ({ live: live(theChat(sid, t)), lines: db.chat_lines.filter((l) => l.shop_id === sid && l.chat_token === t && l.who === "o" && l.id > after) }),
  },
};

function query({ table, op, values, filters }) {
  const rows = db[table];
  const hit = rows.filter((r) => filters.every(([k, v]) => (r[k] ?? null) === v));
  const made = [];
  if (op === "insert") for (const v of [values].flat()) { const row = ({ id: id(), created_at: now(), updated_at: now(), ...(table === "shops" ? { slug: "demo", blocked: false, tone: "friendly", is_closed: false, basic_done: false, open_time: null, close_time: null, phone: null, delivery: null, payment: null, photo: null, hidden: false, lat: null, lng: null } : {}), ...(table === "products" ? { price: null, in_stock: true, aliases: [], size: "", category: "Other", offer: null, push: false } : {}), ...v }); rows.push(row); made.push(row); if (table === "chat_lines") { row.id = ++n; addLine(row); } }
  if (op === "update") hit.forEach((r) => Object.assign(r, values, table === "products" ? { updated_at: now() } : {}));
  if (op === "delete") db[table] = rows.filter((r) => !hit.includes(r));
  return op === "insert" ? made : hit;
}

const FAKE = `window.supabase={createClient(){const call=(u,b)=>fetch(u,{method:"POST",body:JSON.stringify(b)}).then(r=>r.json());
const from=(table)=>{const q={table,op:"select",filters:[]};let one=false;const a={select:()=>a,order:()=>a,limit:()=>a,maybeSingle:()=>(one=true,a),single:()=>(one=true,a),
insert:(v)=>(q.op="insert",q.values=v,a),update:(v)=>(q.op="update",q.values=v,a),delete:()=>(q.op="delete",a),eq:(k,v)=>(q.filters.push([k,v]),a),gte:()=>a,is:(k,v)=>(q.filters.push([k,v]),a),
then:(ok,no)=>call("/testdb",q).then(d=>({data:one?d[0]??null:d,error:null})).then(ok,no)};return a};
const storage={from:()=>({upload:async(path,blob)=>{await fetch("/upload/"+path,{method:"POST",body:blob});return{error:null}},remove:async()=>({error:null})})};
return{from,storage,rpc:async()=>({data:await call("/haskey",{}),error:null}),functions:{invoke:async(_,{body})=>(await call("/setkey",body),{error:null})},
auth:{getSession:async()=>({data:{session:localStorage.fakeOut?null:{access_token:"t",user:{user_metadata:JSON.parse(localStorage.fakeMeta||"{}")}}}}),updateUser:async({data})=>{localStorage.fakeMeta=JSON.stringify(data);return{error:null}},signOut:async()=>{},signInWithOAuth:async()=>({}),signInWithOtp:async()=>({})}}}};`;

// The same content policy as the live site, so a blocked script or style shows up in tests.
const csp = fs.readFileSync(root + "_headers", "utf8").match(/Content-Security-Policy: (.*)/)[1];
const send = (res, type, body) => { res.writeHead(200, { "content-type": type, ...(type.startsWith("text/html") && { "content-security-policy": csp }) }); res.end(body); };
export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let raw = ""; for await (const c of req) raw += c;
  if (url.pathname === "/config.js") return send(res, "text/javascript", `window.CONFIG={SUPABASE_URL:location.origin,SUPABASE_KEY:"demo"};window.POLL_MS=500;`);
  if (url.pathname === "/fake-supabase.js") return send(res, "text/javascript", FAKE);
  if (url.pathname.startsWith("/upload/")) { photos.set(url.pathname.slice(8), raw.length); return send(res, "application/json", "{}"); }
  if (url.pathname.startsWith("/storage/v1/object/public/item-photos/")) return send(res, "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  if (url.pathname === "/testdb") return send(res, "application/json", JSON.stringify(query(JSON.parse(raw))));
  if (url.pathname === "/haskey") return send(res, "application/json", JSON.stringify(hasKey));
  if (url.pathname === "/setkey") { hasKey = !JSON.parse(raw).remove; return send(res, "application/json", "{}"); }
  if (url.pathname === "/functions/v1/push") {
    const shopOf = (s) => s && { id: s.id, name: s.name, slug: s.slug };
    const pushStore = { publicKey: async () => "B".repeat(87), ownShop: async () => shopOf(db.shops[0]), shopsBySlug: async (x) => db.shops.filter((s) => x.includes(s.slug)).map(shopOf),
      question: async (i) => db.questions.find((q) => q.id === i), product: async (i) => db.products.find((p) => p.id === i), chatSubs: async () => [], followerSubs: async () => [], ownerSubs: async () => [],
      offersSince: async (ids, since) => db.offers.filter((o) => ids.includes(o.shop_id) && o.created_at >= since), addOffer: async (o) => { db.offers.unshift({ ...o, created_at: now() }); }, sub: async () => null };
    const out = await handlePush(JSON.parse(raw), { userId: req.headers.authorization ? "owner" : null, internal: false }, pushStore, async (s, m) => (sent.push(m), 201));
    res.writeHead(out.status, { "content-type": "application/json" }); return res.end(JSON.stringify(out.body));
  }
  if (url.pathname === "/functions/v1/chat") {
    const out = await handle(JSON.parse(raw), store, async () => null);
    res.writeHead(out.status, { "content-type": "application/json" }); return res.end(JSON.stringify(out.body));
  }
  const file = path.join(root, url.pathname === "/" ? "index.html" : path.normalize(url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(file);
  if (/(index|test|shops)\.html$/.test(file)) body = String(body).replace(/https:\/\/cdn\.jsdelivr\.net[^"]+/, "/fake-supabase.js");
  send(res, { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" }[path.extname(file)] + "; charset=utf-8", body);
}).listen(8787, "127.0.0.1", () => console.log("demo on http://127.0.0.1:8787"));
