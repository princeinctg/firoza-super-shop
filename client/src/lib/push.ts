// Customer notifications: native APK = FCM device token via bridge;
// browser/PWA = Web Push subscription. Permission is asked only from an
// explicit tap (banner/button), never repeatedly after an answer.
import { api } from "./api";

export function nativeBridge(): any {
  return typeof window !== "undefined" ? (window as any).FirozaNative : null;
}
export async function registerNativeDevice(categories = ["orders", "delivery", "payments", "returns", "cancellations", "support", "offers", "mega", "products"]): Promise<boolean> {
  const bridge = nativeBridge();
  if (!bridge?.getFcmToken) return false;
  try {
    let token = String(bridge.getFcmToken() || "");
    for (let i = 0; !token && i < 6; i++) {
      await new Promise(r => setTimeout(r, 2000));
      token = String(bridge.getFcmToken() || "");
    }
    if (!token) return false;
    await api("/api/notifications/devices", { method: "POST", body: JSON.stringify({
      token, platform: "android", app: String(bridge.getAppRole?.() || "customer"),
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
export function requestNativePermission() { try { nativeBridge()?.requestNotificationPermission?.(); } catch {} }
export function openNativeNotificationSettings() { try { nativeBridge()?.openNotificationSettings?.(); } catch {} }

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64); const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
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
  "Notifications are off for this site. Tap the icon beside the web address above → Permissions → Notifications → Allow, then tap Allow notifications below.";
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

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
export async function enableCustomerPush(): Promise<{ ok: boolean; denied?: boolean; reason?: NotifReason; message?: string }> {
  if (nativeBridge()) {
    requestNativePermission();
    return { ok: await registerNativeDevice() };
  }
  if (!pushSupported())
    return { ok: false, reason: isInAppBrowser() ? "inapp" : "unsupported",
      message: isInAppBrowser() ? NOTIF_INAPP_MSG : "This browser cannot show notifications. Please use Chrome, or the Firoza app." };
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted")
      return { ok: false, denied: perm === "denied", reason: "denied",
        message: perm === "denied" ? NOTIF_DENIED_STEPS : "Please tap Allow in the browser permission box." };
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    await navigator.serviceWorker.ready;
    const keyRes = await api("/api/notifications/push/public-key");
    const publicKey = keyRes?.data?.publicKey;
    if (!publicKey) return { ok: false, reason: "server", message: "Notification server is not ready. Please try again in a minute." };
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    await api("/api/notifications/push/subscribe", { method: "POST",
      body: JSON.stringify({ subscription: sub.toJSON(), categories: ["orders", "delivery", "payments", "returns", "cancellations", "support", "offers", "mega", "products"] }) });
    try { localStorage.setItem("firoza-push-enabled", "1"); } catch {}
    return { ok: true, message: "✅ Notifications on" };
  } catch (e: any) {
    const reason = notifErrorReason(e);
    return { ok: false, reason, message: reason === "login" ? NOTIF_LOGIN_MSG : "Notifications could not be turned on. Check internet, then tap Allow again." };
  }
}
export async function ensureCustomerPush(): Promise<boolean> {
  if (nativeBridge()) return registerNativeDevice();
  if (!pushSupported() || Notification.permission !== "granted") return false;
  try { return (await enableCustomerPush()).ok; } catch { return false; }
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
