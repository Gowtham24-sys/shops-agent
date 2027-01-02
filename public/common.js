window.h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false && x !== ""));
  return el;
};
window.photoUrl = (path) => `${CONFIG.SUPABASE_URL}/storage/v1/object/public/item-photos/${path}`;

// Installing a shop's app.
let offer;
window.addEventListener?.("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; });
window.installApp = async () => {
  if (!offer) return alert("Open your browser menu and choose “Add to Home screen”.");
  offer.prompt(); offer = null;
};
window.standalone = () => matchMedia("(display-mode: standalone)").matches;
window.installBanner = (shop, install) => {
  const today = new Date().toDateString();
  if (standalone() || remember("noBanner") === today) return null;
  const strip = h("div", { class: "banner" }, h("span", {}, `Get the ${shop} app.`),
    h("button", { type: "button", onclick: install }, "Install"),
    h("button", { type: "button", class: "alt", "aria-label": "Close", onclick: () => { remember("noBanner", today); strip.remove(); } }, "✕"));
  return strip;
};

// A big "get the app" popup when the customer presses back from a shop's chat. Once per visit.
window.backPopup = (shop, install) => {
  if (standalone()) return;
  let armed = false;
  // Browsers only allow catching "back" after the visitor has tapped or typed on the page.
  const arm = () => { if (armed) return; armed = true; history.pushState({ stay: 1 }, ""); addEventListener("popstate", show, { once: true }); };
  const show = () => {
    const box = h("div", { class: "full", role: "dialog", "aria-label": "Get the app" },
      h("h1", {}, `Get the ${shop} app`),
      h("p", {}, "Ask prices, get offers and talk to the shop from your home screen."),
      h("button", { type: "button", class: "alt", onclick: () => { box.remove(); install(); } }, "Install the app"),
      h("button", { type: "button", class: "plain", onclick: () => { box.remove(); history.back(); } }, "No thanks, go back"));
    document.body.append(box);
  };
  addEventListener("click", arm); addEventListener("keydown", arm);
};

// A call to a database function. Without a token it is an anonymous visitor.
window.rpc = async (name, args = {}, token) => {
  const r = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY, ...(token && { authorization: "Bearer " + token }) }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error("Error " + r.status);
  return r.json();
};

// A problem or idea, sent to the people who run the app.
window.feedbackSheet = (slug, token) => {
  const kind = h("select", { "aria-label": "Type" }, h("option", { value: "problem" }, "Something is not working"), h("option", { value: "idea" }, "An idea"), h("option", { value: "other" }, "Other"));
  const text = h("textarea", { rows: 5, maxlength: 1000, "aria-label": "Your message" });
  const note = h("p", { class: "mute", role: "status" });
  const send = h("button", { type: "button", class: "wide", onclick: async () => {
    if (text.value.trim().length < 3) { note.textContent = "Write a few words first."; return; }
    send.disabled = true;
    const sent = await rpc("send_feedback", { p_kind: kind.value, p_text: text.value.trim(), p_slug: slug || null }, token).catch(() => false);
    note.textContent = sent === true ? "Thank you. We have received it." : "Could not send. Please try again later.";
    if (sent === true) text.value = "";
    send.disabled = false;
  } }, "Send feedback");
  const panel = h("div", { class: "sheet", role: "dialog", "aria-label": "Feedback" },
    h("div", { class: "sheethead" }, h("b", {}, "Feedback"), h("button", { type: "button", class: "alt small", onclick: () => panel.remove() }, "✕ Close")),
    h("section", { class: "card" }, h("p", {}, "Tell us what is not working or what you want."), kind, text, send, note));
  document.body.append(panel);
};

// A ring that fills up to show a percentage.
window.gauge = (used, limit, label) => {
  const percent = limit > 0 ? Math.min(100, Math.round(used * 100 / limit)) : 100;
  const box = h("div", { class: "gauge" + (percent >= 90 ? " full-up" : percent >= 70 ? " high" : ""), role: "img", "aria-label": `${percent}% ${label}` });
  box.innerHTML = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" class="track"/><circle cx="50" cy="50" r="42" class="fill" stroke-dasharray="264" style="--off:${264 - 2.64 * percent}"/></svg>`;
  box.append(h("b", {}, percent + "%"), h("small", {}, label));
  return box;
};
// A spoken turn uses 2 AI requests and a call is about 5 turns.
window.callsLeft = (used, limit) => Math.max(0, Math.floor((limit - used) / 10));

window.when = (iso) => {
  const d = new Date(iso), time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return "Updated " + (d.toDateString() === new Date().toDateString() ? "today" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })) + ", " + time;
};
window.remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

// Voice to text (Chrome). Returns false when the phone's browser cannot do it.
window.listen = (onText, onState) => {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return false;
  const r = new R();
  r.lang = window.SPEECH || "en-IN";
  r.onresult = (e) => onText(e.results[0][0].transcript);
  r.onend = () => onState?.(false);
  r.onerror = () => onState?.(false);
  r.start(); onState?.(true);
  return true;
};

const words = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 };
const unit = { kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", g: "g", gram: "g", grams: "g", l: "L", litre: "L", litres: "L", liter: "L", liters: "L", ml: "ml", piece: "pc", pieces: "pc", pc: "pc", pcs: "pcs", packet: "Pack", pack: "Pack" };

/** "sugar 65, rice finished" -> [{op, query, size, price}] */
window.parseOwner = (text) => text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").split(/,|\n|;|\.(?!\d)|\band\b(?! salt| coffee)/).map((s) => s.trim()).filter(Boolean).map((raw) => {
  let s = raw.replace(/\b(one|two|three|four|five|ten)\b/g, (w) => words[w]).replace(/\bhalf (a )?(kilo|kg)\b/, "500 g").replace(/₹|\brs\.?(?=\s|\d)|\brupees\b/g, " ").replace(/([a-z]{2,})(\d)/g, "$1 $2");
  let size = "";
  s = s.replace(/(\d+(?:\.\d+)?)\s*(kgs?|kilos?|grams?|g|litres?|liters?|l|ml|pieces?|pcs?|packe?t?)\b/, (_, n, u) => { size = `${Number(n)} ${unit[u]}`; return " "; }).replace(/\s+/g, " ").trim();
  let m;
  const done = (op, query, price = null) => ({ op, query: query.replace(/\b(price|rate|is|to|at|the|of|set|change|make)\b/g, " ").replace(/\s+/g, " ").trim(), size, price, raw });
  if ((m = s.match(/^(?:remove|stop) (?:the )?offer (?:on |for )?(.+)$/))) return done("nooffer", m[1]);
  if ((m = s.match(/^(?:put |add )?offer (?:on |for )(.+)$/))) return done("offer", m[1]);
  if ((m = s.match(/^(.+?) (?:is )?(?:finished|over|out of stock|out|no stock|not available)$/))) return done("out", m[1]);
  if ((m = s.match(/^(.+?) (?:is )?(?:available|in stock|back)$/))) return done("in", m[1]);
  if ((m = s.match(/^add (?:a )?(?:new )?(.+?) (\d+(?:\.\d+)?)$/))) return done("add", m[1], Number(m[2]));
  if ((m = s.match(/^(.+?)[\s:=]+(\d+(?:\.\d{1,2})?)$/))) return done("price", m[1], Number(m[2]));
  return { op: "unknown", query: s, size, price: null, raw };
});

/** Which items could the owner mean? Works on saved items and on the ready list. */
window.findItems = (query, size, products) => {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").map((w) => w.length > 3 ? w.replace(/s$/, "") : w);
  const q = norm(query).join(" ");
  if (!q) return [];
  const all = (text) => { const have = new Set(norm(text)); return q.split(" ").every((w) => have.has(w)); };
  let hit = products.filter((p) => [p.name, ...(p.aliases || [])].some((a) => norm(a).join(" ") === q));
  if (!hit.length) {
    hit = products.filter((p) => all(`${p.name} ${p.brand || ""} ${(p.aliases || []).join(" ")}`));
    const sameCategory = hit.filter((p) => all(p.category));
    if (sameCategory.length) hit = sameCategory;
  }
  if (!hit.length) hit = products.filter((p) => all(p.category));
  const sized = size ? hit.filter((p) => p.size.toLowerCase() === size.toLowerCase()) : hit;
  return sized.length ? sized : hit;
};
window.strangePrice = (before, after) => before > 0 && (after > before * 1.8 || after < before / 1.8);

/** "sales 5000, rent 3000" -> [{kind, amount, note}]. kind is null when the words do not say. */
window.parseMoney = (text) => text.toLowerCase().replace(/(\d),(?=\d{2,3}\b)/g, "$1").split(/,|;|\n|\band\b|\.(?!\d)/).flatMap((raw) => {
  const found = raw.match(/\d+(\.\d{1,2})?/);
  if (!found) return [];
  const out = /\b(expense|expenses|spent|spend|paid|pay|rent|salary|wages|bought|purchase[ds]?|electricity|current|bill|transport|auto|supplier|stock|tea|repair|emi|loan|tax)\b/.test(raw);
  const income = /\b(sale|sales|sold|income|received|got|earned|collection|collected)\b/.test(raw);
  const note = raw.replace(found[0], " ").replace(/₹|\b(rs|rupees|today|yesterday|for|of|is|was)\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return [{ kind: out === income ? null : out ? "expense" : "income", amount: Number(found[0]), note }];
}).filter((e) => e.amount > 0 && e.amount <= 10000000);

// A mic button that puts what was said into a chat box and sends it.
window.micButton = (onText) => h("button", { type: "button", class: "mic", "aria-label": "Speak", onclick: (e) => {
  const b = e.currentTarget;
  if (!listen(onText, (on) => b.classList.toggle("on", on))) alert("Voice is not supported in this browser. Use Chrome.");
} }, "🎤");

// Kept on this phone: favourite shops, and questions waiting for an owner's answer.
const stored = (key) => { try { return JSON.parse(remember(key)) || []; } catch { return []; } };
window.favs = () => stored("favs");
window.toggleFav = (slug) => {
  const now = favs().includes(slug) ? favs().filter((s) => s !== slug) : [...favs(), slug];
  remember("favs", JSON.stringify(now));
  pushSync({ follows: now });
  return now.includes(slug);
};
window.myQuestions = () => stored("myq");
window.saveQuestion = (q) => remember("myq", JSON.stringify([q, ...myQuestions().filter((x) => x.id !== q.id)].slice(0, 20)));

// ---------- notifications ----------
window.pushCall = async (body, token) => {
  const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/push", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY, ...(token && { authorization: "Bearer " + token }) }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Error " + r.status);
  return data;
};
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const chatsToWatch = () => myQuestions().filter((q) => !q.answer).map((q) => ({ slug: q.slug, token: q.token }));
window.pushSubscription = async () => canPush() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null : null;
/** Asks permission and registers this phone. extra: { owner, token } for a shop owner. Returns true when on. */
window.pushOn = async ({ token, ...extra } = {}) => {
  if (!canPush()) { alert("This browser cannot show notifications. On iPhone, first add the app to your home screen, then open it there."); return false; }
  if (await Notification.requestPermission() !== "granted") { alert("Notifications are blocked. Allow them for this site in your browser settings."); return false; }
  try {
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { key } = await pushCall({ action: "key" });
      const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    }
    await pushCall({ action: "subscribe", sub: sub.toJSON(), follows: favs(), chats: chatsToWatch(), ...extra }, token);
    return true;
  } catch (e) { alert("Could not turn on notifications. " + e.message); return false; }
};
/** Quietly tells the server about new favourites or questions, if this phone already has notifications on. */
window.pushSync = async (extra = {}) => {
  try {
    const sub = await pushSubscription();
    if (sub && Notification.permission === "granted") await pushCall({ action: "subscribe", sub: sub.toJSON(), chats: chatsToWatch(), ...extra });
  } catch { }
};
