// One-click test of the live app. Items and prices are not changed; a test shop photo is added and then removed.
// Add a check here for every new feature.
(async () => {
  const app = document.getElementById("app");
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const { data: { session } } = await sb.auth.getSession();
  const shop = session && (await sb.from("shops").select("*").maybeSingle()).data;

  const out = h("div"), summary = h("h2", { id: "summary" });
  let passed, failed;
  const show = (ok, title, detail, started) => {
    ok ? passed++ : failed++;
    out.append(h("div", { class: "card" + (ok ? "" : " warn") }, h("p", {}, h("b", {}, `${ok ? "✅ PASS" : "❌ FAIL"} · ${title}`)),
      h("p", { class: "answer" }, detail), h("p", { class: "mute" }, `${((Date.now() - started) / 1000).toFixed(1)} seconds`)));
  };
  // Runs one check. It returns what to show, or throws to fail.
  const check = async (title, run) => {
    const started = Date.now();
    try { show(true, title, await run(), started); } catch (e) { show(false, title, e.message || String(e), started); }
  };
  const need = (ok, why) => { if (!ok) throw new Error(why); };
  const call = (body, login = true) => fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY, ...(login && session && { authorization: "Bearer " + session.access_token }) }, body: JSON.stringify(body) });
  const api = async (body) => {
    const r = await call(body);
    need(r.ok, "Server error " + r.status);
    return r.json();
  };
  const listed = async () => (await api({ action: "shops" })).shops;

  async function publicChecks() {
    await check("Customer pages and app icons load", async () => {
      for (const file of ["shops.html", "shop.html", "shops-manifest.json", "icon-192.png", "icon-512.png"]) need((await fetch(file)).ok, file + " is missing");
      return "All files are there.";
    });
    await check("List of all shops", async () => {
      const shops = await listed();
      need(shops.length, "No shop is in the list. Finish the basic pack setup.");
      need(!shop || shops.some((s) => s.slug === shop.slug), "Your shop is not in the list.");
      return shops.map((s) => `${s.name}${s.closed ? " (closed now)" : ""}`).join("\n");
    });
    await check("Safety: the app assistant needs a login", async () => {
      need((await call({ action: "main", message: "hi" }, false)).status === 401, "It answered without a login.");
      return "Blocked without login.";
    });
    await check("Safety headers on the website", async () => {
      need((await fetch("shop.html")).headers.get("content-security-policy"), "Missing.");
      return "On.";
    });
    await check("Price list, Directions and voice call", async () => {
      const slug = (shop || (await listed())[0]).slug;
      const info = await api({ slug, action: "info" }), prices = await api({ slug, action: "prices" });
      need(prices.items.length, "The price list is empty.");
      need(info.lat != null, "The shop has no location, so there is no Directions button.");
      need(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext) && window.speechSynthesis, "This browser cannot do voice calls. Use Chrome.");
      return `${prices.items.length} items. This phone can do voice calls.`;
    });
    await check("Notifications: server is ready", async () => {
      need((await pushCall({ action: "key" })).key?.length > 80, "No key.");
      need(await pushCall({ action: "offer", text: "x" }).then(() => false, () => true), "Someone without a login could send offers.");
      need((await fetch("sw.js")).ok, "sw.js is missing.");
      need(await pushCall({ action: "chatting", shop_id: "x", text: "x" }).then(() => false, () => true), "Someone from outside could send owner alerts.");
      return "Ready. Offers need the owner login.";
    });
    await check("Each shop has its own app", async () => {
      const slug = (shop || (await listed())[0]).slug;
      need((await fetch(`/s/${slug}/`)).ok, "The shop's own address does not open.");
      const m = await (await fetch(`/s/${slug}/app.webmanifest`)).json();
      need(m.start_url === `/s/${slug}/` && m.scope === `/s/${slug}/`, "The install details are wrong.");
      need((await fetch(`/s/${slug}/`)).headers.get("content-security-policy"), "Safety headers are missing there.");
      return `Installs as: ${m.name}`;
    });
    await check("Safety: dashboard, customer list and joining are locked", async () => {
      const locked = async (name, args) => rpc(name, args).then(() => false, () => true);
      need(await locked("admin_stats"), "Anyone can read the admin dashboard.");
      need(await locked("my_customers"), "Anyone can read customer lists.");
      need(await locked("join_shop", { p_slug: "x" }), "Anyone can join without a login.");
      need((await fetch("admin.html")).ok, "The dashboard page is missing.");
      return "Locked without a login.";
    });
    if (shop) await check("AI use and customer list", async () => {
      const u = await sb.rpc("my_ai_usage"), c = await sb.rpc("my_customers");
      need(!u.error && u.data, u.error?.message || "No usage numbers.");
      need(!c.error, c.error?.message);
      return `${u.data.used} of ${u.data.limit} AI requests used today. ${c.data.length} customers.`;
    });
    const history = [];
    for (const message of session ? ["hi how are you", "low price sugar", "suger rate which shop is best?", "lowest price of rice, list them", "i want sugar, sunflower oil and toor dal. which shop is cheapest in total?"] : []) {
      await check("Main assistant: " + message, async () => {
        const r = await api({ action: "main", message, history, near: null });
        history.push({ me: true, text: message }, { me: false, text: r.text });
        need(!/a little busy/.test(r.text), r.text);
        need(!/sugar|suger/.test(message) || r.offers.some((o) => /sugar/i.test(o.item)), "No sugar price shown.\n" + r.text);
        const cheap = r.offers.filter((o) => /sugar/i.test(o.item));
        need(!/low price/.test(message) || (cheap.length <= 3 && cheap.every((o, i) => !i || cheap[i - 1].price <= o.price)), "More than 3 prices, or the cheapest is not first.");
        if (/total/.test(message)) {
          need(r.totals?.length, "No total was worked out.\n" + r.text);
          need(r.offers.reduce((sum, o) => sum + o.price, 0) === r.totals[0].total, "The total does not match the prices.\n" + r.text);
        }
        const names = new Map((await listed()).map((s) => [s.slug, s.name]));
        need(!/rice/.test(message) || r.text.trim().split("\n").length > 1, "Prices are not one per line.\n" + r.text);
        return [r.text, ...r.offers.slice(0, 5).map((o) => `₹${o.price} · ${o.item} · ${names.get(o.slug)}`)].join("\n");
      });
    }
  }

  async function liveCheck() {
    await check("Owner joins a customer's chat", async () => {
      const token = crypto.randomUUID(), chat = { slug: shop.slug, token };
      const say = async (text) => { const { error } = await sb.from("chat_lines").insert({ shop_id: shop.id, chat_token: token, who: "o", text }); need(!error, error?.message); };
      try {
        await api({ ...chat, action: "ask", message: "hello" });
        const seen = await sb.from("chat_lines").select("who").eq("shop_id", shop.id).eq("chat_token", token);
        need(seen.data?.length === 2, "The owner cannot see the chat.");
        await say("The shop owner has joined the chat.");
        await say("Hello from the owner");
        const got = await api({ ...chat, action: "poll" });
        need(got.live && got.lines.some((l) => l.text === "Hello from the owner"), "The customer did not get the owner's message.");
        need((await api({ ...chat, action: "ask", message: "sugar price?" })).type === "live", "The AI still answered while the owner was in.");
        await sb.from("chats").update({ live_until: null }).eq("shop_id", shop.id).eq("chat_token", token);
        need((await api({ ...chat, action: "ask", message: "hi" })).type !== "live", "The AI did not come back.");
        return "The owner saw the chat and replied, the AI stayed quiet, then came back.";
      } finally {
        await sb.from("chats").delete().eq("shop_id", shop.id).eq("chat_token", token);
      }
    });
  }

  async function callChecks() {
    // Checks that need a chat of their own, removed afterwards.
    const inChat = async (title, run) => check(title, async () => {
      const token = crypto.randomUUID(), chat = { slug: shop.slug, token };
      try { return await run(chat, token); }
      finally { await sb.from("chats").delete().eq("shop_id", shop.id).eq("chat_token", token); }
    });
    const saved = async (token) => (await sb.from("chat_lines").select("who").eq("shop_id", shop.id).eq("chat_token", token)).data || [];
    await inChat("Voice call: the AI hears a recording", async (chat) => {
      const bytes = new Uint8Array(await (await fetch("test-voice.wav")).arrayBuffer());
      let text = ""; for (const b of bytes) text += String.fromCharCode(b);
      const got = await api({ ...chat, action: "hear", audio: btoa(text), lang: "en" });
      need(/sugar/i.test(got.text), "It heard: " + (got.text || "nothing"));
      return "Heard: " + got.text;
    });
    await inChat("Voice call: nothing is saved in the chat", async (chat, token) => {
      const r = await api({ ...chat, action: "ask", call: true, message: "sugar price?" });
      need(r.text, "No reply.");
      need(!(await saved(token)).length, "The call was saved in the chat.");
      return r.text;
    });
    await inChat("AI reads what the owner said in the chat", async (chat, token) => {
      await api({ ...chat, action: "ask", message: "hello" });
      const { error } = await sb.from("chat_lines").insert({ shop_id: shop.id, chat_token: token, who: "o", text: "For you, sugar is 41 rupees per kg today" });
      need(!error, error?.message);
      await sb.from("chats").update({ live_until: null }).eq("shop_id", shop.id).eq("chat_token", token);
      const r = await api({ ...chat, action: "ask", message: "what price did you tell me for sugar?" });
      need(/41/.test(r.text), "The AI did not use the owner's price.\n" + r.text);
      return r.text;
    });
    await check("After a chat: a new price is noticed", async () => {
      const { data, error } = await sb.functions.invoke("owner-ai", { body: { chat: true, text: "Customer: what is the sugar price?\nOwner: new sugar price is 48 from today" } });
      need(!error && data?.ai !== false, "The AI did not answer.");
      need((data.commands || []).some((c) => c.op === "price" && c.price === 48), "The new price 48 was not noticed.");
      return "Noticed 48. Nothing was changed.";
    });
  }

  async function languageChecks() {
    for (const [lang, name, script, message] of [["kn", "Kannada", /[\u0C80-\u0CFF]/, "ಸಕ್ಕರೆ ಬೆಲೆ ಎಷ್ಟು?"], ["ta", "Tamil", /[\u0B80-\u0BFF]/, "sugar enna vilai?"], ["te", "Telugu", /[\u0C00-\u0C7F]/, "sugar entha?"]]) {
      await check(`${name}: shop chat replies in ${name}`, async () => {
        const r = await api({ slug: shop.slug, token: crypto.randomUUID(), action: "ask", message, lang });
        need(script.test(r.text), "The reply is not in " + name + ".\n" + r.text);
        return message + "\n" + r.text;
      });
    }
    await check("Telugu: owner speaks to change a price", async () => {
      const { data, error } = await sb.functions.invoke("owner-ai", { body: { text: "చక్కెర ధర 45 పెట్టు", lang: "te" } });
      need(!error && data?.ai !== false, "The AI did not answer.");
      need((data.commands || []).some((c) => c.price === 45), "The price 45 was not understood.");
      return "Understood. Nothing was changed.\n" + (data.reply || "");
    });
    await check("Voices on this phone", async () => {
      const voices = window.speechSynthesis?.getVoices() || [];
      const have = [["Kannada", "kn"], ["Tamil", "ta"], ["Telugu", "te"]].map(([n, c]) => `${n}: ${voices.some((v) => v.lang.startsWith(c)) ? "yes" : "no voice found"}`);
      return have.join("\n");
    });
  }

  async function photoCheck() {
    await check("Shop photo: add, show in list, remove", async () => {
      const canvas = h("canvas", { width: 40, height: 30 });
      canvas.getContext("2d").fillRect(0, 0, 20, 30);
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg"));
      const path = `${shop.id}/${crypto.randomUUID()}.jpg`, bucket = sb.storage.from("item-photos");
      const save = async (photo) => { const { error } = await sb.from("shops").update({ photo }).eq("id", shop.id); need(!error, error?.message); };
      const up = await bucket.upload(path, blob, { contentType: "image/jpeg" });
      need(!up.error, "Upload failed: " + up.error?.message);
      try {
        need((await fetch(photoUrl(path))).ok, "The photo cannot be opened.");
        await save(path);
        need((await listed()).find((s) => s.slug === shop.slug)?.photo === path, "The photo is not in the list of shops.");
      } finally {
        await save(shop.photo || null);
        await bucket.remove([path]);
      }
      return "Works. Your old photo setting is back.";
    });
  }

  async function moneyCheck() {
    await check("Income and expense: add and remove", async () => {
      const { error } = await sb.from("money_entries").insert({ shop_id: shop.id, kind: "income", amount: 1, note: "one-click test" });
      need(!error, error?.message);
      const found = await sb.from("money_entries").select("id").eq("shop_id", shop.id).eq("note", "one-click test");
      need(found.data?.length, "The entry was not saved.");
      const gone = await sb.from("money_entries").delete().eq("note", "one-click test");
      need(!gone.error, gone.error?.message);
      return "Saved, read and removed.";
    });
  }

  async function customerChecks() {
    const token = crypto.randomUUID(), history = [];
    for (const message of ["ok i will buy 2kg suger and 1ltr goldwinner oil, total?", "i give 500, how much back?", "what do i need for sambar?", "you bloody AI, taking jobs"]) {
      await check("Customer chat: " + message, async () => {
        const body = await api({ slug: shop.slug, token, action: "ask", message, history });
        const text = body.text + (body.type === "waiting" ? "\n[sent to owner]" : "");
        history.push({ me: true, text: message }, { me: false, text });
        need(!/a little busy/.test(text), text);
        if (body.type !== "waiting" && (body.product_ids?.length || /total/i.test(message))) need(body.updated, "The updated time is missing.");
        return text + (body.updated ? "\n" + when(body.updated) : "");
      });
    }
  }
  async function ownerChecks() {
    const items = (await sb.from("products").select("id,name,size").eq("shop_id", shop.id)).data || [];
    for (const text of ["goldwiner oil make it 198", "suger finised"]) {
      await check("Owner chat: " + text, async () => {
        const { data, error } = await sb.functions.invoke("owner-ai", { body: { text } });
        need(!error, "Could not reach the AI.");
        need(data?.ai !== false, "The AI did not answer.");
        const understood = (data?.commands || []).map((c) => `${c.op} ${c.price ?? ""} → ` + (items.filter((p) => c.ids?.includes(p.id)).map((p) => `${p.name} ${p.size}`).join(" / ") || c.query));
        const answer = [...understood, data?.reply].filter(Boolean).join("\n");
        need(answer, "Nothing understood.");
        return answer;
      });
    }
  }

  const button = h("button", { class: "wide", onclick: async () => {
    button.disabled = true; button.textContent = "Testing… wait about a minute";
    out.replaceChildren(); summary.textContent = ""; passed = failed = 0;
    await publicChecks();
    if (shop) { await photoCheck(); await moneyCheck(); await customerChecks(); await ownerChecks(); await liveCheck(); await callChecks(); await languageChecks(); }
    summary.textContent = `${passed} passed, ${failed} failed`;
    button.textContent = "Run again"; button.disabled = false;
  } }, "Run all tests");

  app.replaceChildren(h("header", {}, h("b", {}, "NearShop", h("small", {}, "One-click test"))), h("main", {},
    !shop && h("div", { class: "card warn" }, h("p", {}, "You are not signed in, so only customer pages are tested. For all tests, sign in as owner and open this page again."), h("a", { class: "button", href: "./" }, "Sign in")),
    h("p", {}, "Your items and prices are not changed. A test question may appear in your questions list."), button, summary, out,
    h("div", { class: "card" }, h("h2", {}, "Check these by hand"),
      h("p", {}, "Live chat: open your shop chat on one tab and send a message. On the owner page, under Live chats, tap Open chat, Join, type “new sugar price is 48”, then tap “Leave, let AI answer”. It should ask you Yes or No before changing the price."),
      h("p", {}, "Language: tap 🌐 at the top of any screen and pick ಕನ್ನಡ, தமிழ் or తెలుగు. Read the screens and tell us any wrong word."),
      h("p", {}, "Alerts: keep the owner page open on one phone (any tab). From another phone, send a message in your shop chat. A popup should ask Open chat or Ignore. With notifications on, the phone should also alert you when the page is closed."),
      h("p", {}, "0. In your shop chat, tap 📞 at the top. Pick a language and Girl or Boy. Allow the mic. The face should greet you with moving lips; ask a price and wait. There should be no beeps and no words on the screen."),
      h("p", {}, "1. On the shops page, tap “Show shops near me”. The map should show; try Maximise and the distance list."),
      h("p", {}, "2. On another phone, open your shop link and tap Install. Log in with phone and email, tap the email link, then Install now. The app on the home screen should open only your shop, and you should see “Customer 1” on your Home tab."),
      h("p", {}, "3. On the owner page, tap the mic and say a price."),
      h("p", {}, "4. On the owner page, turn on notifications and tap “Send a test notification”."),
      h("p", {}, "5. On the other phone, tap “Get offers” in the shop app; then send an offer as owner."),
      h("p", {}, "6. Tap 💬 Feedback in the shop chat and send a few words. You should see it on the admin dashboard."))));
})();
