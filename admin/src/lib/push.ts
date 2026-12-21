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
  if (!pushSupported())
    return { ok: false, message: pick("এই ব্রাউজারে পুশ বিজ্ঞপ্তি চলে না", "Push not supported in this browser") };
  const perm = await Notification.requestPermission();
  if (perm !== "granted")
    return { ok: false, message: pick("বিজ্ঞপ্তির অনুমতি দেওয়া হয়নি", "Notification permission denied") };
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const keyRes = await api("/api/admin/push/public-key");
  const publicKey = keyRes?.data?.publicKey;
  if (!publicKey) return { ok: false, message: pick("পুশ চাবি পাওয়া যায়নি", "No push key") };
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  await api("/api/admin/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON() }) });
  try { localStorage.setItem("firoza-push-enabled", "1"); } catch {}
  return { ok: true, message: pick("✅ পুশ চালু হয়েছে — ওয়েবসাইট বন্ধ থাকলেও অর্ডার/রিমাইন্ডার/মজুদের বিজ্ঞপ্তি আসবে", "✅ Push enabled — order/reminder/stock notifications will arrive even when the website is closed") };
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
  if (!pushSupported()) return false;
  const wasEnabled = (() => { try { return localStorage.getItem("firoza-push-enabled") === "1"; } catch { return false; } })();
  if (Notification.permission !== "granted" && !wasEnabled) return false;
  if (Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.register("/sw.js");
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
