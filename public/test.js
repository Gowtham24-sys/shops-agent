// One-tap check of the live AI, run by the signed-in owner. It changes no items or prices.
(async () => {
  const app = document.getElementById("app");
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const { data: { session } } = await sb.auth.getSession();
  const shop = session && (await sb.from("shops").select("*").maybeSingle()).data;
  if (!shop) return app.replaceChildren(h("main", {}, h("div", { class: "card" }, h("p", {}, "Sign in as the shop owner first, then open this page again."), h("a", { class: "button", href: "./" }, "Sign in"))));

  const out = h("div", {});
  const show = (title, answer, started) => out.append(h("div", { class: "card" }, h("p", {}, h("b", {}, title)), h("p", { class: "answer" }, answer), h("p", { class: "mute" }, `${((Date.now() - started) / 1000).toFixed(1)} seconds`)));

  async function customer() {
    const token = crypto.randomUUID(), history = [];
    for (const message of ["ok i will buy 2kg suger and 1ltr goldwinner oil, total?", "i give 500, how much back?", "what do i need for sambar?", "you bloody AI, taking jobs"]) {
      const started = Date.now();
      let text;
      try {
        const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug: shop.slug, token, action: "ask", message, history }) });
        const body = await r.json();
        text = r.ok ? body.text + (body.type === "waiting" ? "\n[sent to owner]" : "") : "ERROR " + r.status;
      } catch { text = "ERROR: no connection"; }
      history.push({ me: true, text: message }, { me: false, text });
      show("Customer: " + message, text, started);
    }
  }
  async function owner() {
    const items = (await sb.from("products").select("id,name,size").eq("shop_id", shop.id)).data || [];
    for (const text of ["goldwiner oil make it 198", "suger finised"]) {
      const started = Date.now();
      const { data, error } = await sb.functions.invoke("owner-ai", { body: { text } });
      const understood = (data?.commands || []).map((c) => `${c.op} ${c.price ?? ""} → ` + (items.filter((p) => c.ids?.includes(p.id)).map((p) => `${p.name} ${p.size}`).join(" / ") || c.query));
      show("Owner: " + text, error ? "ERROR: could not reach the AI" : data?.ai === false ? "ERROR: AI did not answer" : [...understood, data?.reply].filter(Boolean).join("\n") || "Nothing understood", started);
    }
  }
  const button = h("button", { class: "wide", onclick: async () => { button.disabled = true; button.textContent = "Testing…"; out.replaceChildren(); await customer(); await owner(); button.textContent = "Run again"; button.disabled = false; } }, "Run test");
  app.replaceChildren(h("header", {}, h("b", {}, shop.name, h("small", {}, "Self-test"))), h("main", {}, h("p", {}, "Takes about a minute. Your items and prices are not changed. A test question may appear in your questions list."), button, out));
})();
