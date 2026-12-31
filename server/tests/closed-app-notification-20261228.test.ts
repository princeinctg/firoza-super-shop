import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { channelForCategory, voiceForCategory, buildFcmMessage } from "../src/fcm";

// King 2026-12-28: "App open rakle notification ashe, emne ashe na" +
// Messenger/Facebook background notification kivabe hoi (FCM push).
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("closed-app notification hardening + FCM readiness", () => {
  it("FCM channel ids match Android category channels", () => {
    expect(channelForCategory("orders", "new-order")).toBe("firoza_order_v6");
    expect(channelForCategory("orders")).toBe("firoza_info_v4"); // no-type customer update != Royal
    expect(channelForCategory("reminder")).toBe("firoza_reminder_v4");
    expect(channelForCategory("stock")).toBe("firoza_stock_v4");
    expect(channelForCategory("security")).toBe("firoza_security_v4");
    expect(channelForCategory("system")).toBe("firoza_security_v4"); // bug alert loud channel
  });
  it("FCM message carries category voice + high priority", () => {
    const m: any = buildFcmMessage("tok", { title: "t", body: "b", category: "reminder" });
    expect(m.message.data.voice).toBe("পণ্য যুক্ত করতে হবে");
    expect(m.message.android.priority).toBe("HIGH");
    expect(m.message.notification).toBeUndefined(); // data-only: service builds it + voice
    expect(m.message.data.channel).toBe("firoza_reminder_v4");
    expect(m.message.data.title).toBe("t");
    expect(voiceForCategory("security")).toBe("ক্রিমিনাল পাওয়া গেছে");
  });
  for (const [mob, pkg] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
    const base = `${mob}/native/src/com/firoza/supershop/${pkg}`;
    it(`${pkg}: watchdog job + swipe restart + heartbeat + battery`, () => {
      const svc = read(`${base}/AlertService.java`);
      expect(svc).toContain("scheduleWatchdog");
      expect(svc).toContain("onTaskRemoved");
      expect(svc).toContain("app_foreground_at");
      expect(svc).toContain("batteryUnrestricted");
      expect(svc).toContain("পণ্য যুক্ত করতে হবে");
      expect(read(`${base}/PollJobService.java`)).toContain("pollOnce");
      expect(read(`${base}/RestartReceiver.java`)).toContain("AlertService.start");
      expect(read(`${base}/MainActivity.java`)).toContain("foregroundHeartbeat");
      expect(read(`${base}/MainActivity.java`)).toContain("openBatterySettings");
      const manifest = read(`${mob}/native/AndroidManifest.xml`);
      expect(manifest).toContain("PollJobService");
      expect(manifest).toContain("REQUEST_IGNORE_BATTERY_OPTIMIZATIONS");
      expect(read(`${mob}/native/build-apk.sh`)).toContain("--version-name 3.11");
      const fcmSvc = read(`${base}/FirozaMessagingService.java`);
      expect(fcmSvc).toContain("onNewToken");
      expect(fcmSvc).toContain("onMessageReceived");
      expect(manifest).toContain("FirozaMessagingService");
      expect(manifest).toContain("com.google.firebase.MESSAGING_EVENT");
      expect(read(`${mob}/native/build-apk.sh`)).toContain("fcm-android-deps");
    });
    it(`${pkg}: web battery guidance in Notification settings`, () => {
      const panel = pkg;
      expect(read(`${panel}/src/components/AlertControls.tsx`)).toContain("Battery Unrestricted");
      expect(read(`${panel}/src/lib/push.ts`)).toContain("openNativeBatterySettings");
    });
  }
  it("Firebase setup doc is honest: FCM missing assets named", () => {
    const doc = read("FIREBASE-SETUP.md");
    expect(doc).toContain("Firebase Cloud Messaging");
    expect(doc).toContain("google-services.json");
    expect(doc).toContain("FIREBASE_SERVICE_ACCOUNT_JSON");
    expect(doc).toContain("console.firebase.google.com");
  });
});
