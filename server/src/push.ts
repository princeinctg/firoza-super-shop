// Web Push for admin: order / reminder / stock alerts OUTSIDE the website.
// King: alarm only inside website, outside not heard. A browser tab cannot
// ring when closed — Web Push is the real route: phone shows a notification
// with system sound + vibration even when the admin site is closed.
// VAPID keys are generated once and stored in the Setting doc (no env needed).
import { createECDH } from "node:crypto";
import { Setting, PushSubscription, User } from "./models";
import { sendWhatsApp } from "./whatsapp-agent";
import { maskPayloadForOperator } from "./pii";
import { sendFcmToRoles, fcmConfigured } from "./fcm";
import { loadEsm } from "./esm";
// web-push v4 is ESM-only; require() crashes on Vercel (ERR_REQUIRE_ESM),
// so load it lazily. Callers below are all async and already try/catch.
const loadWebPush = () => loadEsm<any>("web-push");

let vapid: { publicKey: string; privateKey: string } | null = null;

// King 2026-12-31 01:26: GET /api/admin/push/public-key returned 503 and
// spammed a Bug alert. That route only needs the public key, but it used
// to load the ESM-only web-push bundle (and call setVapidDetails) first —
// any bundle/key problem turned a harmless key read into a 503. VAPID
// keys are plain P-256 ECDH keys: generate/validate them with node:crypto
// and load web-push only when actually sending. Missing VAPID env is NOT
// an error: keys are generated once and stored in the Setting doc.
const b64urlLen = (s: string) => {
  try { return Buffer.from(s, "base64url").length; } catch { return 0; }
};
export const validVapidPair = (pub?: string, priv?: string) =>
  !!pub && !!priv && b64urlLen(pub.trim()) === 65 && b64urlLen(priv.trim()) === 32;

export function generateVapidKeysLocal() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const priv = ecdh.getPrivateKey();
  const padded = priv.length === 32 ? priv : Buffer.concat([Buffer.alloc(32 - priv.length), priv]);
  return {
    publicKey: ecdh.getPublicKey(null, "uncompressed").toString("base64url"),
    privateKey: padded.toString("base64url"),
  };
}

export async function getVapid() {
  if (vapid) return vapid;
  const envPub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (validVapidPair(envPub, envPriv)) {
    vapid = { publicKey: envPub, privateKey: envPriv };
    return vapid;
  }
  // Env missing/partial/invalid: fall through to DB keys, never 503 for that.
  let doc: any = await Setting.findOne({ key: "webpush" });
  if (!validVapidPair(doc?.vapidPublicKey, doc?.vapidPrivateKey)) {
    const keys = generateVapidKeysLocal();
    doc = await Setting.findOneAndUpdate(
      { key: "webpush" },
      { $set: { vapidPublicKey: keys.publicKey, vapidPrivateKey: keys.privateKey } },
      { upsert: true, new: true },
    );
  }
  vapid = { publicKey: String(doc.vapidPublicKey).trim(), privateKey: String(doc.vapidPrivateKey).trim() };
  return vapid;
}

/** Load web-push + set VAPID details — send path only, never key reads. */
async function webPushReady() {
  const v = await getVapid();
  const wp = await loadWebPush();
  // eslint-disable-next-line no-unsafe-optional-chaining -- pre-existing, notification logic out of audit scope
  (wp.setVapidDetails || wp.default?.setVapidDetails)
    .call(wp, "mailto:admin@firoza.shop", v.publicKey, v.privateKey);
  return wp;
}

export interface PushPayload { title: string; body: string; url?: string; tag?: string; category?: string; orderNumber?: string; image?: string; type?: string; alarmState?: "ringing" | "accepted" | "cancelled"; silent?: boolean }

/**
 * Send to subscribed staff devices. Dead subscriptions are removed.
 * adminOnly: only admin/manager devices — security alerts ABOUT an
 * operator must never push to that operator's own subscribed device.
 */
export async function sendAdminPush(payload: PushPayload, opts: { adminOnly?: boolean } = {}): Promise<{ sent: number; failed: number; subscriptions: number }> {
  try {
    const wp = await webPushReady();
    // Staff only: customer subscriptions now share this collection and must
    // never receive admin/operator alerts. Category opt-outs are honoured.
    const roles = opts.adminOnly ? ["admin", "manager"] : ["admin", "manager", "operator"];
    const staff: any[] = await User.find({ role: { $in: roles }, isBlocked: { $ne: true } })
      .select("_id role notificationPreferences").lean();
    const allowed = new Map(staff.map(a => [String(a._id), a]));
    const category = payload.category || "orders";
    let subs: any[] = (await PushSubscription.find({ user: { $in: [...allowed.keys()] } }))
      .filter(sub => categoryAllowed(sub, category)
        && (category === "security" || allowed.get(String(sub.user))?.notificationPreferences?.[category] !== false));
    let sent = 0, failed = 0;
    await Promise.allSettled(subs.map(async (s) => {
      try {
        await (wp.sendNotification || wp.default.sendNotification).call(wp, 
          { endpoint: s.endpoint, keys: s.keys },
          JSON.stringify({ ...(allowed.get(String(s.user))?.role === "operator" ? maskPayloadForOperator(payload) : payload), url: payload.url || "/orders" }),
          { TTL: 3600, urgency: "high", topic: (payload.tag || "firoza-alert").slice(0, 32) },
        );
        sent++;
      } catch (e: any) {
        failed++;
        if (e?.statusCode === 404 || e?.statusCode === 410)
          await PushSubscription.deleteOne({ _id: s._id }).catch(() => {});
      }
    }));
    return { sent, failed, subscriptions: subs.length };
  } catch {
    return { sent: 0, failed: 0, subscriptions: 0 };
  }
}

const categoryAllowed = (sub: any, category: string) =>
  sub.enabled !== false &&
  (!Array.isArray(sub.categories) || sub.categories.length === 0 || sub.categories.includes(category));

/** Web Push to specific accounts (customer order updates + staff alerts). */
export async function sendPushToUsers(userIds: string[], payload: PushPayload) {
  try {
    const wp = await webPushReady();
    const ids = new Set(userIds.filter(Boolean));
    const category = payload.category || "orders";
    const subs: any[] = (await PushSubscription.find({ user: { $in: [...ids] } }))
      .filter(sub => categoryAllowed(sub, category));
    const roleOf = new Map((await User.find({ _id: { $in: [...ids] } }).select("_id role").lean())
      .map((u: any) => [String(u._id), u.role]));
    let sent = 0, failed = 0;
    await Promise.allSettled(subs.map(async (sub) => {
      try {
        await (wp.sendNotification || wp.default.sendNotification).call(wp, 
          { endpoint: sub.endpoint, keys: sub.keys },
          JSON.stringify({ ...(roleOf.get(String(sub.user)) === "operator" ? maskPayloadForOperator(payload) : payload), url: payload.url || "/orders" }),
          { TTL: 3600, urgency: "high", topic: (payload.tag || "firoza-alert").slice(0, 32) },
        );
        sent++;
      } catch (e: any) {
        failed++;
        if (e?.statusCode === 404 || e?.statusCode === 410)
          await PushSubscription.deleteOne({ _id: sub._id }).catch(() => {});
      }
    }));
    return { sent, failed, subscriptions: subs.length };
  } catch { return { sent: 0, failed: 0, subscriptions: 0 }; }
}

export type WhatsAppAlertType = "order" | "reminder" | "stock-out" | "low-stock" | "cancelled";

/**
 * WhatsApp alert to owner for order / reminder / stock (King).
 * Real auto-send ONLY via Meta WhatsApp Cloud API (WHATSAPP_TOKEN +
 * WHATSAPP_PHONE_NUMBER_ID). wa.me links cannot auto-send — they only open
 * WhatsApp with prefilled text for a human to press send. Honest status.
 */
export async function whatsappOwnerAlert(
  type: WhatsAppAlertType, title: string, body: string,
): Promise<{ whatsapp: "sent" | "not-configured" | "failed"; whatsappLink: string }> {
  const owner = (process.env.OWNER_WHATSAPP_NUMBER || "").replace(/[^\d]/g, "");
  const icon = type === "order" ? "🔔" : type === "stock-out" ? "🔴" : type === "low-stock" ? "🟠" : type === "cancelled" ? "❌" : "⏰";
  const msg = `${icon} Firoza Super Shop — ${title}\n${body}\nAdmin: https://firoza-super-shop.vercel.app`;
  let whatsapp: "sent" | "not-configured" | "failed" = "not-configured";
  if (owner && process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)
    whatsapp = (await sendWhatsApp(owner, msg).catch(() => false)) ? "sent" : "failed";
  return { whatsapp, whatsappLink: owner ? `https://wa.me/${owner}?text=${encodeURIComponent(msg)}` : "" };
}

/** Web Push + native FCM + WhatsApp together for staff alerts. FCM is the
 *  closed/terminated-app route; without owner Firebase credentials it
 *  honestly reports configured:false and sends nothing. */
export async function alertAdminEverywhere(type: WhatsAppAlertType, title: string, body: string, url = "/orders") {
  const category = type === "order" ? "orders" : type === "cancelled" ? "cancellations" : type === "reminder" ? "reminder" : type === "stock-out" || type === "low-stock" ? "stock" : "admin";
  // Explicit push type so channel/voice mapping never guesses from the
  // category alone (Royal only for a real new order, Soft for cancel).
  const pushType = type === "order" ? "new-order" : type === "cancelled" ? "order-cancelled" : type;
  const [push, fcm, wa] = await Promise.allSettled([
    sendAdminPush({ title, body, url, tag: `firoza-${type}`, category, type: pushType }),
    sendFcmToRoles(["admin", "manager", "operator"], { title, body, url, tag: `firoza-${type}`, category, type: pushType }),
    whatsappOwnerAlert(type, title, body),
  ]);
  return {
    push: push.status === "fulfilled" ? push.value : { sent: 0, failed: 0, subscriptions: 0 },
    fcm: fcm.status === "fulfilled" ? fcm.value : { configured: fcmConfigured(), sent: 0, failed: 0, devices: 0 },
    whatsapp: wa.status === "fulfilled" ? wa.value.whatsapp : "failed" as const,
  };
}
