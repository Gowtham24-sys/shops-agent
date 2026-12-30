(async () => {
  const L = {
    en: { ai: "AI assistant", ask: "Ask price or stock…", send: "Send", end: "End chat", confirm: "Confirm with owner", explore: "Explore nearby shops and low prices (coming soon)", owner: "Shop owner: ", none: "Not confirmed yet. Please call or visit the shop.", nf: "Shop not found.", err: "Could not send. Please try again.", app: "Get our app", how: "Open your browser menu and choose “Add to Home screen”.", close: "Close", privacy: "Privacy" },
    ta: { ai: "AI உதவியாளர்", ask: "விலை அல்லது இருப்பு கேளுங்கள்…", send: "அனுப்பு", end: "முடி", confirm: "உரிமையாளரிடம் உறுதி செய்", explore: "அருகிலுள்ள கடைகள், குறைந்த விலை (விரைவில்)", owner: "கடை உரிமையாளர்: ", none: "இன்னும் உறுதி செய்யப்படவில்லை. கடையை அழைக்கவும் அல்லது நேரில் வரவும்.", nf: "கடை கிடைக்கவில்லை.", err: "அனுப்ப முடியவில்லை. மீண்டும் முயலுங்கள்.", app: "எங்கள் செயலியைப் பெறுங்கள்", how: "உலாவி மெனுவில் “Add to Home screen” என்பதைத் தேர்வு செய்யவும்.", close: "மூடு", privacy: "தனியுரிமை" },
  };
  let lang = getLang();
  const slug = new URLSearchParams(location.search).get("s") || "";
  const app = document.getElementById("app");
  const uuid = () => crypto.randomUUID();
  let state;
  try { state = JSON.parse(sessionStorage.getItem("chat:" + slug)); } catch { }
  state ||= { token: uuid(), log: [], waiting: [] };
  const save = () => { try { sessionStorage.setItem("chat:" + slug, JSON.stringify(state)); } catch { } };
  const api = async (body) => {
    const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug, lang, token: state.token, ...body }) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  let info;
  try { info = await api({ action: "info" }); } catch { app.replaceChildren(h("main", {}, h("div", { class: "card" }, L[lang].nf))); return; }

  let hideExplore = false, busy = false, log;
  const bubble = (m) => h("div", { class: "msg " + (m.me ? "me" : "") }, m.text,
    (m.confirm || []).map((id) => h("button", { class: "alt", onclick: () => send({ confirm: id }, L[lang].confirm) }, L[lang].confirm)));
  const add = (m) => { state.log.push(m); save(); log.append(bubble(m)); scrollTo(0, document.body.scrollHeight); };
  async function send(body, shown) {
    if (busy) return;
    busy = true; add({ me: true, text: shown });
    try {
      const r = await api({ action: "ask", ...body });
      if (r.type === "waiting") state.waiting.push(r.question_id);
      add({ text: r.text, confirm: r.product_ids });
    } catch { add({ text: L[lang].err }); }
    busy = false;
  }
  async function poll() {
    if (!state.waiting.length) return;
    try {
      const { replies } = await api({ action: "poll" });
      for (const q of replies) {
        if (!state.waiting.includes(q.id)) continue;
        if (q.answer) { state.waiting = state.waiting.filter((i) => i !== q.id); add({ text: L[lang].owner + q.answer }); }
        else if (q.expired && !(state.told ||= []).includes(q.id)) { state.told.push(q.id); add({ text: L[lang].none }); }
      }
    } catch { }
  }
  function endChat() {
    const today = new Date().toDateString();
    state = { token: uuid(), log: [], waiting: [] }; save(); render();
    if (remember("appAd") === today) return;
    remember("appAd", today);
    const full = h("div", { class: "full" }, h("h1", {}, L[lang].app), h("p", {}, L[lang].how), h("button", { class: "alt", onclick: () => full.remove() }, L[lang].close));
    app.append(full);
  }
  function render() {
    const t = L[lang];
    const input = h("input", { placeholder: t.ask, maxlength: 500, "aria-label": t.ask });
    log = h("div", { id: "log" }, state.log.map(bubble));
    const explore = !hideExplore && h("div", { class: "card warn" }, t.explore, " ", h("button", { class: "alt", "aria-label": t.close, onclick: () => { hideExplore = true; explore.remove(); } }, "✕"));
    app.replaceChildren(
      h("header", {}, h("b", {}, info.name, h("small", {}, t.ai)),
        h("button", { class: "alt", onclick: () => { lang = lang === "en" ? "ta" : "en"; remember("lang", lang); render(); } }, lang === "en" ? "தமிழ்" : "English"),
        h("button", { class: "alt", id: "end", onclick: endChat }, t.end)),
      h("main", {}, explore,
        h("p", {}, info.items.map((n) => h("button", { class: "alt", onclick: () => send({ message: n }, n) }, n))),
        log, h("p", { class: "mute" }, h("a", { href: "privacy.html" }, t.privacy))),
      h("div", { class: "bar" }, h("form", { onsubmit: (e) => { e.preventDefault(); const m = input.value.trim(); if (m) { input.value = ""; send({ message: m }, m); } } }, input, h("button", {}, t.send))));
  }
  render(); setInterval(poll, window.POLL_MS || 4000);
})();
