// Web Push subscription for admin (order alarm outside the website).
import { api, pick } from "./api";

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
    const token = String(bridge.getFcmToken() || "");
    if (!token) return false;
    await api("/api/notifications/devices", { method: "POST", body: JSON.stringify({
      token, platform: "android", app: String(bridge.getAppRole?.() || ""),
      deviceName: String(bridge.getDeviceName?.() || ""), categories }) });
    return true;
  } catch { return false; }
}
export function requestNativePermission() {
  try { nativeBridge()?.requestNotificationPermission?.(); } catch {}
}
export function openNativeNotificationSettings() {
  try { nativeBridge()?.openNotificationSettings?.(); } catch {}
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
export async function enablePush(): Promise<{ ok: boolean; message: string }> {
  if (nativeBridge()) {
    requestNativePermission();
    const registered = await registerNativeDevice();
    return registered
      ? { ok: true, message: pick("অ্যাপ বিজ্ঞপ্তি চালু — অ্যাপ বন্ধ থাকলেও অর্ডার আসবে", "App notifications on — orders arrive even when the app is closed") }
      : { ok: false, message: pick("অনুমতি দেওয়া হয়েছে; Firebase চালু হলেই বন্ধ অ্যাপেও বিজ্ঞপ্তি আসবে", "Permission requested; closed-app alerts start once Firebase is configured") };
  }
  if (!pushSupported())
    return { ok: false, message: pick("এই ব্রাউজারে পুশ বিজ্ঞপ্তি চলে না", "Push not supported in this browser") };
  const perm = await Notification.requestPermission();
  if (perm !== "granted")
    return { ok: false, message: pick("বিজ্ঞপ্তির অনুমতি দেওয়া হয়নি", "Notification permission denied") };
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  const keyRes = await api("/api/admin/push/public-key");
  const publicKey = keyRes?.data?.publicKey;
  if (!publicKey) return { ok: false, message: pick("পুশ চাবি পাওয়া যায়নি", "No push key") };
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  await api("/api/admin/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON() }) });
  try { localStorage.setItem("firoza-push-enabled", "1"); } catch {}
  return { ok: true, message: pick("পুশ চালু হয়েছে — ওয়েবসাইট বন্ধ থাকলেও অর্ডার/রিমাইন্ডার/মজুদের বিজ্ঞপ্তি আসবে", "Push enabled — order/reminder/stock notifications will arrive even when the website is closed") };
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
  if (nativeBridge()) return registerNativeDevice();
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
