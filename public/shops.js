// Customer home: a map and list of joined shops, and an assistant that compares their prices.
(async () => {
  const app = document.getElementById("app");
  const FRESH_DAYS = 7, DISTANCES = [1, 2, 5, 10, 25, 0]; // 0 = any distance
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const api = async (body) => {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY, ...(session && { authorization: "Bearer " + session.access_token }) }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };

  // ---------- the app needs a login: phone number and an email link ----------
  const wantsInstall = new URLSearchParams(location.search).has("install");
  const screen = (...kids) => app.replaceChildren(h("header", {}, h("b", {}, "NearShop", h("small", {}, "Shops near you"))), h("main", {}, h("section", { class: "card" }, ...kids),
    h("p", { class: "mute" }, h("a", { href: "privacy.html" }, "Privacy and terms"))));
  const phoneField = () => h("input", { type: "tel", placeholder: "Your phone number", "aria-label": "Your phone number", maxlength: 15, autocomplete: "tel" });
  const cleanPhone = (v) => { const n = v.replace(/[\s-]/g, ""); return /^\+?\d{10,13}$/.test(n) ? n : null; };
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const phone = phoneField(), email = h("input", { type: "email", placeholder: "Your email", "aria-label": "Your email", autocomplete: "email" }), note = h("p", { class: "mute" });
    return screen(h("h2", {}, "Log in to use the app"), h("p", {}, "See all shops, compare prices and chat with our assistant."), phone, email,
      h("form", { onsubmit: async (e) => {
        e.preventDefault();
        const number = cleanPhone(phone.value);
        if (!number || !/^\S+@\S+\.\S+$/.test(email.value.trim())) return alert("Enter your phone number and email.");
        remember("phone", number);
        remember("returnTo", JSON.stringify({ to: "shops.html" + location.search, at: Date.now() }));
        const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: location.origin + "/shops.html" + location.search, data: { phone: number } } });
        note.textContent = error ? "Could not send the email. Please try again later." : "Check your email and tap the link. Look in Spam too.";
      } }, h("button", { class: "wide" }, "Email me a login link")), note);
  }
  remember("returnTo", "");
  if (!session.user.user_metadata?.phone) {
    const saved = cleanPhone(remember("phone") || "");
    if (saved) await sb.auth.updateUser({ data: { phone: saved } });
    else {
      const phone = phoneField();
      return screen(h("h2", {}, "Your phone number"), phone, h("button", { type: "button", class: "wide", onclick: async () => {
        const number = cleanPhone(phone.value);
        if (!number) return alert("Enter your phone number.");
        const { error } = await sb.auth.updateUser({ data: { phone: number } });
        if (error) return alert("Could not save. Please try again.");
        location.reload();
      } }, "Continue"));
    }
  }

  // A moving shop drawing, for shops without a photo.
  const SCENE = `<svg class="scene" viewBox="0 0 320 140" role="img" aria-label="Grocery shop">
<circle class="sun" cx="280" cy="30" r="14" fill="#f6b93b"/><rect y="120" width="320" height="20" fill="#b9c4bc"/>
<rect x="80" y="40" width="160" height="80" fill="#fff4dc"/><rect x="140" y="72" width="40" height="48" fill="#7a5230"/>
<rect x="92" y="72" width="38" height="28" fill="#9fd0e8"/><rect x="190" y="72" width="38" height="28" fill="#9fd0e8"/>
<g class="flap"><path d="M70 45h180l-14-22H84z" fill="#146c43"/><path d="M70 45q15 18 30 0q15 18 30 0q15 18 30 0q15 18 30 0q15 18 30 0q15 18 30 0z" fill="#e8f3ec" stroke="#146c43"/></g>
<path d="M96 120q-4-18 8-20q12 2 8 20z" fill="#c9a36a"/><path d="M208 120q-4-18 8-20q12 2 8 20z" fill="#c9a36a"/>
<g class="walk"><circle cx="20" cy="104" r="6" fill="#47554c"/><path d="M14 112h12v12H14z" fill="#d9573b"/><path d="M27 116h8v8h-8z" fill="#146c43"/></g></svg>`;
  const picture = (shop) => {
    if (shop.photo) return h("img", { class: "cover", alt: shop.name, loading: "lazy", src: photoUrl(shop.photo) });
    const box = h("div"); box.innerHTML = SCENE; return box.firstChild;
  };

  let shops = [], here = null;
  const km = (s) => {
    if (!here || s.lat == null || s.lng == null) return null;
    const rad = Math.PI / 180, a = Math.sin((s.lat - here.latitude) * rad / 2) ** 2 + Math.cos(here.latitude * rad) * Math.cos(s.lat * rad) * Math.sin((s.lng - here.longitude) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(a));
  };
  const far = (d) => d == null ? "" : d < 1 ? `${Math.max(50, Math.round(d * 20) * 50)} m away` : `${d.toFixed(1)} km away`;
  const chat = (slug) => "shop.html?s=" + encodeURIComponent(slug);

  let radius = Number(remember("km") ?? 5);
  if (!DISTANCES.includes(radius)) radius = 5;
  let chat_log = [];
  try { chat_log = JSON.parse(sessionStorage.getItem("main")) || []; } catch { }
  const keep = () => { try { sessionStorage.setItem("main", JSON.stringify(chat_log.slice(-20))); } catch { } };

  const within = () => shops.filter((s) => { const d = km(s); return d != null && (!radius || d <= radius); }).sort((a, b) => km(a) - km(b));

  const list = h("div"), log = h("div", { id: "log" }), map = h("div", { class: "map" });
  const where = h("button", { type: "button", class: "alt" }, "📍 Show shops near me");
  const distance = h("select", { "aria-label": "Distance" }, DISTANCES.map((d) => h("option", { value: d, selected: d === radius }, d ? `Within ${d} km` : "Any distance")));
  distance.addEventListener("change", () => { radius = Number(distance.value); remember("km", String(radius)); drawMap(); if (!here) locate(false); });

  // A simple animated map: you are in the middle, shops are placed by direction and distance.
  function drawMap() {
    if (!here) return map.replaceChildren();
    const near = within(), reach = Math.max(0.2, ...near.map((s) => km(s) * 1.25));
    const NS = "http://www.w3.org/2000/svg";
    const el = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
    const svg = el("svg", { viewBox: "0 0 320 220", role: "img", "aria-label": "Map of shops near you" },
      ...[30, 60, 95].map((r) => el("circle", { cx: 160, cy: 110, r, fill: "none", stroke: "#9cc5ab" })),
      el("path", { class: "sweep", d: "M160 110L160 15A95 95 0 0 1 227 43Z", fill: "#146c43", opacity: ".15" }),
      el("circle", { class: "wave", cx: 160, cy: 110, r: 95, fill: "none", stroke: "#146c43", "stroke-width": 2 }),
      el("circle", { cx: 160, cy: 110, r: 7, fill: "#1a73e8", stroke: "#fff", "stroke-width": 2 }), el("text", { x: 160, y: 128, "text-anchor": "middle" }, "You"),
      el("text", { x: 8, y: 212 }, `Outer circle: ${reach < 1 ? Math.round(reach * 1000) + " m" : reach.toFixed(1) + " km"}`));
    const placed = [];
    for (const s of near) {
      const east = (s.lng - here.longitude) * Math.cos(here.latitude * Math.PI / 180) * 111, north = (s.lat - here.latitude) * 111;
      let x = 160 + east * 95 / reach, y = 110 - north * 95 / reach;
      while (placed.concat([[160, 110]]).some(([a, b]) => Math.abs(a - x) < 60 && Math.abs(b - y) < 24)) y -= 24;
      y = Math.max(20, y); placed.push([x, y]);
      const pin = el("g", { class: "pin", "data-pin": s.slug }, el("path", { d: `M${x} ${y}c-9-9-9-18 0-18s9 9 0 18z`, fill: s.closed ? "#a1251b" : "#146c43" }),
        el("circle", { cx: x, cy: y - 12, r: 3, fill: "#fff" }), el("text", { x, y: y + 10, "text-anchor": "middle" }, s.name.slice(0, 24)));
      pin.addEventListener("click", () => location.href = chat(s.slug));
      svg.append(pin);
    }
    const size = h("button", { type: "button", class: "alt small", onclick: () => { size.textContent = map.classList.toggle("big") ? "✕ Minimise" : "⤢ Maximise"; } }, map.classList.contains("big") ? "✕ Minimise" : "⤢ Maximise");
    map.replaceChildren(svg, size);
  }

  function drawShops() {
    const mine = favs();
    // Favourites first, then the nearest.
    const sorted = [...shops].sort((a, b) => mine.includes(b.slug) - mine.includes(a.slug) || (km(a) ?? 1e9) - (km(b) ?? 1e9) || a.name.localeCompare(b.name));
    list.replaceChildren(h("h2", {}, `All shops (${shops.length})`), ...sorted.map((s) => h("div", { class: "shopwrap" }, h("button", { type: "button", class: "star", "aria-label": "Favourite " + s.name, "aria-pressed": mine.includes(s.slug), onclick: () => { toggleFav(s.slug); drawShops(); drawNews(); } }, mine.includes(s.slug) ? "★" : "☆"), h("a", { class: "card shop", href: chat(s.slug) },
      picture(s), h("h2", {}, s.name),
      h("p", {}, h("span", { class: s.closed ? "shut" : "open" }, s.closed ? "Closed" : "Open"), km(s) == null ? "" : " · " + far(km(s))),
      h("p", { class: "mute" }, "Tap to chat")))));
    if (!shops.length) list.append(h("p", { class: "mute" }, "No shops have joined yet."));
  }

  // Owner replies to my questions, and offers from my favourite shops.
  const news = h("div");
  async function drawNews() {
    const asked = myQuestions();
    await Promise.all(asked.filter((q) => !q.answer).map(async (q) => {
      try {
        const got = (await api({ action: "poll", slug: q.slug, token: q.token })).replies.find((r) => r.id === q.id);
        if (got?.answer) saveQuestion({ ...q, answer: got.answer });
      } catch { }
    }));
    let offers = [];
    if (favs().length) try { offers = (await pushCall({ action: "inbox", slugs: favs() })).offers; } catch { }
    const mine = myQuestions();
    news.replaceChildren(...[
      mine.length && h("section", { class: "card" }, h("h2", {}, "My questions"), mine.slice(0, 5).map((q) => h("a", { class: "offer", href: chat(q.slug) },
        h("span", {}, q.q, h("small", { class: "mute" }, q.shop), h("small", {}, q.answer ? "Owner: " + q.answer : "Waiting for the owner…"))))),
      offers.length && h("section", { class: "card" }, h("h2", {}, "Offers from your shops"), offers.slice(0, 8).map((o) => h("a", { class: "offer", href: chat(o.slug) },
        h("span", {}, o.text, h("small", { class: "mute" }, `${o.shop} · ${new Date(o.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`)))))
    ].filter(Boolean));
  }
  const alerts = h("button", { type: "button", class: "alt", onclick: async () => { if (await pushOn()) alerts.textContent = "🔔 Notifications on"; } }, "🔔 Turn on notifications");
  pushSubscription().then((s) => { if (s && Notification.permission === "granted") { alerts.textContent = "🔔 Notifications on"; pushSync({ follows: favs() }); } }).catch(() => { });

  const bubble = (m) => h("div", { class: "msg " + (m.me ? "me" : "") }, m.text, (m.offers || []).map((o) => {
    const shop = shops.find((s) => s.slug === o.slug);
    if (!shop) return null;
    const days = Math.floor((Date.now() - Date.parse(o.updated_at)) / 86400000);
    return h("a", { class: "offer", href: chat(o.slug) },
      h("span", {}, o.item, h("small", { class: "mute" }, [shop.name, far(km(shop)), days > FRESH_DAYS ? "Old price, please confirm" : days < 1 ? "Updated today" : `Updated ${days} day${days > 1 ? "s" : ""} ago`].filter(Boolean).join(" · "))),
      h("b", {}, "₹" + o.price));
  }));
  const add = (m) => { chat_log.push(m); keep(); const b = bubble(m); log.append(b); b.scrollIntoView?.({ block: "nearest" }); };

  let busy = false;
  async function send(message) {
    if (busy) return;
    busy = true;
    const history = chat_log.slice(-6).map((m) => ({ me: !!m.me, text: m.text }));
    add({ me: true, text: message });
    const typing = h("div", { class: "msg typing" }, "Typing…");
    log.append(typing); typing.scrollIntoView?.({ block: "nearest" });
    try {
      const r = await api({ action: "main", message, lang: window.LANG, history, near: here ? within().map((s) => s.slug) : null, km: radius });
      typing.remove(); add({ text: r.text, offers: r.offers });
    } catch { typing.remove(); add({ text: "Could not send. Please try again." }); }
    busy = false;
  }

  function locate(quiet) {
    navigator.geolocation?.getCurrentPosition((p) => { here = p.coords; where.remove(); drawShops(); drawMap(); },
      () => { if (!quiet) alert("Could not get your location. Allow location and try again."); }, { timeout: 15000, maximumAge: 300000 });
  }
  where.addEventListener("click", () => locate(false));

  const input = h("input", { placeholder: "Ask anything, e.g. low price sugar", maxlength: 500, "aria-label": "Message" });
  const installCard = wantsInstall && !matchMedia("(display-mode: standalone)").matches && h("section", { class: "card" }, h("h2", {}, "Install the NearShop app"),
    h("p", {}, "All shops, lowest prices and chat, from your home screen."), h("button", { type: "button", class: "wide", onclick: () => installApp() }, "Install now"));
  const signOut = h("button", { type: "button", class: "alt", onclick: async () => { await sb.auth.signOut(); sessionStorage.removeItem("main"); location.assign("shops.html"); } }, "Log out");
  app.replaceChildren(...[h("header", {}, h("b", {}, "NearShop", h("small", {}, "AI assistant for shops near you")), signOut),
    h("main", {}, installCard, h("div", { class: "filters" }, distance, where, alerts), news, map, h("div", { class: "msg" }, "Hi! Ask me for any item and I will find the best price for you."), log, list),
    h("div", { class: "bar" }, h("form", { onsubmit: (e) => { e.preventDefault(); const m = input.value.trim(); if (m) { input.value = ""; send(m); } } }, input, micButton(send), h("button", {}, "Send")))].filter(Boolean));
  list.append(h("p", { class: "mute" }, "Loading shops…"));
  try { shops = (await api({ action: "shops" })).shops; } catch { list.replaceChildren(h("p", { class: "err" }, "Could not load the shops. Please try again.")); return; }
  drawShops(); drawNews(); setInterval(drawNews, 60000);
  log.replaceChildren(...chat_log.map(bubble));
  // Ask for location by itself only when it was already allowed.
  navigator.permissions?.query({ name: "geolocation" }).then((s) => s.state === "granted" && locate(true)).catch(() => { });
})();
