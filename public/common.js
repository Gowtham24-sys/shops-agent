window.h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
};
window.getLang = () => { try { return localStorage.getItem("lang") === "ta" ? "ta" : "en"; } catch { return "en"; } };
window.remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

// "sugar 45, oil 89, soap out" -> changes for items that match exactly.
window.parseQuick = (text, products) => {
  const clean = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
  return text.split(/[,\n]+/).map(clean).filter(Boolean).map((part) => {
    const price = part.match(/^(.+?)\s*[:=]?\s+(?:rs\.?\s*|₹\s*)?(\d+(?:\.\d{1,2})?)$/);
    const out = part.match(/^(.+?)\s+(out|no stock|out of stock|illa|இல்லை)$/);
    const name = price?.[1] ?? out?.[1];
    const hits = name ? products.filter((p) => [p.name, `${p.name} ${p.size}`, ...p.aliases].some((a) => clean(a) === name)) : [];
    if (hits.length !== 1) return { part, error: true };
    return { part, product: hits[0], change: price ? { price: Number(price[2]), in_stock: true } : { in_stock: false } };
  });
};
