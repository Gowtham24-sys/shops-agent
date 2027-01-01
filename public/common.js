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

// "Install the app" strip on customer pages.
let offer;
window.addEventListener?.("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; });
window.installApp = async () => {
  if (!offer) return alert("Open your browser menu and choose “Add to Home screen”.");
  offer.prompt(); offer = null;
};
window.installBanner = () => {
  const today = new Date().toDateString();
  if (matchMedia("(display-mode: standalone)").matches || remember("noBanner") === today) return null;
  const strip = h("div", { class: "banner" }, h("span", {}, "Chat with all shops. Get our app."),
    h("button", { type: "button", onclick: () => installApp() }, "Install"),
    h("button", { type: "button", class: "alt", "aria-label": "Close", onclick: () => { remember("noBanner", today); strip.remove(); } }, "✕"));
  return strip;
};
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
  r.lang = "en-IN";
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
