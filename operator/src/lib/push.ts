// Web Push subscription for admin (order alarm outside the website).
import { api, pick, syncNativeStaffSession } from "./api";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}


// Native APK bridge (King): Android shell exposes permission/settings and,
// once owner Firebase config is added, the FCM token. Web/PWA uses Web Push.
export function nativeBridge(): any {
  return typeof window !== "undefined" ? (window as any).FirozaNative : null;
}
export async function registerNativeDevice(categories?: string[]): Promise<boolean> {
  const bridge = nativeBridge();
  if (!bridge?.getFcmToken) return false;
  try {
    // FCM token fetch is async on first app open; wait for it instead of
    // giving up (King: closed-app push must register without reopening).
    let token = String(bridge.getFcmToken() || "");
    for (let i = 0; !token && i < 6; i++) {
      await new Promise(r => setTimeout(r, 2000));
      token = String(bridge.getFcmToken() || "");
    }
    if (!token) return false;
    await api("/api/notifications/devices", { method: "POST", body: JSON.stringify({
      token, platform: "android", app: String(bridge.getAppRole?.() || ""),
      deviceName: String(bridge.getDeviceName?.() || ""), categories }) });
    return true;
  } catch { return false; }
}
/** Logout: remove this device's FCM token so the next user on this phone
 *  does not receive the previous account's order/security push. */
export async function unregisterNativeDevice(): Promise<void> {
  const bridge = nativeBridge();
  if (!bridge?.getFcmToken) return;
  try {
    const token = String(bridge.getFcmToken() || "");
    if (token) await api("/api/notifications/devices", { method: "DELETE", body: JSON.stringify({ token }) });
  } catch {}
}
export function requestNativePermission() {
  try { nativeBridge()?.requestNotificationPermission?.(); } catch {}
}
export function openNativeNotificationSettings() {
  try { nativeBridge()?.openNotificationSettings?.(); } catch {}
}
export function openNativeBatterySettings() {
  try { nativeBridge()?.openBatterySettings?.(); } catch {}
}
export function nativeAlertStatus(): any {
  try { return JSON.parse(nativeBridge()?.getAlertServiceStatus?.() || "{}"); } catch { return {}; }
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
  // King: test-e sound shona jay na — age silent/vibrate kichui chilo na,
  // Android Chrome foreground notification pray-i silent thake. Ekhon
  // explicit silent:false + vibrate + renotify; page theke loud sound-o
  // bajano hoy test tap-e (playTestAlertSound), karon browser notification
  // sound phone-er channel/DND setting-er upor nirbhor kore.
  try { navigator.vibrate?.([400, 120, 400, 120, 600]); } catch {}
  const bridge = nativeBridge();
  if (bridge?.showNotification) {
    try { bridge.showNotification("🔔 Test notification", "Firoza Super Shop notifications are working.", "/orders", "orders"); return true; } catch {}
  }
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    const opts: any = { body: "Firoza Super Shop test notification — sound test", icon: "/pwa-icon/192", badge: "/pwa-icon/192",
      tag: "firoza-test", silent: false, renotify: true, requireInteraction: true,
      vibrate: [400, 120, 400, 120, 600], timestamp: Date.now() };
    const reg = await navigator.serviceWorker?.getRegistration("/");
    if (reg) { await reg.showNotification("🔔 Test notification", opts); return true; }
    new Notification("🔔 Test notification", opts);
    return true;
  } catch { return false; }
}
function notifErrorReason(e: any): NotifReason {
  const s = String(e?.message || e || "");
  return /401|403|login/i.test(s) ? "login" : "server";
}

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function currentPushSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? await reg.pushManager.getSubscription() : null;
}

/** Register SW, ask permission, subscribe, save on server. Returns status text key. */
export async function enablePush(): Promise<{ ok: boolean; message: string; denied?: boolean; reason?: NotifReason }> {
  if (nativeBridge()) {
    requestNativePermission();
    // Owner fix: permission alone delivered nothing when Android killed
    // the WebView. Sync session + start native background AlertService;
    // FCM registration stays as an extra path once Firebase exists.
    syncNativeStaffSession();
    let started = false;
    try { started = nativeBridge()?.startAlertService?.() === true; } catch {}
    void registerNativeDevice();
    return started && notificationGranted()
      ? { ok: true, message: pick("✅ ব্যাকগ্রাউন্ড বিজ্ঞপ্তি চালু — অ্যাপ বন্ধ/স্ক্রিন অফ থাকলেও অর্ডার আসবে", "✅ Background notifications on — orders arrive even when the app is closed / screen is off") }
      : { ok: false, message: pick("বিজ্ঞপ্তি চালু হয়নি — Allow চাপুন, তারপর আবার লগইন করে এই বাটন চাপুন। Settings-এ Firoza notifications ON আছে কিনা দেখুন।", "Notifications are not on yet — tap Allow, log in again, then tap this button. Check Firoza notifications are ON in phone Settings.") };
  }
  if (!pushSupported())
    return { ok: false, reason: isInAppBrowser() ? "inapp" : "unsupported",
      message: isInAppBrowser() ? NOTIF_INAPP_MSG : pick("এই ব্রাউজারে পুশ বিজ্ঞপ্তি চলে না — Chrome বা অ্যাপ ব্যবহার করুন", "This browser cannot show notifications. Please use Chrome, or the Firoza app.") };
  let perm: NotificationPermission;
  try { perm = await Notification.requestPermission(); }
  catch { return { ok: false, reason: "server", message: "Notifications could not be turned on. Please tap Allow again." }; }
  if (perm !== "granted")
    return { ok: false, denied: perm === "denied", reason: "denied",
      message: perm === "denied" ? NOTIF_DENIED_STEPS : pick("ব্রাউজারের বাক্সে Allow চাপুন", "Please tap Allow in the browser permission box.") };
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    await navigator.serviceWorker.ready;
    const keyRes = await api("/api/admin/push/public-key");
    const publicKey = keyRes?.data?.publicKey;
    if (!publicKey) return { ok: false, reason: "server", message: pick("পুশ চাবি পাওয়া যায়নি — এক মিনিট পরে আবার চেষ্টা করুন", "Notification server is not ready. Please try again in a minute.") };
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    await api("/api/admin/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON() }) });
    try { localStorage.setItem("firoza-push-enabled", "1"); } catch {}
    return { ok: true, message: pick("✅ পুশ চালু হয়েছে — ওয়েবসাইট বন্ধ থাকলেও অর্ডার/রিমাইন্ডার/মজুদের বিজ্ঞপ্তি আসবে", "✅ Notifications on — order/reminder/stock notifications will arrive even when the website is closed") };
  } catch (e: any) {
    const reason = notifErrorReason(e);
    return { ok: false, reason, message: reason === "login" ? NOTIF_LOGIN_MSG : "Notifications could not be turned on. Check internet, then tap Allow again." };
  }
}

export async function disablePush(): Promise<void> {
  const sub = await currentPushSubscription();
  if (sub) {
    await api("/api/admin/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  try { localStorage.removeItem("firoza-push-enabled"); } catch {}
}

/** On load: if permission already granted (or push was enabled before),
 *  silently ensure SW + subscription exist and are synced to the server.
 *  This is what keeps screen-off order notifications working. */
export async function ensurePushSubscription(): Promise<boolean> {
  if (nativeBridge()) {
    syncNativeStaffSession();
    let started = false;
    try { started = nativeBridge()?.startAlertService?.() === true; } catch {}
    void registerNativeDevice();
    return started && notificationGranted();
  }
  if (!pushSupported()) return false;
  const wasEnabled = (() => { try { return localStorage.getItem("firoza-push-enabled") === "1"; } catch { return false; } })();
  if (Notification.permission !== "granted" && !wasEnabled) return false;
  if (Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  const keyRes = await api("/api/admin/push/public-key");
  const publicKey = keyRes?.data?.publicKey;
  if (!publicKey) return false;
  let sub = await reg.pushManager.getSubscription();
  // Re-subscribe if the existing subscription uses a different VAPID key.
  const existingKey = sub?.options?.applicationServerKey
    ? btoa(Array.from(new Uint8Array(sub.options.applicationServerKey as ArrayBuffer), b => String.fromCharCode(b)).join(""))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    : "";
  if (sub && existingKey && existingKey !== publicKey) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  await api("/api/admin/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON() }) });
  try { localStorage.setItem("firoza-push-enabled", "1"); } catch {}
  return true;
}

export function requestCameraPermission() { try { nativeBridge()?.requestCameraPermission?.(); } catch {} }
export function requestLocationPermission() { try { nativeBridge()?.requestLocationPermission?.(); } catch {} }
export function openAppSettings() { try { nativeBridge()?.openAppSettings?.(); } catch {} }
export function permissionStatus(): any {
  try { return JSON.parse(nativeBridge()?.getPermissionStatus?.() || "{}"); } catch { return {}; }
}

// ---- King 2026-12-24: mandatory app notification access ------------------
// APK WebView has no Web Push and no FCM token until owner Firebase is
// added, so permission alone delivered nothing. The native shell now
// shows real Android notifications from in-app polling while the app
// process is alive; Web Push covers browser/PWA; FCM covers closed app
// once Firebase is configured.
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
  if (nativeBridge()) return false; // native status has no denied flag; gate keeps asking
  return typeof Notification !== "undefined" && Notification.permission === "denied";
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
