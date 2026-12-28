import { Notification, User } from "./models";
import { sendPushToUsers } from "./push";
import { sendFcmToUsers } from "./fcm";

export type StaffRole = "admin" | "manager" | "operator";
export interface StaffNotificationInput {
  title: string; message: string; type: string; category?: string;
  link?: string; roles?: StaffRole[]; userIds?: string[];
  dedupeKey?: string; actor?: any; order?: any; meta?: any; push?: boolean;
}

/** One DB row per staff event. Recipient scope is explicit: roles and/or
 * specific users. Legacy audience=admin rows remain readable by staff
 * (adminOnly still hides security rows from operators). Push goes only to
 * resolved recipient accounts, never every subscription. */
export async function notifyStaff(input: StaffNotificationInput) {
  const roles = [...new Set(input.roles || ["admin", "manager", "operator"])] as StaffRole[];
  const userIds = [...new Set((input.userIds || []).filter(Boolean).map(String))];
  const audience = roles.length === 1 && roles[0] === "operator" ? "operator" : "admin";
  const doc: any = {
    audience, recipientRoles: roles, recipientUsers: userIds,
    title: input.title.slice(0, 300), message: input.message.slice(0, 2000),
    type: input.type, category: input.category || "admin",
    link: input.link || "/orders", publishAt: new Date(),
    adminOnly: roles.length > 0 && !roles.includes("operator"),
    actor: input.actor?._id || (typeof input.actor === "string" ? input.actor : undefined),
    actorRole: input.actor?.role, meta: input.meta,
    ...(input.order ? { order: input.order._id || input.order, orderNumber: input.order.orderNumber } : {}),
    ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
  };
  let created = true;
  if (input.dedupeKey) {
    const r: any = await Notification.updateOne(
      { dedupeKey: input.dedupeKey }, { $setOnInsert: doc }, { upsert: true });
    created = !!(r.upsertedCount || r.upsertedId);
  } else await Notification.create(doc);
  if (!created || input.push === false) return { created, recipients: 0 };
  const roleUsers: any[] = roles.length
    ? await User.find({ role: { $in: roles }, isBlocked: { $ne: true } }).select("_id notificationPreferences").lean() : [];
  const explicit: any[] = userIds.length
    ? await User.find({ _id: { $in: userIds }, isBlocked: { $ne: true } }).select("_id notificationPreferences").lean() : [];
  const byId = new Map([...roleUsers, ...explicit].map(u => [String(u._id), u]));
  const category = doc.category;
  const recipients = [...byId.values()]
    .filter(u => category === "security" || u.notificationPreferences?.[category] !== false)
    .map(u => String(u._id));
  if (recipients.length) {
    const payload = { title: doc.title, body: doc.message, url: doc.link,
      tag: (input.dedupeKey || `firoza-${input.type}`).slice(0, 64),
      category, orderNumber: doc.orderNumber, type: input.type,
      ...(input.type === "new-order" ? { alarmState: "ringing" as const } : {}) };
    const pushResults = await Promise.allSettled([sendPushToUsers(recipients, payload), sendFcmToUsers(recipients, payload)]);
    const pushFailed = pushResults.find(r => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (pushFailed && input.type !== "bug-alert" && input.type !== "bug-recovered") {
      const { reportBug } = await import("./bug-alerts");
      void reportBug({ source: "server", kind: "provider",
        message: "Push notification pathano fail", detail: String(pushFailed.reason?.message || pushFailed.reason || "") });
    }
  }
  return { created, recipients: recipients.length };
}

export const orderSummary = (o: any) => {
  const items = (o.items || []).map((i: any) => `${i.name} ×${i.quantity}`).join(", ");
  const customer = o.address?.fullName || o.guestName || o.user?.name || "Customer";
  return { customer, items, text: `${o.orderNumber} • ${customer} • ${items} • ৳${o.total}` };
};
