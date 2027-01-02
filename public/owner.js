(async () => {
  const app = document.getElementById("app");
  if (!CONFIG.SUPABASE_URL) { app.textContent = "Setup needed: fill public/config.js (see README)."; return; }
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const must = ({ data, error }) => { if (error) { alert("Something went wrong. Please try again.\n" + error.message); throw error; } return data; };
  let shop, products = [], tab = "home", timer, chatLog = [], toastTimer;

  const field = (attrs) => h("input", { "aria-label": attrs.placeholder, ...attrs });
  const card = (title, ...kids) => h("section", { class: "card" }, title && h("h2", {}, title), ...kids);
  const btn = (text, onclick, cls, label) => h("button", { type: "button", class: cls, "aria-label": label, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await onclick(b); } finally { b.disabled = false; } } }, text);
  const toast = (text) => { document.querySelector(".toast")?.remove(); clearTimeout(toastTimer); const el = h("div", { class: "toast", role: "status" }, text); document.body.append(el); toastTimer = setTimeout(() => el.remove(), 2000); };
  const mic = (onText, cls = "mic") => btn("🎤", (b) => { if (!listen(onText, (on) => b.classList.toggle("on", on))) toast("Voice is not supported in this browser. Use Chrome."); }, cls, "Speak");
  const pills = (values, current, onpick) => h("div", { class: "pills" }, values.map(([v, text]) => h("button", { type: "button", class: "pill" + (v === current ? " sel" : ""), onclick: () => onpick(v) }, text)));
  const header = (title, sub, ...right) => h("header", {}, h("b", {}, title, h("small", {}, sub)), ...right);

  const load = async () => { products = must(await sb.from("products").select("*").eq("shop_id", shop.id).order("name")); };
  const ownerPush = async (body) => pushCall(body, (await sb.auth.getSession()).data.session?.access_token);
  const update = async (id, change) => {
    const before = products.find((p) => p.id === id)?.price;
    must(await sb.from("products").update(change).eq("id", id)); await load();
    // A lower price is told to the customers who made this shop a favourite.
    if (change.price != null && before != null && change.price < Number(before)) ownerPush({ action: "drop", product_id: id }).catch(() => { });
  };
  const saveShop = async (change) => { must(await sb.from("shops").update(change).eq("id", shop.id)); Object.assign(shop, change); toast("Saved"); };
  const addItem = async (item) => { must(await sb.from("products").insert({ shop_id: shop.id, aliases: [], ...item })); await load(); };
  const label = (p) => `${p.name} ${p.size}`.trim();
  const LIST = CATALOG.map(([category, name, brand, size, rate, basic]) => ({ category, name, brand, size, rate, basic, loose: /loose/i.test(brand) }));
  const CATEGORIES = [...new Set([...LIST.map((x) => x.category), "Other"])];
  // A loose item has no printed MRP, so its typical rate is only a starting price.
  const fromList = (x, price) => ({ name: x.name, category: x.category, size: x.size, brand: x.brand || null, mrp: x.loose ? null : x.rate, price });
  const owned = (x) => products.some((p) => p.name.toLowerCase() === x.name.toLowerCase() && p.size.toLowerCase() === x.size.toLowerCase());
  const categoryOf = (name) => findItems(name, "", LIST)[0]?.category || "Other";
  const aboveMrp = (mrp, price) => mrp != null && price != null && price > Number(mrp);
  const mrpOk = (name, mrp, price) => !aboveMrp(mrp, price) || confirm(`${name}: ₹${price} is above MRP ₹${mrp}. Save anyway?`);

  // ---------- photos ----------
  const photoInput = () => h("input", { type: "file", accept: "image/*", "aria-label": "Photo (optional)" });
  async function upload(file) {
    const image = await createImageBitmap(file).catch(() => null);
    if (!image) { alert("That file is not a photo."); throw new Error("not an image"); }
    const scale = Math.min(1, 600 / Math.max(image.width, image.height));
    const canvas = h("canvas", { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.75));
    const path = `${shop.id}/${crypto.randomUUID()}.jpg`;
    must(await sb.storage.from("item-photos").upload(path, blob, { contentType: "image/jpeg" }));
    return path;
  }
  const dropPhoto = (path) => path && sb.storage.from("item-photos").remove([path]);

  function beep() {
    try {
      const audio = new AudioContext(), tone = audio.createOscillator(), volume = audio.createGain();
      tone.frequency.value = 880; volume.gain.value = 0.15;
      tone.connect(volume).connect(audio.destination); tone.start(); tone.stop(audio.currentTime + 0.25);
      tone.onended = () => audio.close();
    } catch { }
  }

  // ---------- owner's AI chat ----------
  let chatBox;
  const say = (text, actions = [], me = false) => { const m = { text, actions, me }; chatLog.push(m); chatBox?.append(bubble(m)); chatBox && (chatBox.scrollTop = chatBox.scrollHeight); };
  const bubble = (m) => {
    const el = h("div", { class: "msg " + (m.me ? "me" : "") }, m.text);
    if (m.actions.length) el.append(h("div", { class: "pills" }, m.actions.map(([text, run]) => h("button", { type: "button", class: "pill", onclick: async () => { m.actions = []; el.querySelector(".pills").remove(); await run(); } }, text))));
    return el;
  };
  async function apply(cmd, p) {
    const change = cmd.op === "price" || cmd.op === "add" ? { price: cmd.price, in_stock: true } : cmd.op === "out" ? { in_stock: false } : cmd.op === "in" ? { in_stock: true } : { offer: cmd.op === "offer" ? "Offer" : null };
    const before = Object.fromEntries(Object.keys(change).map((k) => [k, p[k]]));
    await update(p.id, change);
    const what = "price" in change ? `is now ₹${change.price}` : cmd.op === "out" ? "is marked finished" : cmd.op === "in" ? "is in stock" : cmd.op === "offer" ? "is marked as offer" : "offer removed";
    say(`Done. ${label(p)} ${what}.`, [["Undo", async () => { await update(p.id, before); say(`Undone. ${label(p)} is as before.`); }]]);
  }
  async function run(cmd) {
    const picked = products.filter((p) => cmd.ids?.includes(p.id));
    const found = picked.length ? picked : findItems(cmd.query, cmd.size, products);
    const exactSize = !cmd.size || found.some((p) => p.size.toLowerCase() === cmd.size.toLowerCase());
    const guarded = async (p) => {
      if (cmd.op === "price" && aboveMrp(p.mrp, cmd.price)) return say(`₹${cmd.price} is above the MRP ₹${p.mrp} of ${label(p)}. Change anyway?`, [["Yes, change", () => apply(cmd, p)], ["No", async () => say("Not changed.")]]);
      if (cmd.op === "price" && strangePrice(Number(p.price), cmd.price)) return say(`${label(p)} was ₹${p.price}. Change to ₹${cmd.price}?`, [["Yes, change", () => apply(cmd, p)], ["No", async () => say("Not changed.")]]);
      await apply(cmd, p);
    };
    if (cmd.price != null && !(cmd.price >= 0 && cmd.price <= 1000000)) return say("That price does not look right.");
    if (cmd.price != null && (!found.length || !picked.length && (!exactSize || cmd.op === "add" && !found.some((p) => p.name.toLowerCase() === cmd.query)))) {
      let choices = findItems(cmd.query, cmd.size, LIST).filter((x) => !owned(x) && (!cmd.size || x.size.toLowerCase() === cmd.size.toLowerCase())).slice(0, 12);
      if (!choices.length) {
        const known = found[0];
        const name = known?.name || cmd.query.replace(/^./, (c) => c.toUpperCase());
        choices = [{ name, category: known?.category || categoryOf(cmd.query), size: cmd.size, brand: known?.brand || "", rate: null }];
      }
      const one = choices.length === 1;
      return say(one ? `Add ${label(choices[0])} at ₹${cmd.price} as a new item?` : `Which ${cmd.query} is ₹${cmd.price}? Tap to add.`,
        [...choices.map((x) => [one ? "Yes, add" : label(x), async () => {
          if (owned(x)) return say(`${label(x)} is already in your items.`);
          const item = fromList(x, cmd.price);
          if (!mrpOk(label(x), item.mrp, cmd.price)) return say("Not added.");
          await addItem(item); say(`Added. ${label(x)} is ₹${cmd.price}.`);
        }]), ["Cancel", async () => say("Cancelled.")]]);
    }
    if (!found.length) return say(`I could not find "${cmd.query}" in your items.`);
    if (found.length === 1) return guarded(found[0]);
    say(`Which ${cmd.query}?`, found.slice(0, 20).map((p) => [label(p), () => guarded(p)]));
  }
  async function command(text) {
    say(text, [], true);
    if (/^\s*undo\s*$/i.test(text)) { const last = [...chatLog].reverse().find((m) => m.actions[0]?.[0] === "Undo"); if (!last) return say("Nothing to undo."); const [, undo] = last.actions[0]; last.actions = []; return undo(); }
    const local = parseOwner(text);
    // Clear, exact words are applied at once. Everything else goes to the AI to understand.
    const sure = (c) => c.op !== "unknown" && findItems(c.query, c.size, products).length > 0;
    if (local.length && local.every(sure)) { for (const c of local) await run(c); return; }
    const history = chatLog.slice(-7, -1).map((m) => ({ me: m.me, text: m.text }));
    const waitingNote = h("div", { class: "msg typing" }, "Thinking…");
    chatBox?.append(waitingNote);
    const { data } = await sb.functions.invoke("owner-ai", { body: { text, history, lang: window.LANG } });
    waitingNote.remove();
    const ops = ["price", "out", "in", "offer", "nooffer", "add"];
    const ai = (data?.commands || []).filter((c) => ops.includes(c.op) && typeof c.query === "string" && (!["price", "add"].includes(c.op) || typeof c.price === "number"))
      .map((c) => ({ ...c, query: c.query.toLowerCase(), size: String(c.size || "") }));
    if (data?.reply) say(data.reply);
    if (ai.length || data?.reply) { for (const c of ai) await run(c); return; }
    for (const c of local) {
      if (c.op === "unknown") say(`I did not understand "${c.raw || c.query}". Say for example: sugar 65, or rice finished.`);
      else await run(c);
    }
  }

  // ---------- tabs ----------
  async function home(main) {
    chatBox = h("div", { class: "chat" }, chatLog.map(bubble));
    if (!chatLog.length) chatBox.append(h("p", { class: "mute" }, "Say or type: “sugar 65”, “Gold Winner oil 1 litre 190”, “rice finished”, “offer on sugar”."));
    const input = field({ placeholder: "Type a price or change…", maxlength: 500 });
    const send = () => { const v = input.value.trim(); if (v) { input.value = ""; command(v); } };
    const qbox = h("div", {}, h("p", { class: "mute none" }, "No questions waiting."));
    const asked = h("div", {}), chats = h("div", {}, h("p", { class: "mute" }, "No customer is chatting now."));
    const confirmed = products.length ? Math.max(...products.map((p) => Date.parse(p.updated_at))) : 0;
    const hasKey = must(await sb.rpc("has_own_key"));
    // append() would print "false" for a hidden card, so those are left out.
    main.append(...[
      card("", h("label", { class: "switch" }, h("input", { type: "checkbox", id: "open", checked: !shop.is_closed, onchange: (e) => saveShop({ is_closed: !e.target.checked }) }), "Shop is open")),
      !hasKey && Date.now() - Date.parse(shop.created_at) > 2 * 86400000 && h("div", { class: "card warn" }, "Add your own AI key in the Shop tab to get your own AI limit."),
      card("Update by talking", chatBox, h("form", { class: "say", onsubmit: (e) => { e.preventDefault(); send(); } }, input, h("button", {}, "Send"), mic(command)),
        btn("Set manually", () => { tab = "items"; view = "mine"; return render(); }, "alt wide")),
      usageCard(must(await sb.rpc("my_ai_usage"))),
      card("Live chats", chats),
      card("Customer questions", qbox),
      await alertsCard(),
      offerCard(),
      customersCard(must(await sb.rpc("my_customers")) || []),
      products.length > 0 && card("Prices still correct?", h("p", { class: "mute" }, "Last update: " + new Date(confirmed).toLocaleDateString("en-GB", { day: "numeric", month: "short" })),
        btn("Yes, all same today", async () => { must(await sb.rpc("confirm_prices")); await load(); toast("Customers now see today's date"); })),
      card("Customers asked for", asked)].filter(Boolean));
    const refresh = () => { questionList(qbox, asked).catch(() => { }); chatList(chats).catch(() => { }); };
    refresh(); timer = setInterval(refresh, window.POLL_MS || 5000);
  }

  async function alertsCard() {
    const on = async () => { const s = await pushSubscription().catch(() => null); return s && Notification.permission === "granted" ? s : null; };
    const token = async () => (await sb.auth.getSession()).data.session?.access_token;
    const current = await on();
    // Keep this phone linked to the shop.
    if (current) ownerPush({ action: "subscribe", sub: current.toJSON(), owner: true }).catch(() => { });
    return card("Notifications", h("p", { class: "mute" }, "Get told on this phone when a customer asks something, even if the app is closed."),
      current ? h("p", { class: "open" }, "🔔 On for this phone") : btn("🔔 Turn on notifications", async () => { if (await pushOn({ owner: true, token: await token() })) await render(); }),
      current && btn("Send a test notification", async () => {
        try { const r = await ownerPush({ action: "test", endpoint: current.endpoint }); toast(r.status >= 200 && r.status < 300 ? "Sent. Look at your notifications." : "Not sent (code " + r.status + ")"); }
        catch (e) { toast("Not sent: " + e.message); }
      }, "alt"));
  }
  function offerCard() {
    const text = field({ placeholder: "e.g. Diwali offer: sunflower oil ₹10 less today", maxlength: 200 });
    return card("Send an offer to customers", h("p", { class: "mute" }, "Goes to your customers who turned on notifications, and shows in their app. Up to 3 a day."),
      h("div", { class: "say" }, text, mic((v) => { text.value = v; })),
      btn("Send offer", async () => {
        if (!text.value.trim()) return toast("Type your offer first");
        try { const r = await ownerPush({ action: "offer", text: text.value }); text.value = ""; toast(r.sent ? `Sent to ${r.sent} phone${r.sent > 1 ? "s" : ""}` : "Saved. Customers see it in the app."); }
        catch (e) { toast(e.message); }
      }));
  }

  // ---------- today's AI use, and the customer list ----------
  function usageCard(u) {
    if (!u?.limit && u?.limit !== 0) return null;
    return card("AI use today", h("div", { class: "meter" }, gauge(u.used, u.limit, "used"),
      h("div", {}, h("p", {}, `${u.used} of ${u.limit} AI requests`), h("p", {}, `About ${callsLeft(u.used, u.limit)} voice calls left`), h("p", { class: "mute" }, `Today: ${u.chats} chats, ${u.calls} calls`), h("p", { class: "mute" }, u.own_key ? "Using your own key" : "Using the app's key"))),
      u.used >= u.limit && h("p", { class: "err" }, "The AI limit for today is used up. Add your own AI key in the Shop tab."));
  }
  const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  function customersCard(list) {
    return card("Your customers", h("p", { class: "mute" }, "Customers who logged in from your shop link. Their phone and email stay private."),
      list.length ? [h("p", {}, h("b", {}, `${list[0].number} customers`)), ...list.slice(0, 20).map((c) => h("div", { class: "entry" }, h("span", {}, `Customer ${c.number}`, h("small", { class: "mute" }, " " + day(c.joined_at))),
        c.installed && h("small", {}, "📱 App"), c.alerts && h("small", {}, "🔔")))] : h("p", { class: "mute" }, "No customer has logged in yet."));
  }

  // ---------- how to use, shown once and any time from the top corner ----------
  const STEPS = [["🎤", "Change a price by speaking or typing, like: sugar 65."], ["🔗", "Share your shop link or QR code from the Shop tab."], ["🔔", "Turn on notifications, so you know when a customer asks."],
    ["💬", "When a pop-up comes, tap Open chat to answer the customer yourself."], ["📣", "Send offers to your customers from the Home tab."], ["💰", "Write income and expense in the Money tab."]];
  function guide() {
    remember("guide:" + shop.id, "1");
    const close = () => panel.remove();
    const panel = h("div", { class: "sheet", role: "dialog", "aria-label": "How to use" },
      h("div", { class: "sheethead" }, h("b", {}, "How to use"), h("button", { type: "button", class: "alt small", onclick: close }, "✕ Close")),
      STEPS.map(([icon, text], i) => h("section", { class: "card step", style: `animation-delay:${i * 0.12}s` }, h("span", { "data-raw": "" }, icon), h("p", {}, text))),
      h("div", {}, h("button", { type: "button", class: "wide", onclick: close }, "Start")));
    document.body.append(panel);
  }
  const feedback = async () => feedbackSheet(null, (await sb.auth.getSession()).data.session?.access_token);

  // ---------- live chats: see a customer's chat and step in ----------
  const recentLines = async (token) => {
    let q = sb.from("chat_lines").select("id,chat_token,who,text,created_at").eq("shop_id", shop.id);
    if (token) q = q.eq("chat_token", token);
    return must(await q.order("id", { ascending: false }).limit(200)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  };
  async function chatList(box) {
    const since = new Date(Date.now() - 30 * 60000).toISOString();
    const chats = must(await sb.from("chats").select("chat_token,last_at").eq("shop_id", shop.id).gte("last_at", since).order("last_at", { ascending: false }).limit(20));
    const lines = chats.length ? await recentLines() : [];
    box.replaceChildren(...(chats.length ? chats.map((c) => {
      const last = [...lines].reverse().find((l) => l.chat_token === c.chat_token && l.who === "c");
      return h("div", { class: "entry" }, h("span", { "data-raw": "" }, last?.text || "…"), btn("Open chat", () => openChat(c.chat_token), "alt small"));
    }) : [h("p", { class: "mute" }, "No customer is chatting now.")]));
  }
  // What the owner said in a chat may change the price list. Nothing changes without a tap.
  const NOTES = ["The shop owner has joined the chat.", "The shop owner has left. The AI assistant will help you now."];
  async function changesSaid(lines) {
    const from = lines.map((l) => l.text).lastIndexOf(NOTES[0]);
    const said = lines.slice(Math.max(0, from - 6)).filter((l) => l.who !== "a" && !NOTES.includes(l.text));
    const mine = said.filter((l) => l.who === "o" && lines.indexOf(l) > from);
    if (!mine.length) return [];
    const text = said.map((l) => `${l.who === "o" ? "Owner" : "Customer"}: ${l.text}`).join("\n");
    const { data } = await sb.functions.invoke("owner-ai", { body: { chat: true, text, lang: window.LANG } }).catch(() => ({}));
    const found = data?.ai ? data.commands : mine.flatMap((l) => parseOwner(l.text.replace(/\b(new|now|today|yes|our|the)\b/gi, " ")));
    const changes = [];
    for (const c of found || []) {
      if (!["price", "out", "in"].includes(c.op) || typeof c.query !== "string") continue;
      if (c.op === "price" && !(c.price > 0 && c.price <= 1000000)) continue;
      const picked = products.filter((p) => c.ids?.includes(p.id));
      for (const p of (picked.length ? picked : findItems(c.query.toLowerCase(), String(c.size || ""), products)).slice(0, 6)) {
        const change = c.op === "price" ? { price: c.price, in_stock: true } : { in_stock: c.op === "in" };
        if (c.op === "price" ? Number(p.price) === c.price && p.in_stock : p.in_stock === change.in_stock) continue;
        changes.push({ p, op: c.op, change });
      }
    }
    return changes;
  }
  const changeRow = ({ p, op, change }) => {
    const what = op === "price" ? `${label(p)}: ₹${p.price ?? "-"} → ₹${change.price}` : `${label(p)}: ${op === "out" ? "mark finished" : "mark in stock"}`;
    const row = h("div", { class: "item" }, h("p", {}, h("b", {}, what)), op === "price" && aboveMrp(p.mrp, change.price) && h("p", { class: "err" }, `Above MRP ₹${p.mrp}`));
    const done = (text) => row.querySelector(".pills").replaceWith(h("p", { class: "mute" }, text));
    row.append(h("div", { class: "pills" }, btn("Yes, change", async () => { await update(p.id, change); done("Saved"); }), btn("No", () => done("Not changed."), "alt")));
    return row;
  };
  // ---------- popups: a customer is chatting or needs an answer, whichever tab is open ----------
  let watcher, popup;
  const alerted = new Map();
  const stopWatch = () => { clearInterval(watcher); watcher = null; popup?.remove(); alerted.clear(); };
  const pop = (title, text, yes, go, no) => {
    const close = () => popup.remove();
    popup = h("div", { class: "popup", role: "alertdialog", "aria-label": title }, h("b", {}, title), h("p", { "data-raw": "" }, text),
      h("div", { class: "pills" }, btn(yes, () => { close(); return go(); }), btn(no, close, "alt")));
    document.body.append(popup); beep(); navigator.vibrate?.(200);
  };
  async function watch() {
    // One thing at a time: nothing new while a popup or a chat is on the screen.
    if (!shop || document.hidden || popup?.isConnected || document.querySelector(".sheet")) return;
    const since = new Date(Date.now() - 3 * 60000).toISOString();
    const chats = must(await sb.from("chats").select("chat_token,last_at").eq("shop_id", shop.id).gte("last_at", since).order("last_at", { ascending: false }).limit(20));
    const asked = must(await sb.from("questions").select("id,question,answer,created_at").eq("shop_id", shop.id).order("created_at", { ascending: false }).limit(20))
      .find((q) => !q.answer && q.created_at >= since && !alerted.has(q.id));
    // A chat that was quiet for 10 minutes counts as new again.
    const fresh = chats.filter((c) => Date.now() - (alerted.get(c.chat_token) || 0) > 10 * 60000);
    for (const c of chats) if (alerted.has(c.chat_token)) alerted.set(c.chat_token, Date.now());
    if (popup?.isConnected) return;
    if (asked) {
      alerted.set(asked.id, Date.now());
      return pop("New customer question", asked.question, "Answer", async () => { tab = "home"; await render(); document.querySelector(`[data-q="${asked.id}"]`)?.scrollIntoView({ block: "center" }); }, "Later");
    }
    if (!fresh.length) return;
    const token = fresh[0].chat_token;
    alerted.set(token, Date.now());
    const last = (await recentLines(token)).reverse().find((l) => l.who === "c");
    pop("A customer is chatting", last?.text || "…", "Open chat", () => openChat(token), "Ignore");
  }
  const startWatch = () => { if (!watcher) watcher = setInterval(() => watch().catch(() => { }), window.POLL_MS || 5000); };
  function openChat(token) {
    const list = h("div", { class: "chat tall" }), foot = h("div");
    let clock, shown = "", joined = null;
    const close = () => { clearInterval(clock); panel.remove(); };
    const panel = h("div", { class: "sheet", role: "dialog", "aria-label": "Customer chat" },
      h("div", { class: "sheethead" }, h("b", {}, "Customer chat"), h("button", { type: "button", class: "alt small", onclick: close }, "✕ Close")), list, foot);
    const speak = async (text) => { must(await sb.from("chat_lines").insert({ shop_id: shop.id, chat_token: token, who: "o", text })); await draw(); };
    const input = field({ placeholder: "Your message", maxlength: 500 });
    const send = async () => { const v = input.value.trim(); if (v) { input.value = ""; await speak(v); } };
    const reply = h("div", {}, h("form", { class: "say", onsubmit: (e) => { e.preventDefault(); send(); } }, input, h("button", {}, "Send"), mic((v) => { input.value = v; })),
      btn("Leave, let AI answer", async () => {
        await speak("The shop owner has left. The AI assistant will help you now.");
        must(await sb.from("chats").update({ live_until: null }).eq("shop_id", shop.id).eq("chat_token", token));
        clearInterval(clock); clock = null;
        await suggest().catch(() => close());
      }, "alt wide"));
    const join = h("div", {}, h("p", { class: "mute" }, "While you are in the chat, the AI stays quiet."), btn("Join this chat", () => speak("The shop owner has joined the chat."), "wide"));
    async function suggest() {
      list.replaceChildren(h("p", { class: "mute" }, "Checking what you told the customer…"));
      foot.replaceChildren();
      const changes = await changesSaid(await recentLines(token));
      if (!changes.length) return close();
      list.replaceChildren(h("h2", {}, "Update your price list?"), ...changes.map(changeRow));
      list.classList.remove("tall");
      foot.replaceChildren(btn("Done", close, "wide"));
    }
    async function draw() {
      const lines = await recentLines(token);
      const chat = must(await sb.from("chats").select("live_until").eq("shop_id", shop.id).eq("chat_token", token).maybeSingle());
      const now = !!chat?.live_until && Date.parse(chat.live_until) > Date.now();
      // The typing box is only swapped when joining or leaving, so a half-typed message stays.
      if (!clock) return;
      if (now !== joined) { joined = now; foot.replaceChildren(now ? reply : join); }
      const key = lines.map((l) => l.id).join();
      if (key === shown) return;
      shown = key;
      list.replaceChildren(...lines.map((l) => h("div", { class: "msg " + (l.who === "o" ? "me" : l.who === "a" ? "ai" : ""), "data-raw": "" }, (l.who === "a" ? "🤖 " : "") + l.text)));
      list.scrollTop = list.scrollHeight;
    }
    document.body.append(panel);
    const safely = () => { if (!panel.isConnected) return clearInterval(clock); draw().catch(() => { }); };
    clock = setInterval(safely, window.POLL_MS || 3000); safely();
  }

  let waiting = null;
  async function questionList(box, asked) {
    const rows = must(await sb.from("questions").select("id,question,product_id,topic,answer,created_at").eq("shop_id", shop.id).order("created_at", { ascending: false }).limit(100));
    const count = {};
    for (const r of rows) if (r.topic && Date.now() - Date.parse(r.created_at) < 7 * 86400000) count[r.topic.toLowerCase()] = (count[r.topic.toLowerCase()] || 0) + 1;
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 5);
    asked.replaceChildren(...(top.length ? top.map(([t, n]) => h("p", {}, `${t}: ${n} time${n > 1 ? "s" : ""} this week`)) : [h("p", { class: "mute" }, "Nothing yet.")]));
    const open = rows.filter((r) => !r.answer);
    const ids = new Set(open.map((r) => r.id));
    for (const el of [...box.querySelectorAll("[data-q]")]) if (!ids.has(el.dataset.q)) el.remove();
    // Only add new ones, so a half-typed reply is not wiped.
    for (const q of open) {
      if (box.querySelector(`[data-q="${q.id}"]`)) continue;
      const p = products.find((x) => x.id === q.product_id);
      const reply = field({ placeholder: "Your reply", maxlength: 500 });
      const name = field({ placeholder: "Item name (optional)", value: p?.name || "", maxlength: 80 });
      const price = field({ type: "number", min: 0, step: "0.01", placeholder: "₹ price to save (optional)" });
      box.append(h("div", { class: "question", "data-q": q.id }, h("p", {}, h("b", {}, q.question)), h("div", { class: "say" }, reply, mic((v) => { reply.value = v; })), name, price,
        btn("Send reply", async () => {
          if (!reply.value.trim()) return toast("Type your reply first");
          if (price.value !== "" && name.value.trim()) {
            if (p && name.value.trim() === p.name) await update(p.id, { price: Number(price.value), in_stock: true });
            else await addItem({ name: name.value.trim(), category: categoryOf(name.value), size: "", price: Number(price.value) });
          }
          must(await sb.from("questions").update({ answer: reply.value.trim() }).eq("id", q.id));
          ownerPush({ action: "answered", question_id: q.id }).catch(() => { });
          toast("Reply sent"); await questionList(box, asked);
        })));
    }
    box.querySelector(".none").hidden = open.length > 0;
  }

  const priceBox = (value, label) => field({ type: "number", min: 0, step: "0.01", value, placeholder: label, inputmode: "decimal" });
  const read = (input) => input.value === "" ? null : Number(input.value);
  let view = "mine", category = "", search = "", openItem = "";
  function items(main) {
    const body = h("div");
    const choose = (next) => { view = next; category = ""; search = ""; openItem = ""; render(); };
    main.append(pills([["mine", `My items (${products.length})`], ["list", "Add from full list"], ["new", "New item"]], view, choose), body);
    ({ mine: myItems, list: fullList, new: newItem })[view](body);
  }

  const itemCard = (p) => {
    const cost = priceBox(p.price, "₹ Your price"), mrp = priceBox(p.mrp, "₹ MRP (optional)");
    const brand = field({ value: p.brand || "", placeholder: "Brand (optional)", maxlength: 100 });
    const offer = field({ value: p.offer || "", placeholder: "Offer (optional), e.g. 2 for ₹90", maxlength: 100 });
    const stock = h("input", { type: "checkbox", checked: p.in_stock });
    const push = h("input", { type: "checkbox", checked: p.push });
    const photo = photoInput();
    const el = h("details", { class: "item", "data-item": label(p), open: openItem === p.id },
      h("summary", {}, p.photo && h("img", { class: "thumb", alt: "", src: photoUrl(p.photo) }), h("b", {}, label(p)),
        h("span", { class: "mute" }, ` ${p.price == null ? "no price" : "₹" + p.price}${p.in_stock ? "" : " · finished"}${p.offer ? " · offer" : ""}`)),
      h("label", {}, "Your price", cost), h("label", {}, "MRP", mrp), h("label", {}, "Brand", brand), offer,
      h("label", {}, stock, "In stock"), h("label", {}, push, "Push this item"),
      h("label", { class: "block" }, p.photo ? "Change photo" : "Add photo (optional)", photo),
      btn("Save", async () => {
        if (!mrpOk(label(p), read(mrp), read(cost))) return;
        const change = { price: read(cost), mrp: read(mrp), brand: brand.value.trim() || null, offer: offer.value.trim() || null, in_stock: stock.checked, push: push.checked };
        if (photo.files[0]) change.photo = await upload(photo.files[0]);
        const old = p.photo;
        openItem = ""; await update(p.id, change);
        if (change.photo) await dropPhoto(old);
        toast("Saved"); await render();
      }),
      btn("Remove", async () => { if (confirm("Remove " + label(p) + "?")) { must(await sb.from("products").delete().eq("id", p.id)); await dropPhoto(p.photo); await load(); await render(); } }, "alt"));
    el.addEventListener("toggle", () => { if (el.open) openItem = p.id; });
    return el;
  };

  // Category pills plus a search box above a list that redraws as the owner types.
  function browse(body, title, source, draw, empty) {
    const list = h("div");
    const show = () => {
      const s = search.trim().toLowerCase();
      const hit = source().filter((x) => (s ? `${x.name} ${x.brand || ""} ${x.category}`.toLowerCase().includes(s) : !category || x.category === category));
      list.replaceChildren(...(hit.length ? hit.map(draw) : [h("p", { class: "mute" }, empty)]));
    };
    const used = CATEGORIES.filter((c) => source().some((x) => x.category === c));
    body.append(card(title, field({ placeholder: "Search", value: search, oninput: (e) => { search = e.target.value; show(); } }),
      pills([...(view === "mine" ? [["", "All"]] : []), ...used.map((c) => [c, c])], category, (c) => { category = c; search = ""; render(); }), list));
    show();
  }

  function myItems(body) {
    browse(body, "Your items", () => products, itemCard, "Nothing here. Add from the full list.");
  }

  function fullList(body) {
    if (!category) category = LIST[0].category;
    browse(body, "Add from full list", () => LIST, (x) => {
      const has = owned(x);
      const price = priceBox(x.rate, "₹ Your price");
      return h("div", { class: "item", "data-item": label(x) }, h("b", {}, label(x)), h("p", { class: "mute" }, x.brand, x.rate != null && ` · ${x.loose ? "typical rate" : "MRP"} ₹${x.rate}`),
        has ? h("p", { class: "mute" }, "✓ Already in your items") : h("div", { class: "say" }, price, btn("Add", async () => {
          const item = fromList(x, read(price));
          if (!mrpOk(label(x), item.mrp, item.price)) return;
          await addItem(item); toast("Added"); await render();
        })));
    }, "Not in the list. Use “New item”.");
  }

  function newItem(body) {
    const name = field({ placeholder: "Item name", maxlength: 80 });
    const brand = field({ placeholder: "Brand (optional)", maxlength: 100 });
    const size = field({ placeholder: "Size, e.g. 1 kg, 500 ml, 1 pc", maxlength: 30 });
    const cost = priceBox("", "₹ Your price"), mrp = priceBox("", "₹ MRP (optional)");
    const kind = h("select", { "aria-label": "Category" }, CATEGORIES.map((c) => h("option", { value: c }, c)));
    kind.value = "Other";
    const photo = photoInput();
    body.append(card("Add a new item", name, brand, size, h("label", { class: "block" }, "Category", kind), cost, mrp,
      h("label", { class: "block" }, "Photo (optional)", photo),
      btn("Add item", async () => {
        const item = { name: name.value.trim(), size: size.value.trim(), brand: brand.value.trim() || null, category: kind.value, price: read(cost), mrp: read(mrp) };
        if (!item.name) return toast("Type the item name");
        if (owned(item)) return toast("Already added. See My items.");
        if (!mrpOk(label(item), item.mrp, item.price)) return;
        if (photo.files[0]) item.photo = await upload(photo.files[0]);
        await addItem(item); toast("Added"); await render();
      }, "wide")));
  }

  // ---------- first time: the owner must confirm the basic pack ----------
  function basicSetup() {
    const basics = LIST.filter((x) => x.basic);
    const groups = [...new Set(basics.map((x) => x.category))];
    const key = "basic:" + shop.id;
    let saved = {};
    try { saved = JSON.parse(remember(key)) || {}; } catch { }
    const draft = { step: Math.min(saved.step || 0, groups.length - 1), rows: saved.rows || {} };
    const row = (x) => draft.rows[label(x)] ||= { sell: true, price: x.rate };
    const keep = () => remember(key, JSON.stringify(draft));
    const chosen = () => basics.filter((x) => row(x).sell);
    const go = (step) => { draft.step = step; keep(); draw(); scrollTo(0, 0); };
    function draw() {
      const group = groups[draft.step], last = draft.step === groups.length - 1;
      const lines = basics.filter((x) => x.category === group).map((x) => {
        const r = row(x);
        const sell = h("input", { type: "checkbox", checked: r.sell, "aria-label": "I sell " + label(x), onchange: () => { r.sell = sell.checked; price.disabled = !r.sell; keep(); } });
        const price = field({ type: "number", min: 0, step: "0.01", value: r.price, placeholder: "₹ Price", inputmode: "decimal", disabled: !r.sell, oninput: () => { r.price = price.value === "" ? null : Number(price.value); keep(); } });
        price.setAttribute("aria-label", "Price of " + label(x));
        return h("div", { class: "basic", "data-item": label(x) }, sell,
          h("div", {}, h("b", {}, x.name), h("p", { class: "mute" }, `${x.size} · ${x.brand} · ${x.loose ? "typical rate" : "MRP"} ₹${x.rate}`)), price);
      });
      app.replaceChildren(header(shop.name, "Confirm your basic items"), h("main", { class: "tabbed" },
        h("p", {}, "Check each price. Keep it, or type your own selling price. Untick what you do not sell."),
        card(`${group} (${draft.step + 1} of ${groups.length})`, lines)),
        h("div", { class: "bar" }, h("div", { class: "say steps" },
          draft.step > 0 && btn("Back", () => go(draft.step - 1), "alt"),
          btn(last ? `Confirm ${chosen().length} items` : "Next", async () => {
            const bad = basics.filter((x) => x.category === group && row(x).sell && !(row(x).price >= 0 && row(x).price !== null));
            if (bad.length) return toast("Type a price for " + bad[0].name);
            const high = basics.filter((x) => x.category === group && row(x).sell && !x.loose && row(x).price > x.rate);
            if (high.length && !confirm(`Above MRP: ${high.map((x) => `${x.name} ₹${row(x).price}`).join(", ")}. Keep these prices?`)) return;
            if (!last) return go(draft.step + 1);
            if (!chosen().length) return toast("Tick at least one item");
            await load();
            const add = chosen().filter((x) => !owned(x)).map((x) => ({ shop_id: shop.id, aliases: [], ...fromList(x, row(x).price) }));
            if (add.length) must(await sb.from("products").insert(add));
            await saveShop({ basic_done: true });
            await load(); await render(); startWatch(); guide();
          }, "grow"))));
    }
    draw();
  }

  function agent(main) {
    const f = (key, placeholder, type = "text") => field({ type, value: (shop[key] || "").slice(0, type === "time" ? 5 : 200), placeholder, id: key, maxlength: key === "phone" ? 20 : 200 });
    const from = f("open_time", "Opens at", "time"), to = f("close_time", "Closes at", "time");
    const phone = f("phone", "Phone number"), delivery = f("delivery", "Delivery, e.g. within 1 km above ₹500"), payment = f("payment", "Payment, e.g. cash and UPI");
    main.append(
      card("How should your agent talk?", pills([["friendly", "Friendly"], ["polite", "Polite and respectful"]], shop.tone, async (tone) => { await saveShop({ tone }); await render(); })),
      card("Shop timing", h("label", {}, "Opens at", from), h("label", {}, "Closes at", to)),
      card("Shop details", h("p", { class: "mute" }, "The agent uses only what you write here."), phone, delivery, payment),
      btn("Save", async () => {
        if (!from.value !== !to.value) return toast("Set both opening and closing time");
        await saveShop({ open_time: from.value || null, close_time: to.value || null, phone: phone.value.trim() || null, delivery: delivery.value.trim() || null, payment: payment.value.trim() || null });
      }, "wide"),
      h("a", { class: "button alt wide", href: "shop.html?s=" + shop.slug, target: "_blank", rel: "noopener" }, "Try your agent"));
  }

  async function keyCard() {
    const has = must(await sb.rpc("has_own_key"));
    const key = field({ type: "password", placeholder: "AI key", autocomplete: "off" });
    const call = async (body) => { const { error } = await sb.functions.invoke("gemini-key", { body }); if (error) return alert("Could not save the key. Check it and try again."); toast("Saved"); await render(); };
    if (has) return card("Your own AI key", h("p", {}, "Your key is saved."), btn("Remove key", () => call({ remove: true }), "alt"));
    return card("Your own AI key (optional)", h("p", { class: "mute" }, "Without it, the app's key is used. To add yours: open aistudio.google.com/apikey → Create API key → paste here."), key, btn("Add your API key", () => call({ key: key.value.trim() })));
  }

  async function shopTab(main) {
    const link = new URL("shop.html?s=" + shop.slug, location.href).href;
    const name = field({ value: shop.name, placeholder: "Shop's full name", maxlength: 120 });
    const qr = h("div", { class: "qr" });
    if (window.QRCode) new window.QRCode(qr, { text: link, width: 180, height: 180 });
    const picture = photoInput();
    picture.setAttribute("aria-label", "Shop photo");
    main.append(
      card("Shop photo", shop.photo && h("img", { class: "cover", alt: "Your shop", src: photoUrl(shop.photo) }),
        h("p", { class: "mute" }, "Customers see it in the list of shops. Show the shop front, without people. No photo? A shop picture is shown."),
        picture, btn("Save photo", async () => {
          if (!picture.files[0]) return toast("Choose a photo first");
          const old = shop.photo;
          await saveShop({ photo: await upload(picture.files[0]) });
          await dropPhoto(old); await render();
        }), shop.photo && btn("Remove photo", async () => { const old = shop.photo; await saveShop({ photo: null }); await dropPhoto(old); await render(); }, "alt")),
      card("Your shop link", h("input", { readonly: true, value: link, "aria-label": "Shop link" }), btn("Copy link", async () => { await navigator.clipboard.writeText(link); toast("Copied"); }),
        h("a", { class: "button", href: "https://wa.me/?text=" + encodeURIComponent(`${shop.name}\n${window.t ? t("Ask our prices and stock here:") : "Ask our prices and stock here:"} ${link}`), target: "_blank", rel: "noopener" }, "Share on WhatsApp"), qr,
        h("p", { class: "mute" }, "Google Maps: open your Business Profile → Edit profile → Website, and paste this link. Print the QR code and keep it at the counter.")),
      card("Shop name and location", name, btn("Save name", () => name.value.trim().length > 1 && saveShop({ name: name.value.trim() })),
        btn("Update location", () => new Promise((done) => navigator.geolocation.getCurrentPosition(async (p) => { await saveShop({ lat: p.coords.latitude, lng: p.coords.longitude }); done(); }, () => { toast("Could not get location"); done(); }, { enableHighAccuracy: true, timeout: 15000 })), "alt")),
      card("Privacy", h("label", { class: "switch" }, h("input", { type: "checkbox", id: "listed", checked: !shop.hidden, onchange: (e) => saveShop({ hidden: !e.target.checked }) }), "Show my shop in the public list"),
        h("p", { class: "mute" }, "When off, only people with your shop link can find you."),
        btn("Delete my shop", async () => {
          if (prompt(`This removes your shop, items, questions and accounts book for ever.\nType DELETE to continue.`) !== "DELETE") return;
          const bucket = sb.storage.from("item-photos");
          const files = (await bucket.list(shop.id, { limit: 1000 })).data || [];
          if (files.length) await bucket.remove(files.map((f) => `${shop.id}/${f.name}`));
          must(await sb.rpc("delete_my_shop"));
          shop = null; chatLog = []; tab = "home"; await route();
        }, "danger")),
      await keyCard(),
      btn("Sign out", async () => { const s = await pushSubscription().catch(() => null); if (s) await pushCall({ action: "ownerOff", endpoint: s.endpoint }).catch(() => { }); await sb.auth.signOut(); shop = null; chatLog = []; await route(); }, "alt wide"));
  }

  // ---------- income and expense ----------
  const dayText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const rupees = (n) => (n < 0 ? "−₹" : "₹") + Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  async function moneyTab(main) {
    const now = new Date(), today = dayText(now), month = today.slice(0, 7), last = dayText(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
    // ponytail: this month and last month, at most 1000 entries. Sum in the database if a shop outgrows that.
    const rows = must(await sb.from("money_entries").select("id,kind,amount,note,on_date,created_at").eq("shop_id", shop.id).gte("on_date", last + "-01").order("on_date", { ascending: false }).limit(1000));
    const total = (title, list) => {
      const sum = (kind) => list.filter((r) => r.kind === kind).reduce((a, r) => a + Number(r.amount), 0);
      const income = sum("income"), expense = sum("expense");
      return h("div", { class: "total", "data-total": title }, h("b", {}, title), h("span", {}, "Income ", h("b", { class: "open" }, rupees(income))), h("span", {}, "Expense ", h("b", { class: "shut" }, rupees(expense))), h("span", {}, income >= expense ? "Profit " : "Loss ", h("b", {}, rupees(income - expense))));
    };
    const save = async (list, when) => { must(await sb.from("money_entries").insert(list.map((e) => ({ shop_id: shop.id, kind: e.kind, amount: e.amount, note: e.note, on_date: when })))); toast("Saved"); await render(); };
    const ask = h("div");
    const input = field({ placeholder: "e.g. sales 5000, rent 3000", maxlength: 300 });
    const enter = async (text) => {
      const list = parseMoney(text);
      if (!list.length) return toast("Say or type an amount");
      const when = dayText(new Date(Date.now() - (/\byesterday\b/i.test(text) ? 86400000 : 0)));
      const sure = list.filter((e) => e.kind), unsure = list.filter((e) => !e.kind);
      if (!unsure.length) return save(sure, when);
      const choose = async (kind) => save([...sure, ...unsure.map((e) => ({ ...e, kind }))], when);
      ask.replaceChildren(h("p", {}, `${unsure.map((e) => rupees(e.amount) + (e.note ? " " + e.note : "")).join(", ")}: is it income or expense?`), btn("Income", () => choose("income")), btn("Expense", () => choose("expense"), "alt"));
    };
    main.append(
      card("Add income or expense", h("form", { class: "say", onsubmit: (e) => { e.preventDefault(); enter(input.value); } }, input, h("button", {}, "Add"), mic(enter)), ask),
      card("Totals", total("Today", rows.filter((r) => r.on_date === today)), total("This month", rows.filter((r) => r.on_date.startsWith(month))), total("Last month", rows.filter((r) => r.on_date.startsWith(last)))),
      card("Entries", rows.length ? rows.slice(0, 50).map((r) => h("div", { class: "entry" }, h("span", {}, r.note || (r.kind === "income" ? "Income" : "Expense"), h("small", { class: "mute" }, " " + new Date(r.on_date + "T00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }))),
        h("b", { class: r.kind === "income" ? "open" : "shut" }, (r.kind === "income" ? "+" : "−") + rupees(Number(r.amount))),
        btn("✕", async () => { if (confirm("Remove this entry?")) { must(await sb.from("money_entries").delete().eq("id", r.id)); await render(); } }, "alt small", "Remove entry")))
        : h("p", { class: "mute" }, "Nothing yet. Only you can see this.")));
  }

  const TABS = [["home", "Home", home], ["items", "Items", items], ["money", "Money", moneyTab], ["agent", "My Agent", agent], ["shop", "Shop", shopTab]];
  let drawing = 0;
  async function render() {
    const turn = ++drawing;
    clearInterval(timer); chatBox = null;
    const main = h("main", { class: "tabbed" });
    await TABS.find((t) => t[0] === tab)[2](main);
    if (turn !== drawing) return;
    app.replaceChildren(header(shop.name, "Owner", h("button", { type: "button", class: "icon", "aria-label": "How to use", onclick: guide }, "❓"), h("button", { type: "button", class: "icon", "aria-label": "Feedback", onclick: feedback }, "💬")), main,
      h("nav", {}, TABS.map(([id, text]) => h("button", { type: "button", class: id === tab ? "sel" : "", onclick: () => { tab = id; render(); scrollTo(0, 0); } }, text))));
    if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
  }

  // ---------- sign in and first setup ----------
  function signIn() {
    const email = field({ type: "email", placeholder: "Your email" });
    const note = h("p", { class: "mute" });
    const redirect = location.origin + location.pathname;
    app.replaceChildren(header("NearShop", "For shop owners"), h("main", {}, card("Sign in to manage your shop",
      email, btn("Email me a sign-in link", async () => {
        if (!/^\S+@\S+\.\S+$/.test(email.value.trim())) return alert("Enter your email address.");
        remember("returnTo", "");
        must(await sb.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: redirect } }));
        note.textContent = "Check your email and tap the link. Look in Spam too.";
      }, "wide"), note),
      h("p", { class: "mute" }, h("a", { href: "privacy.html" }, "Privacy and terms"))));
  }
  function newShop() {
    let pos;
    const name = field({ placeholder: "Shop's full name", maxlength: 120 });
    const phone = field({ type: "tel", placeholder: "Shop phone number (customers will see it)", maxlength: 15, autocomplete: "tel" });
    const where = h("p", { class: "mute" });
    const agree = h("input", { type: "checkbox", id: "agree" });
    app.replaceChildren(header("NearShop", "For shop owners"), h("main", {}, card("Create my shop", name, phone,
      btn("Use my location", () => new Promise((done) => navigator.geolocation.getCurrentPosition(
        (p) => { pos = p.coords; where.replaceChildren(h("a", { target: "_blank", rel: "noopener", href: `https://www.google.com/maps?q=${pos.latitude},${pos.longitude}` }, "Location taken. Check it on the map")); done(); },
        () => { where.textContent = "Could not get location. Allow location and try again, standing in the shop."; done(); }, { enableHighAccuracy: true, timeout: 15000 })), "alt"),
      where, h("label", {}, agree, "I agree that my prices can be shown and compared with other shops."),
      btn("Create my shop", async () => {
        const number = phone.value.replace(/[\s-]/g, "");
        if (name.value.trim().length < 2 || !/^\+?\d{10,13}$/.test(number) || !pos || !agree.checked) return alert("Enter the shop name and phone number, use your location and tick the box.");
        const made = must(await sb.from("shops").insert({ name: name.value.trim(), lat: pos.latitude, lng: pos.longitude }).select("id").single());
        must(await sb.from("shops").update({ phone: number }).eq("id", made.id));
        await route();
      }, "wide"))));
  }
  async function route() {
    clearInterval(timer); stopWatch();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return signIn();
    let back;
    try { back = JSON.parse(remember("returnTo")); } catch { }
    if (back && Date.now() - back.at < 3600000 && /^(shops\.html(\?install=1)?|shop\.html\?s=[\w-]+&install=1|admin\.html)$/.test(back.to)) { remember("returnTo", ""); return location.replace(back.to); }
    shop = must(await sb.from("shops").select("*").maybeSingle());
    if (!shop) return newShop();
    await load();
    if (!shop.basic_done) return basicSetup();
    await render();
    startWatch();
    if (!remember("guide:" + shop.id)) guide();
  }
  await route();
})();
