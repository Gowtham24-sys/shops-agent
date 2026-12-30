(async () => {
  const L = {
    en: { sub: "For shop owners", signin: "Sign in to add your shop", google: "Sign in with Google", email: "Your email", link: "Email me a sign-in link", sent: "Check your email for the link.", name: "Shop's full name", loc: "Use my location", locOk: "Location taken. Check it on the map", locNo: "Could not get location. Allow location and try again, standing in the shop.", consent: "I agree that my prices can be shown and compared with other shops.", create: "Create my shop", items: "Your 10 main items", itemsHelp: "Change names if needed. Leave price empty if unsure.", size: "Size", price: "₹ Price", stock: "In stock", save: "Save", saved: "Saved", add: "Add item", del: "Remove", questions: "Customer questions", noq: "No questions waiting.", reply: "Your reply", send: "Send reply", keep: "Also save this item for the next customers", item: "Item name", quick: "Quick update", quickEx: "sugar 45, oil 89, soap out", preview: "Check", confirm: "Confirm and save", unknown: "Not understood", share: "Your shop link", copy: "Copy link", copied: "Copied", maps: "Google Maps: open your Business Profile → Edit profile → Website, and paste this link.", key: "Your own AI key (optional)", keyWhy: "Add your own key to get your own AI limit.", keySteps: "1 minute: open aistudio.google.com/apikey → Create API key → copy → paste here.", keyAdd: "Add your API key", skip: "Skip for now", have: "Your key is saved.", out: "Sign out", err: "Something went wrong. Please try again.", privacy: "Privacy and terms", blocked: "This shop is paused. Contact us." },
    ta: { sub: "கடை உரிமையாளர்களுக்கு", signin: "உங்கள் கடையைச் சேர்க்க உள்நுழையவும்", google: "Google மூலம் உள்நுழை", email: "உங்கள் மின்னஞ்சல்", link: "உள்நுழைவு இணைப்பை அனுப்பு", sent: "மின்னஞ்சலில் இணைப்பைப் பாருங்கள்.", name: "கடையின் முழுப் பெயர்", loc: "என் இருப்பிடத்தைப் பயன்படுத்து", locOk: "இருப்பிடம் பெறப்பட்டது. வரைபடத்தில் பாருங்கள்", locNo: "இருப்பிடம் கிடைக்கவில்லை. கடையில் நின்று, அனுமதி கொடுத்து மீண்டும் முயலுங்கள்.", consent: "என் விலைகள் மற்ற கடைகளுடன் ஒப்பிட்டுக் காட்டப்படலாம் என்பதை ஏற்கிறேன்.", create: "என் கடையை உருவாக்கு", items: "உங்கள் 10 முக்கியப் பொருட்கள்", itemsHelp: "தேவையானால் பெயரை மாற்றலாம். விலை தெரியாவிட்டால் காலியாக விடவும்.", size: "அளவு", price: "₹ விலை", stock: "இருப்பு", save: "சேமி", saved: "சேமிக்கப்பட்டது", add: "பொருள் சேர்", del: "நீக்கு", questions: "வாடிக்கையாளர் கேள்விகள்", noq: "கேள்விகள் இல்லை.", reply: "உங்கள் பதில்", send: "பதில் அனுப்பு", keep: "அடுத்த வாடிக்கையாளர்களுக்காக இப்பொருளைச் சேமி", item: "பொருள் பெயர்", quick: "விரைவுப் புதுப்பிப்பு", quickEx: "sugar 45, oil 89, soap out", preview: "சரிபார்", confirm: "உறுதி செய்து சேமி", unknown: "புரியவில்லை", share: "உங்கள் கடை இணைப்பு", copy: "இணைப்பை நகலெடு", copied: "நகலெடுக்கப்பட்டது", maps: "Google Maps: Business Profile → Edit profile → Website பகுதியில் இந்த இணைப்பை ஒட்டவும்.", key: "உங்கள் சொந்த AI key (விருப்பம்)", keyWhy: "சொந்த key சேர்த்தால் உங்களுக்கென தனி AI வரம்பு கிடைக்கும்.", keySteps: "1 நிமிடம்: aistudio.google.com/apikey → Create API key → நகலெடுத்து இங்கே ஒட்டவும்.", keyAdd: "API key சேர்", skip: "இப்போது வேண்டாம்", have: "உங்கள் key சேமிக்கப்பட்டுள்ளது.", out: "வெளியேறு", err: "ஏதோ தவறு. மீண்டும் முயலுங்கள்.", privacy: "தனியுரிமை", blocked: "இந்தக் கடை நிறுத்தப்பட்டுள்ளது. எங்களைத் தொடர்பு கொள்ளவும்." },
  };
  let lang = getLang(), t = L[lang], timer;
  const app = document.getElementById("app");
  if (!CONFIG.SUPABASE_URL) { app.textContent = "Setup needed: fill public/config.js (see README)."; return; }
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const must = ({ data, error }) => { if (error) { alert(t.err + "\n" + error.message); throw error; } return data; };
  const field = (attrs) => h("input", { "aria-label": attrs.placeholder, ...attrs });
  const card = (title, ...kids) => h("section", { class: "card" }, title && h("h2", {}, title), ...kids);
  const btn = (text, onclick, cls) => h("button", { type: "button", class: cls, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await onclick(b); } finally { b.disabled = false; } } }, text);
  const page = (shop, ...kids) => {
    app.replaceChildren(h("header", {}, h("b", {}, shop?.name || "NearShop", h("small", {}, t.sub)),
      btn(lang === "en" ? "தமிழ்" : "English", () => { lang = lang === "en" ? "ta" : "en"; t = L[lang]; remember("lang", lang); route(); }, "alt"),
      shop !== null && btn(t.out, async () => { await sb.auth.signOut(); route(); }, "alt")),
      h("main", {}, ...kids, h("p", { class: "mute" }, h("a", { href: "privacy.html" }, t.privacy))));
  };

  function signIn() {
    const email = field({ type: "email", placeholder: t.email });
    const note = h("p", { class: "mute" });
    const redirect = location.origin + location.pathname;
    page(null, card(t.signin,
      btn(t.google, async () => must(await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirect } }))),
      email, btn(t.link, async () => { must(await sb.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: redirect } })); note.textContent = t.sent; }, "alt"), note));
  }

  function newShop() {
    let pos;
    const name = field({ placeholder: t.name, maxlength: 120 });
    const where = h("p", { class: "mute" });
    const agree = h("input", { type: "checkbox", id: "agree" });
    page(undefined, card(t.create, name,
      btn(t.loc, () => new Promise((done) => navigator.geolocation.getCurrentPosition(
        (p) => { pos = p.coords; where.replaceChildren(h("a", { target: "_blank", rel: "noopener", href: `https://www.google.com/maps?q=${pos.latitude},${pos.longitude}` }, t.locOk)); done(); },
        () => { where.textContent = t.locNo; done(); }, { enableHighAccuracy: true, timeout: 15000 })), "alt"),
      where, h("label", {}, agree, t.consent), h("br"),
      btn(t.create, async () => {
        if (name.value.trim().length < 2 || !pos || !agree.checked) { alert(`${t.name} + ${t.loc} + ✔`); return; }
        must(await sb.from("shops").insert({ name: name.value.trim(), lat: pos.latitude, lng: pos.longitude }));
        await route();
      })));
  }

  const productRow = (p) => {
    const f = {
      name: field({ value: p.name, placeholder: t.item, maxlength: 80 }),
      size: field({ value: p.size, placeholder: t.size, maxlength: 30 }),
      price: field({ type: "number", min: 0, step: "0.01", value: p.price, placeholder: t.price }),
      stock: h("input", { type: "checkbox", checked: p.in_stock !== false }),
    };
    const el = h("div", { class: "row" }, f.name, f.size, f.price, h("label", {}, f.stock, t.stock));
    el.value = () => ({ name: f.name.value.trim(), size: f.size.value.trim(), price: f.price.value === "" ? null : Number(f.price.value), in_stock: f.stock.checked });
    return el;
  };

  function firstItems(shop) {
    const rows = CATALOG.map(([name, size, aliases]) => ({ aliases, el: productRow({ name, size }) }));
    page(shop, card(t.items, h("p", { class: "mute" }, t.itemsHelp), rows.map((r) => r.el),
      btn(t.save, async () => {
        const list = rows.map((r) => ({ shop_id: shop.id, aliases: r.aliases, ...r.el.value() })).filter((x) => x.name);
        if (list.length) must(await sb.from("products").insert(list));
        await route();
      })));
  }

  async function keyCard() {
    const has = must(await sb.rpc("has_own_key"));
    const key = field({ type: "password", placeholder: "AI key", autocomplete: "off" });
    const call = async (body) => { const { error } = await sb.functions.invoke("gemini-key", { body }); if (error) { alert(t.err); return; } await route(); };
    if (has) return card(t.key, h("p", {}, t.have), btn(t.del, () => call({ remove: true }), "alt"));
    return card(t.key, h("p", {}, t.keyWhy), h("p", { class: "mute" }, t.keySteps), key, btn(t.keyAdd, () => call({ key: key.value.trim() })));
  }

  async function questionList(shop, box, products) {
    const rows = must(await sb.from("questions").select("id,question,product_id,created_at").eq("shop_id", shop.id).is("answer", null).order("created_at").limit(30));
    const ids = new Set(rows.map((r) => r.id));
    for (const el of [...box.querySelectorAll("[data-q]")]) if (!ids.has(el.dataset.q)) el.remove();
    // Only add new ones, so a half-typed reply is not wiped.
    for (const q of rows) {
      if (box.querySelector(`[data-q="${q.id}"]`)) continue;
      const p = products.find((x) => x.id === q.product_id);
      const reply = field({ placeholder: t.reply, maxlength: 500 });
      const keep = h("input", { type: "checkbox", checked: !!p });
      const row = productRow(p || { name: "", size: "" });
      box.append(h("div", { class: "card warn", "data-q": q.id }, h("p", {}, h("b", {}, q.question)), reply, h("label", {}, keep, t.keep), row,
        btn(t.send, async () => {
          if (!reply.value.trim()) return;
          if (keep.checked) {
            const v = row.value();
            if (v.name) must(p ? await sb.from("products").update(v).eq("id", p.id) : await sb.from("products").insert({ shop_id: shop.id, aliases: [], ...v }));
          }
          must(await sb.from("questions").update({ answer: reply.value.trim() }).eq("id", q.id));
          await route();
        })));
    }
    box.querySelector(".none").hidden = rows.length > 0;
  }

  async function dashboard(shop, products) {
    const link = new URL("shop.html?s=" + shop.slug, location.href).href;
    const qbox = h("div", {}, h("p", { class: "mute none" }, t.noq));
    const quick = h("textarea", { placeholder: t.quickEx, rows: 2, "aria-label": t.quick });
    const preview = h("div");
    const check = btn(t.preview, () => {
      const res = parseQuick(quick.value, products);
      const good = res.filter((r) => !r.error);
      preview.replaceChildren(...res.map((r) => h("p", { class: r.error ? "err" : "" }, r.error ? `${t.unknown}: ${r.part}` : `${r.product.name} ${r.product.size} → ${r.change.price != null ? "₹" + r.change.price : "✕ " + t.stock}`)),
        good.length ? btn(t.confirm, async () => { for (const r of good) must(await sb.from("products").update(r.change).eq("id", r.product.id)); await route(); }) : "");
    }, "alt");
    const list = products.map((p) => {
      const row = productRow(p);
      return h("div", {}, row, btn(t.save, async (b) => { must(await sb.from("products").update(row.value()).eq("id", p.id)); b.textContent = t.saved; }, "alt"),
        btn(t.del, async () => { if (confirm(t.del + ": " + p.name)) { must(await sb.from("products").delete().eq("id", p.id)); await route(); } }, "alt"));
    });
    const fresh = productRow({ name: "", size: "" });
    const key = await keyCard();
    const old = Date.now() - Date.parse(shop.created_at) > 2 * 86400000;
    const remind = old && !key.textContent.includes(t.have) && h("div", { class: "card warn" }, t.keyWhy + " ↓");
    page(shop, shop.blocked && h("div", { class: "card warn" }, t.blocked), remind,
      card(t.questions, qbox),
      card(t.quick, quick, check, preview),
      card(t.share, h("input", { readonly: true, value: link }), btn(t.copy, async (b) => { await navigator.clipboard.writeText(link); b.textContent = t.copied; }), h("p", { class: "mute" }, t.maps)),
      card(t.items, list, h("hr"), fresh, btn(t.add, async () => { const v = fresh.value(); if (v.name) { must(await sb.from("products").insert({ shop_id: shop.id, aliases: [], ...v })); await route(); } })),
      key);
    const refresh = () => questionList(shop, qbox, products).catch(() => { });
    await refresh(); timer = setInterval(refresh, window.POLL_MS || 5000);
  }

  async function route() {
    clearInterval(timer);
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return signIn();
    const shop = must(await sb.from("shops").select("*").maybeSingle());
    if (!shop) return newShop();
    const products = must(await sb.from("products").select("*").eq("shop_id", shop.id).order("name"));
    if (!products.length) return firstItems(shop);
    if (!remember("keyStep:" + shop.id)) {
      const has = must(await sb.rpc("has_own_key"));
      if (!has) return page(shop, await keyCard(), btn(t.skip, () => { remember("keyStep:" + shop.id, "1"); return route(); }, "alt"));
    }
    await dashboard(shop, products);
  }
  await route();
})();
