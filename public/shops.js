// Customer home: all joined shops, and the lowest price of an item near you.
(async () => {
  const app = document.getElementById("app");
  const NEAR_KM = 5, FRESH_DAYS = 7;
  const api = async (body) => {
    const r = await fetch(CONFIG.SUPABASE_URL + "/functions/v1/chat", { method: "POST", headers: { "content-type": "application/json", apikey: CONFIG.SUPABASE_KEY }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };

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

  const list = h("div"), results = h("div");
  const search = h("input", { placeholder: "Find lowest price, e.g. sugar", maxlength: 60, "aria-label": "Search item" });
  const where = h("button", { type: "button", class: "alt wide" }, "📍 Show shops near me");

  function drawShops() {
    const sorted = [...shops].sort((a, b) => (km(a) ?? 1e9) - (km(b) ?? 1e9) || a.name.localeCompare(b.name));
    list.replaceChildren(h("h2", {}, `All shops (${shops.length})`), ...sorted.map((s) => h("a", { class: "card shop", href: chat(s.slug) },
      picture(s), h("h2", {}, s.name),
      h("p", {}, h("span", { class: s.closed ? "shut" : "open" }, s.closed ? "Closed" : "Open"), km(s) == null ? "" : " · " + far(km(s))),
      h("p", { class: "mute" }, "Tap to chat"))));
    if (!shops.length) list.append(h("p", { class: "mute" }, "No shops have joined yet."));
  }

  let turn = 0;
  async function find() {
    const q = search.value.trim(), mine = ++turn;
    if (!q) { results.replaceChildren(); list.hidden = false; return; }
    list.hidden = true;
    results.replaceChildren(h("p", { class: "mute" }, "Searching…"));
    let found;
    try { found = (await api({ action: "search", q })).results; } catch { if (mine === turn) results.replaceChildren(h("p", { class: "err" }, "Could not search. Please try again.")); return; }
    if (mine !== turn) return;
    const bySlug = new Map(shops.map((s) => [s.slug, s]));
    const items = new Map();
    for (const r of found) {
      const shop = bySlug.get(r.slug), d = shop && km(shop);
      if (!shop || d != null && d > NEAR_KM) continue;
      const days = Math.floor((Date.now() - Date.parse(r.updated_at)) / 86400000);
      const key = r.item.toLowerCase();
      if (!items.has(key)) items.set(key, { name: r.item, offers: [] });
      items.get(key).offers.push({ ...r, shop, d, days, old: days > FRESH_DAYS });
    }
    if (!items.size) return results.replaceChildren(h("p", {}, here ? `No shop within ${NEAR_KM} km has a price for this.` : "No shop has a price for this yet."));
    // The same pack is compared with the same pack. Fresh prices come first, then the cheapest; the cheapest item is on top.
    const order = (a, b) => a.old - b.old || a.price - b.price || (a.d ?? 1e9) - (b.d ?? 1e9);
    const cards = [...items.values()];
    for (const it of cards) it.offers.sort(order);
    const verdict = ({ offers }) => {
      if (offers.length < 2) return "Only one shop has this.";
      const fresh = offers.filter((o) => !o.old);
      if (fresh.length < 2) return "";
      return fresh[0].price === fresh[fresh.length - 1].price ? `Same price in ${fresh.length} shops.` : `Lowest: ₹${fresh[0].price} at ${fresh[0].shop.name}`;
    };
    results.replaceChildren(...cards.sort((a, b) => order(a.offers[0], b.offers[0]) || a.name.localeCompare(b.name)).slice(0, 20).map((it) =>
      h("section", { class: "card" }, h("h2", {}, it.name), h("p", { class: "open" }, verdict(it)),
        it.offers.map((o) => h("a", { class: "offer", href: chat(o.slug) },
          h("span", {}, o.shop.name, h("small", { class: "mute" }, [far(o.d), o.old ? "Old price, please confirm with shop" : o.days < 1 ? "Updated today" : `Updated ${o.days} day${o.days > 1 ? "s" : ""} ago`, o.shop.closed && "Closed now"].filter(Boolean).join(" · "))),
          h("b", {}, "₹" + o.price))))));
  }

  function locate(quiet) {
    navigator.geolocation?.getCurrentPosition((p) => { here = p.coords; where.remove(); drawShops(); find(); },
      () => { if (!quiet) alert("Could not get your location. Allow location and try again."); }, { timeout: 15000, maximumAge: 300000 });
  }
  where.addEventListener("click", () => locate(false));

  let wait;
  search.addEventListener("input", () => { clearTimeout(wait); wait = setTimeout(find, 500); });
  app.replaceChildren(...[installBanner(), h("header", {}, h("b", {}, "NearShop", h("small", {}, "Shops near you"))),
    h("main", {}, search, where, results, list)].filter(Boolean));
  list.append(h("p", { class: "mute" }, "Loading shops…"));
  try { shops = (await api({ action: "shops" })).shops; } catch { list.replaceChildren(h("p", { class: "err" }, "Could not load the shops. Please try again.")); return; }
  drawShops();
  // Ask for location by itself only when it was already allowed.
  navigator.permissions?.query({ name: "geolocation" }).then((s) => s.state === "granted" && locate(true)).catch(() => { });
})();
