// Shows notifications, also when the app is closed.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { }
  e.waitUntil(self.registration.showNotification(d.title || "NearShop", { body: d.body || "", icon: "icon-192.png", badge: "icon-192.png", data: { url: d.url || "shops.html" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin);
  // Only ever open our own pages.
  if (url.origin === self.location.origin) e.waitUntil(self.clients.openWindow(url.href));
});
