// Firebase Cloud Messaging HTTP v1 sender (King: order alert must arrive
// with the admin/operator app closed). Credentials come ONLY from the
// server environment — FIREBASE_SERVICE_ACCOUNT_JSON (raw JSON or base64)
// set in Vercel by the owner. Without it this module reports
// not-configured and sends nothing; it never fakes delivery.
import { loadJose } from "./jose";
import { DeviceToken, User } from "./models";
import { maskPayloadForOperator } from "./pii";

export interface NativePushPayload {
  title: string; body: string; url?: string; tag?: string;
  category?: string; orderNumber?: string; image?: string;
  type?: string; alarmState?: "ringing" | "accepted" | "cancelled"; silent?: boolean;
}

interface ServiceAccount { project_id?: string; client_email?: string; private_key?: string }

export function parseServiceAccount(raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FCM_SERVICE_ACCOUNT_JSON || ""): ServiceAccount | null {
  const v = String(raw || "").trim();
  if (!v) return null;
  try {
    const json = v.startsWith("{") ? v : Buffer.from(v, "base64").toString("utf8");
    const parsed = JSON.parse(json);
    if (!parsed?.client_email || !parsed?.private_key) return null;
    return parsed;
  } catch { return null; }
}

export const fcmConfigured = () => {
  const sa = parseServiceAccount();
  return !!(sa && (process.env.FIREBASE_PROJECT_ID || sa.project_id));
};

// Must match the Android category channels created in AlertService /
// MainActivity (King 2026-12-28 category alada). A channel_id that does
// not exist on the phone makes Android drop/default the push silently.
// Audit 2027-01-01 canonical mapping (server + web + SW + native must
// agree): type wins over category, because legacy rows filed assigned
// orders under "tasks" (reminder voice!) and returns under "support".
//   new-order / order-assigned -> Royal firoza_order_v6 + নতুন অর্ডার
//   cancel                     -> Soft firoza_cancel_v1 + অর্ডার বাতিল
//   return                     -> info channel + রিটার্ন voice
//   payment / delivery / support / order-status / review -> info, no voice
//   reminder / stock / security unchanged. Royal is explicit-type only:
//   a no-type "orders" payload (customer order-placed/status) is info.
export const channelForCategory = (category = "orders", type = "") => {
  const c = String(category || "").toLowerCase();
  const t = String(type || "").toLowerCase();
  if (t.includes("cancel") || c === "cancellations" || c === "cancel") return "firoza_cancel_v1";
  if (t === "new-order" || t === "order-assigned") return "firoza_order_v6";
  if (t.includes("return") || c === "returns" || c === "return") return "firoza_info_v4";
  if (t.includes("payment") || t.includes("refund") || c === "payments" || c === "payment") return "firoza_info_v4";
  if (c === "security" || c === "system" || t.includes("bug")) return "firoza_security_v4";
  if (c === "stock" || c === "products" || t.includes("stock")) return "firoza_stock_v4";
  if (c === "reminder" || c === "tasks" || t.includes("reminder")) return "firoza_reminder_v4";
  return "firoza_info_v4";
};
export const voiceForCategory = (category = "orders", type = "") => {
  const c = String(category || "").toLowerCase();
  const t = String(type || "").toLowerCase();
  if (t.includes("cancel") || c === "cancellations" || c === "cancel") return "অর্ডার বাতিল হয়েছে";
  if (t === "new-order" || t === "order-assigned") return "নতুন অর্ডার এসেছে";
  if (t.includes("return") || c === "returns" || c === "return")
    return t.includes("received") || t.includes("returned") ? "পণ্য ফেরত পাওয়া গেছে" : "রিটার্নের অনুরোধ এসেছে";
  if (t.includes("payment") || t.includes("refund") || c === "payments" || c === "payment") return "";
  if (c === "reminder" || c === "tasks" || c === "stock" || c === "products" || t.includes("reminder") || t.includes("stock")) return "পণ্য যুক্ত করতে হবে";
  if (c === "system" || t.includes("bug")) return "সিস্টেমে সমস্যা হয়েছে";
  if (c === "security") return "ক্রিমিনাল পাওয়া গেছে";
  return "";
};

export function buildFcmMessage(token: string, payload: NativePushPayload) {
  const category = payload.category || "orders";
  // DATA-only high-priority message (King 2026-12-28): with a notification
  // payload Android displays it itself when the app is background/killed
  // and onMessageReceived never runs, so the Bangla category voice and
  // insistent alarm would be lost. Data-only wakes FirozaMessagingService
  // in every app state; it builds the notification on the category
  // channel (channelForCategory ids) with sound+vibration+voice.
  return {
    message: {
      token,
      data: {
        title: payload.title,
        body: payload.body,
        category,
        channel: channelForCategory(category, payload.type || ""),
        url: payload.url || "/orders",
        tag: payload.tag || "firoza-alert",
        ...(payload.image ? { image: payload.image } : {}),
        ...(payload.orderNumber ? { orderNumber: payload.orderNumber } : {}),
        ...(payload.type ? { type: payload.type } : {}),
        ...(payload.alarmState ? { alarmState: payload.alarmState } : {}),
        ...(payload.silent ? { silent: "1" } : {}),
        ...(!payload.silent && voiceForCategory(category, payload.type) ? { voice: voiceForCategory(category, payload.type) } : {}),
      },
      android: {
        priority: payload.silent ? "NORMAL" : "HIGH",
        ttl: "3600s",
        collapse_key: (payload.tag || "firoza-alert").slice(0, 64),
      },
    },
  };
}

let cachedToken: { value: string; expiresAt: number } | null = null;
async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const { SignJWT, importPKCS8 } = await loadJose();
  const key = await importPKCS8(String(sa.private_key).replace(/\\n/g, "\n"), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(String(sa.client_email)).setSubject(String(sa.client_email))
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now).setExpirationTime(now + 3600).sign(key);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
    signal: AbortSignal.timeout(10_000),
  });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw new Error(`FCM OAuth failed (${r.status})`);
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in || 3600) * 1000) };
  return cachedToken.value;
}

const categoryAllowed = (device: any, category: string) =>
  device.enabled !== false &&
  (!Array.isArray(device.categories) || device.categories.length === 0 || device.categories.includes(category));

async function sendToDevices(devices: any[], payload: NativePushPayload) {
  const sa = parseServiceAccount();
  const projectId = process.env.FIREBASE_PROJECT_ID || sa?.project_id || "";
  if (!sa || !projectId)
    return { configured: false, sent: 0, failed: 0, devices: devices.length };
  const category = payload.category || "orders";
  const targets = devices.filter(d => categoryAllowed(d, category));
  if (!targets.length) return { configured: true, sent: 0, failed: 0, devices: 0 };
  let bearer = "";
  try { bearer = await accessToken(sa); }
  catch { return { configured: true, sent: 0, failed: targets.length, devices: targets.length }; }
  let sent = 0, failed = 0;
  await Promise.allSettled(targets.map(async (d) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
          body: JSON.stringify(buildFcmMessage(d.token, payload)),
          signal: AbortSignal.timeout(10_000),
        });
        if (r.ok) { sent++; return; }
        const data: any = await r.json().catch(() => ({}));
        const status = String(data?.error?.status || "");
        // Dead/unregistered token: remove it so it is never retried forever.
        if (r.status === 404 || status === "UNREGISTERED" || status === "INVALID_ARGUMENT") {
          await DeviceToken.deleteOne({ _id: d._id }).catch(() => {});
          failed++; return;
        }
        if (r.status !== 429 && r.status < 500) { failed++; return; }
      } catch { /* transient network error: retry below */ }
      if (attempt < 2) await new Promise(res => setTimeout(res, 500 * (attempt + 1)));
    }
    failed++;
  }));
  return { configured: true, sent, failed, devices: targets.length };
}

export async function sendFcmToUsers(userIds: string[], payload: NativePushPayload) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { configured: fcmConfigured(), sent: 0, failed: 0, devices: 0 };
  const devices: any[] = await DeviceToken.find({ user: { $in: ids }, enabled: true });
  const roleOf = new Map((await User.find({ _id: { $in: ids } }).select("_id role").lean())
    .map((u: any) => [String(u._id), u.role]));
  const opDevices = devices.filter(d => roleOf.get(String(d.user)) === "operator");
  const otherDevices = devices.filter(d => roleOf.get(String(d.user)) !== "operator");
  const [a, b] = await Promise.all([
    sendToDevices(otherDevices, payload),
    sendToDevices(opDevices, maskPayloadForOperator(payload)),
  ]);
  return { configured: a.configured || b.configured, sent: a.sent + b.sent,
    failed: a.failed + b.failed, devices: a.devices + b.devices };
}

export async function sendFcmToRoles(roles: string[], payload: NativePushPayload) {
  const users: any[] = await User.find({ role: { $in: roles }, isBlocked: { $ne: true } }).select("_id").lean();
  return sendFcmToUsers(users.map(u => String(u._id)), payload);
}
