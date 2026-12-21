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
