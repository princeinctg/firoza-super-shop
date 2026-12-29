import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { voiceForCategory, buildFcmMessage } from "../src/fcm";

// King 2026-12-28 20:27: "order dile & cancel korle 2 ta sound eksathe
// baje kno" — web alarm + native tray + FCM eksathe bajto, cancel-eo
// new-order repeat alarm + "নতুন অর্ডার" voice bajto. One event = one sound.
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("double notification sound fix", () => {
  it("FCM voice only for the real event", () => {
    expect(voiceForCategory("orders", "new-order")).toBe("নতুন অর্ডার এসেছে");
    expect(voiceForCategory("orders", "order-cancelled")).toBe("অর্ডার বাতিল হয়েছে");
    expect(voiceForCategory("orders", "order-status")).toBe("");
    expect(voiceForCategory("admin", "operator-activity")).toBe("");
  });
  it("silent resolve push carries silent flag and no voice", () => {
    const m: any = buildFcmMessage("tok", {
      title: "t", body: "b", category: "orders", type: "order-cancelled",
      alarmState: "cancelled", silent: true, tag: "new-order:1",
    });
    expect(m.message.data.silent).toBe("1");
    expect(m.message.data.voice).toBeUndefined();
    expect(m.message.android.priority).toBe("NORMAL");
  });
  for (const panel of ["admin", "operator"]) {
    it(`${panel} web: one sound arbiter + silent tray + cancel no repeat`, () => {
      const alerts = read(`${panel}/src/lib/alerts.ts`);
      expect(alerts).toContain("claimEventSound");
      expect(alerts).toContain("silent: true");
      expect(alerts).not.toContain("bridge.showNotification(title");
      const shell = read(`${panel}/src/components/Shell.tsx`);
      expect(shell).toContain("claimEventSound");
      expect(shell).toContain('n.type.includes("cancel")');
      expect(shell).toContain("stopOrderAlarm()");
    });
  }
  for (const [mob, pkg] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
    it(`${pkg} native: FCM foreground/silent dedupe, cancel not insistent`, () => {
      const fcm = read(`${mob}/native/src/com/firoza/supershop/${pkg}/FirozaMessagingService.java`);
      expect(fcm).toContain("claimSound");
      expect(fcm).toContain("firoza_silent_v1");
      expect(fcm).toContain("appForeground");
      const svc = read(`${mob}/native/src/com/firoza/supershop/${pkg}/AlertService.java`);
      expect(svc).toContain("অর্ডার বাতিল হয়েছে");
      expect(svc).not.toContain('if (channel.contains("order") || channel.contains("security"))');
    });
  }
});

import { isHarmlessClientAbort, formatDhakaTime, reportBug } from "../src/bug-alerts";
describe("scheduler EPIPE bug email fix", () => {
  it("EPIPE/client abort is harmless, real failure is not", () => {
    expect(isHarmlessClientAbort("Reminder scheduler fail", "write EPIPE")).toBe(true);
    expect(isHarmlessClientAbort("scheduler fail", "ECONNRESET")).toBe(true);
    expect(isHarmlessClientAbort("Reminder scheduler fail", "MongoServerError: connection timed out")).toBe(false);
  });
  it("reportBug sends no alert for EPIPE", async () => {
    const r = await reportBug({ source: "cron", kind: "scheduler", message: "Reminder scheduler fail", detail: "write EPIPE" });
    expect(r.created).toBe(false);
  });
  it("bug time is Asia/Dhaka DD-MM-YY, not UTC ISO", () => {
    // 2026-12-28T14:18Z = 28-12-26 08:18 PM Dhaka (King screenshot)
    expect(formatDhakaTime(new Date("2026-12-28T14:18:00Z"))).toBe("28-12-26, 08:18 PM (Dhaka)");
  });
});

describe("pleasant order/cancel sounds (King: pa pu pa pu like kore na)", () => {
  it("web default order = Royal Alert, cancel = Soft Descending + voice", () => {
    for (const panel of ["admin", "operator"]) {
      const alerts = read(`${panel}/src/lib/alerts.ts`);
      expect(alerts).toContain("Royal Alert");
      expect(alerts).toContain("440.0, 554.37, 659.25, 880.0");
      expect(alerts).not.toContain("i % 2 === 0 ? 1175 : 1568");
      expect(alerts).toContain("playCancelSound");
      expect(alerts).toContain("Soft Descending");
      expect(read(`${panel}/src/components/Shell.tsx`)).toContain("playCancelSound()");
    }
  });
  it("native order/cancel channels use bundled pleasant sounds", async () => {
    const { channelForCategory } = await import("../src/fcm");
    expect(channelForCategory("orders", "new-order")).toBe("firoza_order_v6");
    expect(channelForCategory("orders", "order-cancelled")).toBe("firoza_cancel_v1");
    for (const [mob, pkg] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
      const fcm = read(`${mob}/native/src/com/firoza/supershop/${pkg}/FirozaMessagingService.java`);
      expect(fcm).toContain("/raw/order_sound");
      expect(fcm).toContain("/raw/cancel_sound");
    }
  });
});
