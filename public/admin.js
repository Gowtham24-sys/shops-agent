// The dashboard of whoever runs the app. The database refuses everyone who is not on the admin list.
(async () => {
  const app = document.getElementById("app");
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const card = (title, ...kids) => h("section", { class: "card" }, h("h2", {}, title), ...kids);
  const btn = (text, onclick, cls) => h("button", { type: "button", class: cls, onclick }, text);
  const page = (...kids) => app.replaceChildren(h("header", {}, h("b", {}, "NearShop", h("small", {}, "Admin dashboard"))), h("main", { class: "wide-page" }, ...kids));
  const call = async (name, args) => { const { data, error } = await sb.rpc(name, args); if (error) { alert("Something went wrong. " + error.message); throw error; } return data; };

  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const email = h("input", { type: "email", placeholder: "Your email", "aria-label": "Your email" }), note = h("p", { class: "mute" });
    return page(card("Admin sign in", email, btn("Email me a sign-in link", async () => {
      if (!/^\S+@\S+\.\S+$/.test(email.value.trim())) return alert("Enter your email.");
      remember("returnTo", JSON.stringify({ to: "admin.html", at: Date.now() }));
      const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: location.origin + "/admin.html" } });
      note.textContent = error ? "Could not send the email. Please try again later." : "Check your email and tap the link.";
    }, "wide"), note));
  }
  remember("returnTo", "");
  const signOut = () => btn("Sign out", async () => { await sb.auth.signOut(); location.reload(); }, "alt");
  if (!await call("is_admin")) return page(card("Not the admin", h("p", {}, `${session.user.email || "This account"} is not on the admin list.`), signOut()));

  const number = (n) => {
    const b = h("b", {}, "0");
    const start = performance.now(), step = (t) => { const p = Math.min(1, (t - start) / 700); b.textContent = String(Math.round(n * p)); if (p < 1) requestAnimationFrame(step); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) b.textContent = String(n); else requestAnimationFrame(step);
    return b;
  };
  const tile = (title, n, i) => h("div", { class: "tile", style: `animation-delay:${i * 0.05}s`, "data-tile": title }, number(n), h("span", {}, title));
  const date = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  async function draw() {
    const s = await call("admin_stats");
    const set = s.settings;
    const top = Math.max(1, ...s.week.flatMap((d) => [d.chats, d.calls]));
    const budget = h("input", { type: "number", min: 0, value: set.daily_budget, "aria-label": "App key requests a day" });
    const each = h("input", { type: "number", min: 0, value: set.shop_limit ?? "", placeholder: "Automatic", "aria-label": "Limit for a shop without a key" });
    const own = h("input", { type: "number", min: 0, value: set.own_limit, "aria-label": "Limit for a shop with its own key" });
    page(
      h("div", { class: "tiles" }, [["Shop owners", s.shops], ["Shops ready", s.ready], ["Added own AI key", s.own_keys], ["Customer accounts", s.customers], ["Installed an app", s.installed],
        ["Customer phones with alerts", s.alerts], ["Owners with alerts", s.owner_alerts], ["Chats today", s.chats_today], ["Calls today", s.calls_today]].map(([t, n], i) => tile(t, n, i))),
      card("App AI key today", h("div", { class: "meter" }, gauge(s.app_used, set.daily_budget, "used"),
        h("div", {}, h("p", {}, `${s.app_used} of ${set.daily_budget} requests`), h("p", {}, `About ${callsLeft(s.app_used, set.daily_budget)} voice calls left`), h("p", { class: "mute" }, "Counted by this app. It starts again at midnight California time (about 1:30 PM in India). Check your real Google limit at aistudio.google.com.")))),
      card("Last 7 days", h("div", { class: "bars" }, s.week.map((d) => h("div", { title: `${d.chats} chats, ${d.calls} calls` }, h("small", {}, `${d.chats}/${d.calls}`),
        h("div", { class: "pair" }, h("i", { style: `height:${d.chats * 100 / top}%` }), h("i", { class: "calls", style: `height:${d.calls * 100 / top}%` })), h("small", {}, date(d.day))))),
        h("p", { class: "mute key" }, h("i"), "Chats", h("i", { class: "calls" }), "Calls")),
      card("Shops", s.list.length ? s.list.map((x) => {
        const u = x.usage, percent = u.limit > 0 ? Math.min(100, Math.round(u.used * 100 / u.limit)) : 100;
        return h("div", { class: "item", "data-shop": x.name }, h("b", {}, x.name), x.blocked && h("span", { class: "shut" }, " Blocked"), !x.basic_done && h("span", { class: "mute" }, " (setting up)"),
          h("p", { class: "mute" }, `Joined ${date(x.created_at)} · ${x.customers} customers · ${x.chats_week} chats this week · ${u.own_key ? "own key" : "app key"}`),
          h("p", {}, `AI today: ${percent}% (${u.used} of ${u.limit}) · ${u.calls} calls`),
          h("div", { class: "line" }, h("i", { class: percent >= 90 ? "full-up" : "", style: `width:${percent}%` })),
          btn(x.blocked ? "Unblock" : "Block", async () => { if (!confirm(`${x.blocked ? "Unblock" : "Block"} ${x.name}?`)) return; await call("admin_block", { p_shop: x.id, p_blocked: !x.blocked }); await draw(); }, x.blocked ? "alt small" : "danger small"));
      }) : h("p", { class: "mute" }, "No shops yet.")),
      card("AI limits for a day", h("label", {}, "App key: all shops together", budget), h("label", {}, "Each shop without its own key (empty = worked out for you)", each), h("label", {}, "Each shop with its own key", own),
        h("p", { class: "mute" }, "Worked out: the app key's total shared between the shops without a key, at least 40 and at most 150 each."),
        btn("Save limits", async () => { await call("admin_limits", { p_budget: Number(budget.value || 0), p_shop: each.value === "" ? null : Number(each.value), p_own: Number(own.value || 0) }); await draw(); }, "wide")),
      card("Feedback", s.feedback.length ? s.feedback.map((f) => h("div", { class: "item" }, h("p", {}, h("b", {}, f.text)), h("p", { class: "mute" }, `${f.role === "owner" ? "Owner" : "Customer"} · ${f.shop || ""} · ${f.kind} · ${date(f.created_at)}${f.done ? " · done" : ""}`),
        btn(f.done ? "Open again" : "Done", async () => { await call("admin_feedback_done", { p_id: f.id, p_done: !f.done }); await draw(); }, "alt small"))) : h("p", { class: "mute" }, "No feedback yet.")),
      h("p", {}, btn("Refresh", draw), signOut()));
  }
  await draw();
})();
