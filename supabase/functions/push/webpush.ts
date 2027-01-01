// Web Push (RFC 8291 encryption, RFC 8292 VAPID) with the built-in WebCrypto only.
export type Sub = { endpoint: string; p256dh: string; auth: string };
export type Keys = { publicKey: string; privateKey: string };
const enc = new TextEncoder();
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts: (Uint8Array | string | number[])[]) => {
  const all = parts.map((p) => typeof p === "string" ? enc.encode(p) : Uint8Array.from(p));
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  all.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};
const P256 = { name: "ECDH", namedCurve: "P-256" };
async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Only the browsers' own push services: the server must never call an address a visitor made up. */
export function allowedEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && url.length <= 1000 && /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}

export async function vapidKeys(): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { publicKey: b64u(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), privateKey: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)) };
}

export async function encryptPush(sub: Sub, text: string): Promise<Uint8Array> {
  const theirs = unb64u(sub.p256dh);
  const theirKey = await crypto.subtle.importKey("raw", theirs, P256, false, []);
  const pair = await crypto.subtle.generateKey(P256, true, ["deriveBits"]);
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, pair.privateKey, 256));
  const ikm = await hkdf(unb64u(sub.auth), shared, join("WebPush: info\0", theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, ikm, join("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, ikm, join("Content-Encoding: nonce\0"), 12);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(text, [2])));
  return join(salt, [0, 0, 16, 0, ours.length], ours, cipher);
}

export async function vapidHeader(endpoint: string, keys: Keys, now = Date.now()) {
  const part = (o: unknown) => b64u(enc.encode(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://nearby-shop-agent.pages.dev" })}`;
  const key = await crypto.subtle.importKey("jwk", JSON.parse(keys.privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(body)));
  return `vapid t=${body}.${b64u(sig)}, k=${keys.publicKey}`;
}

/** Returns the push service's status code, or 0 when it could not be reached. */
export async function sendPush(sub: Sub, keys: Keys, message: unknown): Promise<number> {
  if (!allowedEndpoint(sub.endpoint)) return 410;
  try {
    const res = await fetch(sub.endpoint, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000),
      headers: { TTL: "86400", Urgency: "high", "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm", Authorization: await vapidHeader(sub.endpoint, keys) },
      body: await encryptPush(sub, JSON.stringify(message)),
    });
    return res.status;
  } catch (e) { console.error("push", String(e)); return 0; }
}
