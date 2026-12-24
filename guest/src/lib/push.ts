// Guest notifications: no account, so no server Web Push subscription.
// Permission + in-app polling shows local notifications while the guest
// PWA/app is alive. King 2026-12-24: mandatory access in installed app.
export function nativeBridge(): any {
  return typeof window !== "undefined" ? (window as any).FirozaNative : null;
}
export function isStandaloneApp(): boolean {
  try {
    return !!nativeBridge()
      || window.matchMedia?.("(display-mode: standalone)").matches
      || (window.navigator as any).standalone === true;
  } catch { return false; }
}
export function notificationGranted(): boolean {
  const bridge = nativeBridge();
  if (bridge) {
    try { return JSON.parse(bridge.getPermissionStatus?.() || "{}").notifications === true; }
    catch { return false; }
  }
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}
export function notificationDenied(): boolean {
  if (nativeBridge()) return false;
  return typeof Notification !== "undefined" && Notification.permission === "denied";
}
export function requestNativePermission() {
  try { nativeBridge()?.requestNotificationPermission?.(); } catch {}
}
export function openNativeNotificationSettings() {
  try { nativeBridge()?.openNotificationSettings?.(); } catch {}
}
export function showNativeNotification(title: string, body = "", url = "/orders", category = "orders"): boolean {
  try {
    const bridge = nativeBridge();
    if (bridge?.showNotification) { bridge.showNotification(title, body, url, category); return true; }
  } catch {}
  return false;
}
export function setAppBadge(count: number) {
  try {
    const nav: any = navigator;
    if (count > 0) nav.setAppBadge?.(count); else nav.clearAppBadge?.();
  } catch {}
}

// ---- King 2026-12-24: browser notification diagnosis -------------------
// Why "Allow" seemed to do nothing in a browser: (1) permission was
// already Denied, so the browser shows NO prompt again; (2) permission
// was granted but the push subscription failed (e.g. not logged in on
// this origin -> 401) and the banner vanished anyway; (3) in-app
// browsers (Messenger/Facebook/Instagram WebView) have no Web Push.
export type NotifReason = "denied" | "unsupported" | "inapp" | "login" | "server";
export function isInAppBrowser(): boolean {
  try { return /FBAN|FBAV|FB_IAB|Instagram|Messenger|MicroMessenger|Line\/|; wv\)/i.test(navigator.userAgent || ""); }
  catch { return false; }
}
export const NOTIF_DENIED_STEPS =
  "Notifications are blocked for this site. Chrome: tap ⋮ (top right) → Settings → Site settings → Notifications → tap this site → Allow. Edge: ⋯ → Settings → Site permissions → Notifications → Allow. Then come back and tap Allow notifications.";
export const NOTIF_INAPP_MSG =
  "This in-app browser cannot show notifications. Open this site in Chrome, or use the Firoza app.";
export const NOTIF_LOGIN_MSG =
  "Please log in first on this browser, then tap Allow notifications again.";
export async function sendBrowserTestNotification(): Promise<boolean> {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    const reg = await navigator.serviceWorker?.getRegistration("/");
    if (reg) { await reg.showNotification("✅ Notifications on", { body: "Firoza Super Shop test notification", icon: "/pwa-icon/192", badge: "/pwa-icon/192", tag: "firoza-test" }); return true; }
    new Notification("✅ Notifications on", { body: "Firoza Super Shop test notification" });
    return true;
  } catch { return false; }
}
function notifErrorReason(e: any): NotifReason {
  const s = String(e?.message || e || "");
  return /401|403|login/i.test(s) ? "login" : "server";
}

export async function enableGuestNotifications(): Promise<{ ok: boolean; denied?: boolean; reason?: NotifReason; message?: string }> {
  if (nativeBridge()) {
    requestNativePermission();
    return { ok: notificationGranted() };
  }
  if (typeof Notification === "undefined" || !("serviceWorker" in navigator))
    return { ok: false, reason: isInAppBrowser() ? "inapp" : "unsupported",
      message: isInAppBrowser() ? NOTIF_INAPP_MSG : "This browser cannot show notifications. Please use Chrome, or the Firoza app." };
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted")
      return { ok: false, denied: perm === "denied", reason: "denied",
        message: perm === "denied" ? NOTIF_DENIED_STEPS : "Please tap Allow in the browser permission box." };
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => null);
    return { ok: true, message: "✅ Notifications on" };
  } catch {
    return { ok: false, reason: "server", message: "Notifications could not be turned on. Please tap Allow again." };
  }
}

export function requestCameraPermission() { try { nativeBridge()?.requestCameraPermission?.(); } catch {} }
export function openAppSettings() { try { nativeBridge()?.openAppSettings?.(); } catch {} }
export function permissionStatus(): any {
  try { return JSON.parse(nativeBridge()?.getPermissionStatus?.() || "{}"); } catch { return {}; }
}
export function requestLocationPermission() { try { nativeBridge()?.requestLocationPermission?.(); } catch {} }
