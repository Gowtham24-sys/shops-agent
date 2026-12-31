(async () => {
  const slug = new URLSearchParams(location.search).get("s") || "";
  const app = document.getElementById("app");
  const uuid = () => crypto.randomUUID();
  let state;
  try { state = JSON.parse(sessionStorage.getItem("chat:" + slug)); } catch { }
  state ||= { token: uuid(), log: [], waiting: [] };
  const save = () => { try { sessionStorage.setItem("chat:" + slug, JSON.stringify(state)); } catch { } };
  const api = async (body) => {
    const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug, token: state.token, ...body }) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  let info;
  try { info = await api({ action: "info" }); } catch { app.replaceChildren(h("main", {}, h("div", { class: "card" }, "Shop not found."))); return; }

  let busy = false, log;
  const bubble = (m) => h("div", { class: "msg " + (m.me ? "me" : "") }, m.text,
    (m.photos || []).map((path) => h("img", { class: "photo", alt: "Item photo", src: `${CONFIG.SUPABASE_URL}/storage/v1/object/public/item-photos/${path}` })),
    (m.confirm || []).map((id) => h("button", { class: "alt small", onclick: () => send({ confirm: id }, "Confirm with owner") }, "Confirm with owner")));
  const add = (m) => { state.log.push(m); save(); log.append(bubble(m)); scrollTo(0, document.body.scrollHeight); };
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
      if (r.type === "waiting") state.waiting.push(r.question_id);
      add({ text: r.text, confirm: r.product_ids, photos: r.photos });
    } catch { typing.remove(); add({ text: "Could not send. Please try again." }); }
    busy = false;
  }
  async function poll() {
    if (!state.waiting.length) return;
    try {
      const { replies } = await api({ action: "poll" });
      for (const q of replies) {
        if (!state.waiting.includes(q.id)) continue;
        if (q.answer) { state.waiting = state.waiting.filter((i) => i !== q.id); add({ text: "Shop owner: " + q.answer }); }
        else if (q.expired && !(state.told ||= []).includes(q.id)) { state.told.push(q.id); add({ text: "Not confirmed yet. Please call or visit the shop." }); }
      }
    } catch { }
  }
  function endChat() {
    const today = new Date().toDateString();
    state = { token: uuid(), log: [], waiting: [] }; save(); render();
    if (remember("appAd") === today) return;
    remember("appAd", today);
    const full = h("div", { class: "full" }, h("h1", {}, "Get our app"), h("p", {}, "Open your browser menu and choose “Add to Home screen”."), h("button", { class: "alt", onclick: () => full.remove() }, "Close"));
    app.append(full);
  }
  function render() {
    const input = h("input", { placeholder: "Ask about price or stock…", maxlength: 500, "aria-label": "Message" });
    log = h("div", { id: "log" }, state.log.map(bubble));
    app.replaceChildren(
      h("header", {}, h("b", {}, info.name, h("small", {}, "AI assistant")), h("button", { class: "alt", id: "end", onclick: endChat }, "End chat")),
      h("main", {}, info.closed && h("div", { class: "card warn" }, info.closed),
        h("p", {}, info.items.map((n) => h("button", { class: "alt small", onclick: () => send({ message: n + " price?" }, n + " price?") }, n))),
        log, h("p", { class: "mute" }, h("a", { href: "privacy.html" }, "Privacy"))),
      h("div", { class: "bar" }, h("form", { onsubmit: (e) => { e.preventDefault(); const m = input.value.trim(); if (m) { input.value = ""; send({ message: m }, m); } } }, input, h("button", {}, "Send"))));
  }
  render(); setInterval(poll, window.POLL_MS || 4000);
})();
