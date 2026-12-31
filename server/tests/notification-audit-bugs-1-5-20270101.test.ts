import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildFcmMessage, channelForCategory, voiceForCategory } from "../src/fcm";

// Audit bugs 1-5 (2027-01-01), local only. Canonical mapping:
// new/assigned=Royal+নতুন অর্ডার, cancel=Soft+অর্ডার বাতিল,
// return=info+return voice, payment/delivery/support=info/no voice,
// reminder/stock/security unchanged.
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("bug1+2+3: FCM channel/voice mapping", () => {
  it.each([
    // [category, type, channel, voice]
    ["payments", "payment-paid", "firoza_info_v4", ""],
    ["tasks", "order-assigned", "firoza_order_v6", "নতুন অর্ডার এসেছে"], // bug2 legacy category
    ["orders", "order-assigned", "firoza_order_v6", "নতুন অর্ডার এসেছে"],
    ["orders", "new-order", "firoza_order_v6", "নতুন অর্ডার এসেছে"],
    ["delivery", "order-status", "firoza_info_v4", ""],
    ["delivery", "", "firoza_info_v4", ""],
    ["support", "complaint", "firoza_info_v4", ""],
    ["support", "review-reply", "firoza_info_v4", ""],
    ["orders", "order-placed", "firoza_info_v4", ""],
    ["orders", "", "firoza_info_v4", ""],
    ["cancellations", "order-cancelled", "firoza_cancel_v1", "অর্ডার বাতিল হয়েছে"],
    ["orders", "order-cancelled", "firoza_cancel_v1", "অর্ডার বাতিল হয়েছে"],
    ["returns", "return", "firoza_info_v4", "রিটার্নের অনুরোধ এসেছে"],
    ["support", "return", "firoza_info_v4", "রিটার্নের অনুরোধ এসেছে"], // legacy category
    ["returns", "return-received", "firoza_info_v4", "পণ্য ফেরত পাওয়া গেছে"],
    ["reminder", "reminder", "firoza_reminder_v4", "পণ্য যুক্ত করতে হবে"],
    ["stock", "stock-out", "firoza_stock_v4", "পণ্য যুক্ত করতে হবে"],
    ["security", "security", "firoza_security_v4", "ক্রিমিনাল পাওয়া গেছে"],
    ["system", "bug-alert", "firoza_security_v4", "সিস্টেমে সমস্যা হয়েছে"],
  ])("%s/%s -> %s voice %j", (category, type, channel, voice) => {
    expect(channelForCategory(category, type)).toBe(channel);
    expect(voiceForCategory(category, type)).toBe(voice);
    const m: any = buildFcmMessage("tok", { title: "t", body: "b", category, type });
    expect(m.message.data.channel).toBe(channel);
    expect(m.message.data.voice).toBe(voice || undefined);
  });
});

describe("bug2+3+4: server producers use separate categories + explicit types", () => {
  const app = read("server/src/app.ts");
  it("assigned order is orders, not tasks/reminder", () => {
    expect(app).toContain('type: "order-assigned", category: "orders"');
    expect(app).not.toContain('type: "order-assigned", category: "tasks"');
  });
  it("cancel/return/payment producers are separate categories", () => {
    expect(app).toContain('type: "order-cancelled", category: "cancellations"');
    expect(app).toContain('type: "return", category: "returns"');
    expect(app).toContain('category: "payments",\n      type: "order-refund"');
    expect(app).toContain('type: payType, category: "payments"');
    expect(app).toContain('type: "order-placed"');
    expect(app).toContain('category: "support", type: "review-reply"');
  });
  it("returns/cancellations are real categories end-to-end", () => {
    expect(read("server/src/models.ts")).toContain('"payments", "returns", "cancellations"');
    expect(app).toContain('"payments", "returns", "cancellations", "stock", "support", "reminder"');
  });
  it("customer push registration includes payment/return/cancel/support", () => {
    const push = read("client/src/lib/push.ts");
    expect(push).toContain('"payments", "returns", "cancellations", "support"');
    const bell = read("client/src/components/NotificationBell.tsx");
    expect(bell).toContain('"payments", "returns", "cancellations", "support"');
  });
});

describe("bug4: web payment/return/cancel separate categories, toggle + test", () => {
  for (const panel of ["admin", "operator"]) {
    it(`${panel}: categories, meta, sounds, Shell routing`, () => {
      const alerts = read(`${panel}/src/lib/alerts.ts`);
      expect(alerts).toContain('["order", "payment", "return", "cancel", "reminder", "stock", "security", "bug", "info"]');
      expect(alerts).toContain('voiceBn: "রিটার্নের অনুরোধ এসেছে"');
      expect(alerts).toContain("playPaymentSound");
      expect(alerts).toContain("playReturnSound");
      expect(alerts).toContain('notifPref("cancel", "sound")');
      expect(alerts).toContain('cat === "return") playReturnSound(true)');
      expect(alerts).toContain('cat === "cancel") playCancelSound(true)');
      expect(alerts).toContain('cat === "payment") playPaymentSound()');
      const cats = read(`${panel}/src/components/NotificationCategories.tsx`);
      expect(cats).toContain("NOTIF_CATEGORIES.map"); // toggle + test per category
      expect(cats).toContain("রিটার্নের অনুরোধ এসেছে");
      const shell = read(`${panel}/src/components/Shell.tsx`);
      expect(shell).toContain('n.category === "payment" || n.category === "return" || n.category === "cancel"');
      expect(shell).toContain("playReturnSound()");
      expect(shell).toContain("playPaymentSound()");
    });
  }
});

describe("bug5: service-worker presentation per category", () => {
  for (const panel of ["admin", "operator"]) {
    it(`${panel} SW: light info, soft cancel, return/payment labels`, () => {
      const sw = read(`${panel}/public/sw.js`);
      expect(sw).toContain("function pushPresentation(data)");
      expect(sw).toContain('vibrate: [150], action: "পেমেন্ট দেখুন"');
      expect(sw).toContain('vibrate: [200, 100, 300], action: "রিটার্ন দেখুন"');
      expect(sw).toContain('vibrate: [200, 100, 200], action: "অর্ডার দেখুন", sticky: false');
      expect(sw).toContain("requireInteraction: !resolved && pres.sticky");
      expect(sw).not.toContain("vibrate: resolved ? [] : [500, 150, 500, 150, 800, 150, 800]");
      expect(sw).not.toContain('{ action: "open", title: "অর্ডার দেখুন" }');
    });
  }
  it("client SW: no heavy default vibration", () => {
    const sw = read("client/public/sw.js");
    expect(sw).toContain("function pushVibrate(data)");
    expect(sw).not.toContain("vibrate: [300, 120, 300]");
  });
});

describe("native: canonical channelFor + voice guard in every app", () => {
  const files = [
    "mobile/native/src/com/firoza/supershop/FirozaMessagingService.java",
    "admin-mobile/native/src/com/firoza/supershop/admin/FirozaMessagingService.java",
    "admin-mobile/native/src/com/firoza/supershop/admin/AlertService.java",
    "admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java",
    "operator-mobile/native/src/com/firoza/supershop/operator/FirozaMessagingService.java",
    "operator-mobile/native/src/com/firoza/supershop/operator/AlertService.java",
    "operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java",
  ];
  it.each(files)("%s", (p) => {
    const s = read(p);
    const assigned = s.indexOf('t.equals("order-assigned")) return "firoza_order_v6"');
    const reminder = s.indexOf('return "firoza_reminder_v4"');
    expect(assigned).toBeGreaterThan(-1);
    expect(assigned).toBeLessThan(reminder); // assigned never falls into reminder
    expect(s).toContain('c.equals("payments")) return "firoza_info_v4"');
    expect(s).toContain('c.equals("returns")) return "firoza_info_v4"');
    expect(s).toContain('c.equals("cancellations")) return "firoza_cancel_v1"');
    expect(s).toContain("voiceFor(");
  });
  it("customer MainActivity bridge: info/cancel, not heavy orders channel", () => {
    const s = read("mobile/native/src/com/firoza/supershop/MainActivity.java");
    expect(s).toContain('"firoza_info_v4", "Shop Notification", new long[]{0, 150}');
    expect(s).toContain('category.equals("cancellations")) channel = "firoza_cancel_v1"');
    expect(s).not.toContain('String channel = "firoza_orders"');
  });
  it("customer FCM no longer maps orders/delivery/payments/support to Royal", () => {
    const s = read("mobile/native/src/com/firoza/supershop/FirozaMessagingService.java");
    expect(s).not.toContain('c.equals("payments") || c.equals("support")) return "firoza_order_v6"');
  });
});
