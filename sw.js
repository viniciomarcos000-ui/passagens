/* Avisos do app: chegam mesmo com o app fechado. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Passagens", {
    body: d.body || "Tem novidade no preço das passagens.",
    icon: "icon-192.png", badge: "icon-192.png", tag: d.tag || "passagem", renotify: true,
    vibrate: [200, 100, 200], data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const l = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of l) if ("focus" in c) return c.focus();
    return self.clients.openWindow("./");
  })());
});
