// The install description for one shop's app: its name, and an address range of its own.
const SUPABASE = "https://unutlhynrdfcuoucndeu.supabase.co";
const PUBLIC_KEY = "sb_publishable_pg2Y5JVy9jrUuRmigUTRxw_GwY5iTlD";

export async function onRequestGet({ params }) {
  const slug = String(params.slug).replace(/[^\w-]/g, "").slice(0, 40);
  let name = "NearShop";
  try {
    const r = await fetch(`${SUPABASE}/functions/v1/chat`, { method: "POST", headers: { "content-type": "application/json", apikey: PUBLIC_KEY }, body: JSON.stringify({ action: "info", slug }) });
    if (r.ok) name = (await r.json()).name || name;
  } catch { }
  const home = `/s/${slug}/`;
  return new Response(JSON.stringify({ name, short_name: name.slice(0, 24), id: home, start_url: home, scope: home, display: "standalone", background_color: "#f4f6f4", theme_color: "#146c43",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }] }),
    { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
