// King: fully automatic PWA update — no popup, no manual refresh.
// New Vercel/Render deployment -> background download -> activate ->
// safe auto-reload. Checkout/payment/cart/active typing is never
// interrupted; reload is deferred until safe. Login/cart live in
// localStorage and are never touched here.
let started = false;
let pendingReload = false;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;
let reloading = false;
let baseline = "";

function assetSignature(html: string): string {
  const urls = new Set<string>();
  const re = /\/_next\/static\/[^"'\\\s<>]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) urls.add(m[0].split("?")[0]);
  return Array.from(urls).sort().join("|");
}
export function pwaUpdateSafe(): boolean {
  const path = location.pathname.toLowerCase();
  if (/(^|\/)(checkout|payment|pay|cart|profile|security)(\/|$)/.test(path)) return false; // profile/security: TOTP setup — switching to Authenticator app and back must never reload
  if (document.querySelector("[data-pwa-update-block]")) return false;
  try { if (sessionStorage.getItem("firoza-transaction-active")) return false; } catch {}
  const el = document.activeElement as HTMLElement | null;
  if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
    const v = (el as HTMLInputElement).value;
    if (v && String(v).trim()) return false;
  }
  return true;
}
function reloadOnce(): boolean {
  if (reloading) return true;
  try {
    const last = Number(sessionStorage.getItem("firoza-pwa-reloaded-at") || 0);
    if (Date.now() - last < 15000) return false; // loop guard: retry later
    sessionStorage.setItem("firoza-pwa-reloaded-at", String(Date.now()));
  } catch {}
  reloading = true;
  location.reload();
  return true;
}
function scheduleReload() {
  pendingReload = true;
  if (reloadTimer) return; // one deferral loop only
  const tick = () => {
    reloadTimer = null;
    if (!pendingReload) return;
    if (pwaUpdateSafe() && reloadOnce()) { pendingReload = false; return; }
    reloadTimer = setTimeout(tick, 5000); // unsafe (checkout/typing) or loop-guarded
  };
  tick();
}
async function checkDeployment() {
  if (!navigator.onLine) return;
  try {
    const r = await fetch("/", { cache: "no-store", credentials: "same-origin", headers: { "x-firoza-update-check": "1" } });
    if (!r.ok) return;
    const sig = assetSignature(await r.text());
    if (!sig) return;
    // Baseline comes from the first fetched home page, NOT from the landing
    // page DOM: a deep link/refresh on /orders or /checkout has different
    // chunks than "/", which used to look like a new deployment and reload
    // the page about every minute.
    if (!baseline) { baseline = sig; return; }
    if (sig !== baseline) { baseline = sig; scheduleReload(); }
  } catch {}
}
export function initPwaAutoUpdate() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (!("serviceWorker" in navigator)) { checkDeployment(); setInterval(checkDeployment, 60000); return; }
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) { hadController = true; return; } // first install
    scheduleReload();
  });
  navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then((reg) => {
      const check = () => { reg.update().catch(() => {}); checkDeployment(); };
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) {
            w.postMessage({ type: "SKIP_WAITING" });
            scheduleReload();
          }
        });
      });
      if (reg.waiting && navigator.serviceWorker.controller) {
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
        scheduleReload();
      }
      check();
      setInterval(check, 60000);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
      window.addEventListener("online", check);
      window.addEventListener("focus", check);
    })
    .catch(() => { checkDeployment(); setInterval(checkDeployment, 60000); });
}
