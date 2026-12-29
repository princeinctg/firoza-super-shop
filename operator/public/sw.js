// King: fully automatic PWA update (v4). Versioned caches, old cache
// cleanup, network-first HTML (never stale), hashed assets cache-first,
// offline fallback. Push handlers below are preserved per panel.
const PWA_VERSION = "firoza-operator-pwa-v8";
const PAGE_CACHE = PWA_VERSION + "-pages";
const ASSET_CACHE = PWA_VERSION + "-assets";
self.addEventListener("message", (e) => { if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting(); });
// Firoza Operator service worker — Web Push order/reminder/stock alerts.
// Shows notification with system sound + vibration even when site is closed.
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    try {
      const c = await caches.open(PAGE_CACHE);
      await Promise.allSettled(["/manifest.webmanifest", "/pwa-icon/192", "/pwa-icon/512"].map((u) => c.add(u)));
    } catch {}
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => (k.startsWith("firoza-operator-") || k.startsWith("firoza-pwa-")) && !k.startsWith(PWA_VERSION)).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.enable(); } catch {} }
    await self.clients.claim();
  })());
});

self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { title: "Firoza Super Shop", body: e.data ? e.data.text() : "" }; }
  if (!data || typeof data !== "object") data = {};
  const title = data.title || "Firoza Super Shop";
  // King: another staff member accepted/cancelled -> replace the ringing
  // notification silently (same tag) and tell open panels to stop alarm.
  const resolved = data.alarmState === "accepted" || data.alarmState === "cancelled" || data.silent === true;
  e.waitUntil((async () => {
    if (resolved) {
      const list = await clients.matchAll({ type: "window", includeUncontrolled: true });
      list.forEach((c) => { try { c.postMessage({ type: "firoza-order-resolved", orderNumber: data.orderNumber || "", alarmState: data.alarmState || "" }); } catch {} });
    }
    return self.registration.showNotification(title, {
    body: data.body || "",
    tag: data.tag || "firoza-alert",
    renotify: !resolved,
    requireInteraction: !resolved,
    vibrate: resolved ? [] : [500, 150, 500, 150, 800, 150, 800],
    silent: resolved,
    icon: "/pwa-icon/192", badge: "/pwa-icon/192",
    actions: [
      { action: "open", title: "অর্ডার দেখুন" },
      { action: "dismiss", title: "পরে" },
    ],
    data: { url: data.url || "/orders" },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // King: notification click korle alarm off — open panel ke bolo bajna bondho.
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) =>
    list.forEach((c) => { try { c.postMessage({ type: "firoza-stop-alarm" }); } catch {} })));
  if (e.action === "dismiss") return;
  // Only same-origin paths from the push payload; never navigate off-site.
  let url = "/orders";
  try {
    const u = new URL((e.notification.data && e.notification.data.url) || "/orders", self.location.origin);
    if (u.origin === self.location.origin) url = u.pathname + u.search + u.hash;
  } catch {}
  e.waitUntil((async () => {
    const list = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of list) {
      if ("focus" in c) {
        try { await c.navigate(url); } catch { return clients.openWindow(url); }
        return c.focus();
      }
    }
    return clients.openWindow(url);
  })());
});
// If the push service rotates the subscription, re-subscribe with the same
// key; the app re-syncs the new endpoint to the server on next open
// (ensurePushSubscription / ensureCustomerPush).
self.addEventListener("pushsubscriptionchange", (e) => {
  const key = e.oldSubscription && e.oldSubscription.options && e.oldSubscription.options.applicationServerKey;
  if (!key || e.newSubscription) return;
  e.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => {}));
});

// PWA installability: network-first fetch handler (push handlers above stay).
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    // King: product pics (MongoDB, our API) cached on device — repeat views
    // load instantly instead of re-downloading every pic.
    if (url.pathname.startsWith("/api/images/") && req.destination === "image") {
      e.respondWith((async () => {
        const c = await caches.open(ASSET_CACHE);
        const hit = await c.match(req);
        const net = fetch(req).then((res) => { if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => hit);
        return hit || net;
      })());
    }
    return;
  }
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/sw.js" || url.pathname === "/manifest.webmanifest") return;
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const preload = e.preloadResponse ? await e.preloadResponse : null;
        const res = preload || await fetch(req, { cache: "no-store" });
        // Cache only the home shell for offline fallback — never cache
        // authenticated/checkout/admin page HTML on the device.
        if (res && res.ok && !res.redirected && url.pathname === "/") { const c = await caches.open(PAGE_CACHE); c.put(req, res.clone()).catch(() => {}); }
        return res;
      } catch {
        const c = await caches.open(PAGE_CACHE);
        return (url.pathname === "/" ? await c.match(req) : null) || (await c.match("/")) || new Response(
          "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
          "<body style='font-family:sans-serif;text-align:center;padding:48px 20px;background:linear-gradient(135deg,#6d28d9,#ec4899);color:#fff;min-height:100vh;margin:0'>" +
          "<h1><svg width=\"34\" height=\"34\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#7c3aed\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"vertical-align:-6px\"><path d=\"M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z\"/><path d=\"M3 6h18\"/><path d=\"M16 10a4 4 0 0 1-8 0\"/></svg> Firoza Super Shop</h1><p>ইন্টারনেট নেই — সংযোগ ফিরলেই আবার চেষ্টা করুন।<br>No internet — please reconnect and try again.</p></body>",
          { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
    })());
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith((async () => {
      const c = await caches.open(ASSET_CACHE);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res && res.ok) c.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }
  if (req.destination === "image" || req.destination === "font" || req.destination === "style" || req.destination === "script") {
    e.respondWith((async () => {
      const c = await caches.open(ASSET_CACHE);
      const hit = await c.match(req);
      const net = fetch(req).then((res) => { if (res && res.ok) c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => hit);
      return hit || net;
    })());
  }
});
