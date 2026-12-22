// Firoza PWA service worker — makes the panel installable as an app.
// Network-first so prices/stock/orders are never stale; offline shows a
// friendly message instead of a browser error.
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).catch(() =>
      e.request.mode === "navigate"
        ? new Response(
            "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
            "<body style='font-family:sans-serif;text-align:center;padding:48px 20px;background:linear-gradient(135deg,#6d28d9,#ec4899);color:#fff;min-height:100vh;margin:0'>" +
            "<h1>🛍️ Firoza Super Shop</h1><p>ইন্টারনেট নেই — সংযোগ ফিরলেই আবার চেষ্টা করুন।<br>No internet — please reconnect and try again.</p></body>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } })
        : Response.error()
    )
  );
});

// Web Push: order/offer alerts with sound+vibration, click deep-links.
self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { title: "Firoza Super Shop", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(data.title || "🔔 Firoza Super Shop", {
    body: data.body || "", tag: data.tag || "firoza-alert", renotify: true,
    vibrate: [300, 120, 300], silent: false,
    icon: "/icon-192.png", badge: "/icon-192.png",
    data: { url: data.url || "/orders" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/orders";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } }
    return clients.openWindow(url);
  }));
});
