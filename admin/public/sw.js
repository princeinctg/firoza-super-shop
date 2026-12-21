// Firoza Admin service worker — Web Push order/reminder/stock alerts.
// Shows notification with system sound + vibration even when site is closed.
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { title: "Firoza Super Shop", body: e.data ? e.data.text() : "" }; }
  const title = data.title || "🔔 Firoza Super Shop";
  e.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    tag: data.tag || "firoza-alert",
    renotify: true,
    requireInteraction: true,
    vibrate: [500, 150, 500, 150, 800, 150, 800],
    silent: false,
    actions: [
      { action: "open", title: "অর্ডার দেখুন" },
      { action: "dismiss", title: "পরে" },
    ],
    data: { url: data.url || "/orders" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  if (e.action === "dismiss") return;
  const url = (e.notification.data && e.notification.data.url) || "/orders";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } }
    return clients.openWindow(url);
  }));
});

// PWA installability: network-first fetch handler (push handlers above stay).
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(fetch(e.request).catch(() => Response.error()));
});
