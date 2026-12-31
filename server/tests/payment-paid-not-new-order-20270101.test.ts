import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildFcmMessage, channelForCategory, voiceForCategory } from "../src/fcm";

const read = (p: string) => readFileSync(new URL(p, `file://${process.cwd()}/tests/`), "utf8");

// King 2027-01-01: Admin-e purono order Paid select korle "new order
// asche" notification/voice bajto. Payment update != new order, Admin
// + Operator duita panel-ei. Sudhu real new/assigned order Royal alarm.
describe("payment Paid is not a new order (Admin + Operator)", () => {
  it("FCM: payment-paid info channel, no new-order voice", () => {
    expect(channelForCategory("payments", "payment-paid")).toBe("firoza_info_v4");
    expect(voiceForCategory("payments", "payment-paid")).toBe("");
    const msg: any = buildFcmMessage("tok", {
      title: "💰 পেমেন্ট পাওয়া গেছে / Payment received", body: "x",
      category: "payments", type: "payment-paid", tag: "staff-payment:1:Paid:100",
    });
    expect(msg.message.data.channel).toBe("firoza_info_v4");
    expect(msg.message.data.voice).toBeUndefined();
  });
  it("FCM: real new/assigned order keeps Royal order channel + voice", () => {
    expect(channelForCategory("orders", "new-order")).toBe("firoza_order_v6");
    expect(channelForCategory("orders", "order-assigned")).toBe("firoza_order_v6");
    expect(voiceForCategory("orders", "new-order")).toBe("নতুন অর্ডার এসেছে");
    expect(channelForCategory("orders", "order-cancelled")).toBe("firoza_cancel_v1");
  });
  it.each(["admin", "operator"])("web %s: non-new order toast is not 'new order arrived'", (panel) => {
    const shell = read(`../../${panel}/src/components/Shell.tsx`);
    expect(shell).toContain('isNewOrder ? "🛒 " + t("notif.newOrderArrived") : n.title');
    expect(shell).toContain('isNewOrder ? "🛒 " + t("notif.newOrderBrowser") : n.title');
  });
  it.each([
    ["admin-mobile", "admin"], ["operator-mobile", "operator"],
  ])("native %s: payment never maps to order channel", (app, pkg) => {
    for (const f of ["AlertService.java", "FirozaMessagingService.java", "MainActivity.java"]) {
      const src = read(`../../${app}/native/src/com/firoza/supershop/${pkg}/${f}`);
      // Payment explicitly maps to the info channel + no voice;
      // Royal is reserved for explicit new/assigned order types.
      expect(src, f).toContain('c.equals("payments")) return "firoza_info_v4"');
      expect(src, f).toContain('t.equals("new-order")');
      expect(src, f).toContain('t.equals("order-assigned")');
    }
  });
});
