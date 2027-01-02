(async () => {
  const slug = new URLSearchParams(location.search).get("s") || "";
  const app = document.getElementById("app");
  const uuid = () => crypto.randomUUID();
  let state;
  // Kept on the phone, so an owner's reply is not lost when the page is closed.
  try { state = JSON.parse(remember("chat:" + slug)); } catch { }
  state ||= { token: uuid(), log: [], waiting: [] };
  const save = () => remember("chat:" + slug, JSON.stringify({ ...state, log: state.log.slice(-40) }));
  const api = async (body) => {
    const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug, token: state.token, lang: window.LANG, ...body }) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  let info;
  try { info = await api({ action: "info" }); } catch { app.replaceChildren(h("main", {}, h("div", { class: "card" }, "Shop not found."))); return; }

  let busy = false, log, call;
  const OWNER_NOTES = ["The shop owner has joined the chat.", "The shop owner has left. The AI assistant will help you now."];
  const bubble = (m) => h("div", { class: "msg " + (m.me ? "me" : "") }, m.text,
    (m.photos || []).map((path) => h("img", { class: "photo", alt: "Item photo", src: photoUrl(path) })),
    (m.confirm?.length || m.updated) && h("div", { class: "foot" },
      m.confirm?.length > 0 && h("button", { type: "button", onclick: () => send({ confirm: m.confirm }, "Confirm with owner") }, "Confirm with owner"),
      m.updated && h("small", {}, when(m.updated))));
  // Only the newest answer keeps its "Confirm with owner".
  const oneConfirm = () => [...log.querySelectorAll(".foot button")].slice(0, -1).forEach((b) => b.remove());
  const add = (m) => { state.log.push(m); save(); log.append(bubble(m)); oneConfirm(); scrollTo(0, document.body.scrollHeight); };
  async function send(body, shown) {
    if (busy) return;
    busy = true;
    const history = state.log.slice(-6).map((m) => ({ me: !!m.me, text: m.text }));
    add({ me: true, text: shown });
    const typing = h("div", { class: "msg typing" }, "Typing…");
    log.append(typing); scrollTo(0, document.body.scrollHeight);
    try {
      const r = await api({ action: "ask", history, ...body });
      typing.remove();
      state.lastAt = Date.now();
      // The owner is in the chat: their answer comes by itself.
      if (r.type === "live") { state.live = true; save(); busy = false; return "I have sent that to the shop owner."; }
      if (r.type === "waiting") {
        state.waiting.push(r.question_id);
        saveQuestion({ id: r.question_id, slug, shop: info.name, token: state.token, q: shown === "Confirm with owner" || shown === "Wrong price?" ? `${shown} (${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })})` : shown, answer: null });
        pushSync();
      }
      add({ text: r.text, confirm: r.product_ids, photos: r.photos, updated: r.updated });
      if (r.type === "waiting") offerAlerts();
      busy = false;
      return r.text;
    } catch { typing.remove(); add({ text: "Could not send. Please try again." }); }
    busy = false;
  }
  // A voice call stays out of the chat. Only a question passed to the owner is kept, for the reply.
  function startCall() {
    const talk = [];
    call?.end();
    call = voiceCall(info.name, {
      hear: async (audio, lang) => (await api({ action: "hear", audio, lang })).text,
      ask: async (message, lang) => {
        const r = await api({ action: "ask", call: true, lang, message, history: talk.slice(-6) });
        state.lastAt = Date.now();
        if (r.type === "waiting") {
          state.waiting.push(r.question_id);
          saveQuestion({ id: r.question_id, slug, shop: info.name, token: state.token, q: message, answer: null });
          pushSync();
        }
        save();
        talk.push({ me: true, text: message }, { me: false, text: r.text });
        return r.text;
      },
    });
  }
  let tick = 0, polling = false;
  async function poll() {
    // Quick while the owner is in, slower for ten minutes after a message, otherwise not at all.
    const recent = Date.now() - (state.lastAt || 0) < 10 * 60000;
    if (polling || document.hidden || !(state.waiting.length || state.live || recent)) return;
    if (!state.live && !state.waiting.length && tick++ % 3) return;
    polling = true;
    const chat = state.token;
    try {
      const { replies, lines = [], live } = await api({ action: "poll", after: state.after || 0 });
      // "End chat" may have been pressed while this was on the way.
      if (chat !== state.token) throw new Error("old chat");
      state.live = live;
      for (const line of lines) {
        if (line.id <= (state.after || 0)) continue;
        state.after = line.id; state.lastAt = Date.now();
        const text = OWNER_NOTES.includes(line.text) ? line.text : "Shop owner: " + line.text;
        add({ text }); call?.say(text);
      }
      save();
      for (const q of replies) {
        if (!state.waiting.includes(q.id)) continue;
        if (q.answer) { state.waiting = state.waiting.filter((i) => i !== q.id); const kept = myQuestions().find((x) => x.id === q.id); if (kept) saveQuestion({ ...kept, answer: q.answer }); add({ text: "Shop owner: " + q.answer }); call?.say("The shop owner says: " + q.answer); }
        else if (q.expired && !(state.told ||= []).includes(q.id)) { state.told.push(q.id); add({ text: "Not confirmed yet. Please call or visit the shop." }); }
      }
    } catch { }
    polling = false;
  }
  // Offer a notification for the owner's reply, right when the customer is waiting for one.
  function offerAlerts() {
    if (!("Notification" in window) || Notification.permission === "granted") return;
    log.querySelector(".notify")?.remove();
    const b = h("button", { type: "button", class: "alt notify", onclick: async () => { if (await pushOn()) b.replaceWith(h("p", { class: "mute" }, "You will get a notification.")); } }, "🔔 Notify me when the owner replies");
    log.append(b); scrollTo(0, document.body.scrollHeight);
  }
  async function priceList() {
    const search = h("input", { placeholder: "Search items", "aria-label": "Search items" }), list = h("div", {}, h("p", { class: "mute" }, "Loading…"));
    const panel = h("div", { class: "sheet", role: "dialog", "aria-label": "Price list" },
      h("div", { class: "sheethead" }, h("b", {}, "Price list"), h("button", { type: "button", class: "alt small", onclick: () => panel.remove() }, "✕ Close")), search, list);
    document.body.append(panel);
    let items;
    try { items = (await api({ action: "prices" })).items; } catch { return list.replaceChildren(h("p", { class: "err" }, "Could not load. Please try again.")); }
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const hit = items.filter((p) => `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(q));
      const groups = [...new Set(hit.map((p) => p.category))].sort();
      list.replaceChildren(...groups.map((c) => h("section", {}, h("h2", {}, c), hit.filter((p) => p.category === c).sort((a, b) => a.price - b.price).map((p) =>
        h("div", { class: "entry" }, h("span", {}, `${p.name} ${p.size}`.trim(), h("small", { class: "mute" }, [p.brand, when(p.updated_at)].filter(Boolean).join(" · "))),
          h("b", { class: p.in_stock ? "" : "shut" }, p.in_stock ? "₹" + p.price : "Out of stock", p.mrp && p.in_stock ? h("small", { class: "mute" }, "MRP ₹" + p.mrp) : null),
          h("button", { type: "button", class: "alt small", onclick: () => { panel.remove(); send({ report: p.id }, "Wrong price?"); } }, "Wrong price?"))))));
      if (!hit.length) list.append(h("p", { class: "mute" }, "Nothing found."));
    };
    search.addEventListener("input", draw); draw();
  }
  function endChat() {
    state = { token: uuid(), log: [], waiting: [] }; save(); render();
  }
  function render() {
    const input = h("input", { placeholder: "Ask price…", maxlength: 500, "aria-label": "Message" });
    const star = h("button", { type: "button", class: "alt", "aria-label": "Favourite shop", "aria-pressed": favs().includes(slug), onclick: () => { const on = toggleFav(slug); star.textContent = on ? "★" : "☆"; star.setAttribute("aria-pressed", on); } }, favs().includes(slug) ? "★" : "☆");
    const route = info.lat != null && info.lng != null && `https://www.google.com/maps/dir/?api=1&destination=${info.lat},${info.lng}`;
    log = h("div", { id: "log" }, state.log.map(bubble));
    app.replaceChildren(
      installBanner(),
      h("header", { class: "shophead" }, h("a", { class: "back", href: "shops.html", "aria-label": "All shops" }, "‹"), h("b", {}, info.name, h("small", {}, info.hours ? "Open " + info.hours : "AI assistant")),
        h("button", { type: "button", class: "alt icon", "aria-label": "Voice call with the assistant", onclick: startCall }, "📞"),
        h("button", { type: "button", class: "alt icon", "aria-label": "Price list", onclick: priceList }, "📋"),
        h("i", { class: "break" }), star,
        route && h("a", { class: "chip", href: route, target: "_blank", rel: "noopener", "aria-label": "Directions" }, "📍 Directions"),
        h("button", { class: "alt", id: "end", onclick: endChat }, "End chat")),
      h("main", {}, info.closed && h("div", { class: "card warn" }, info.closed),
        h("p", {}, info.items.map((n) => h("button", { class: "alt small", onclick: () => send({ message: n + " price?" }, n + " price?") }, n))),
        log, h("p", { class: "mute" }, "The shop owner can see this chat and may join. ", h("a", { href: "privacy.html" }, "Privacy"))),
      h("div", { class: "bar" }, h("form", { onsubmit: (e) => { e.preventDefault(); const m = input.value.trim(); if (m) { input.value = ""; send({ message: m }, m); } } },
        input, h("button", { "aria-label": "Send" }, "➤"), micButton((t) => send({ message: t }, t)))));
  }
  render(); oneConfirm(); backPopup(); pushSync(); poll(); setInterval(poll, window.POLL_MS || 4000);
})();
