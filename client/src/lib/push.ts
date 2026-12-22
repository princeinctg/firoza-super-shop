// Customer notifications: native APK = FCM device token via bridge;
// browser/PWA = Web Push subscription. Permission is asked only from an
// explicit tap (banner/button), never repeatedly after an answer.
import { api } from "./api";

export function nativeBridge(): any {
  return typeof window !== "undefined" ? (window as any).FirozaNative : null;
}
export async function registerNativeDevice(categories = ["orders", "delivery", "offers", "mega", "products"]): Promise<boolean> {
  const bridge = nativeBridge();
  if (!bridge?.getFcmToken) return false;
  try {
    const token = String(bridge.getFcmToken() || "");
    if (!token) return false;
    await api("/api/notifications/devices", { method: "POST", body: JSON.stringify({
      token, platform: "android", app: String(bridge.getAppRole?.() || "customer"),
      deviceName: String(bridge.getDeviceName?.() || ""), categories }) });
    return true;
  } catch { return false; }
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
export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
export async function enableCustomerPush(): Promise<{ ok: boolean; denied?: boolean }> {
  if (nativeBridge()) {
    requestNativePermission();
    return { ok: await registerNativeDevice() };
  }
  if (!pushSupported()) return { ok: false };
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return { ok: false, denied: perm === "denied" };
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  const keyRes = await api("/api/notifications/push/public-key");
  const publicKey = keyRes?.data?.publicKey;
  if (!publicKey) return { ok: false };
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  await api("/api/notifications/push/subscribe", { method: "POST",
    body: JSON.stringify({ subscription: sub.toJSON(), categories: ["orders", "delivery", "offers", "mega", "products"] }) });
  try { localStorage.setItem("firoza-push-enabled", "1"); } catch {}
  return { ok: true };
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
