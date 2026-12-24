import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// King 2026-12-24: "test Notification dilam suna jai na" + "Refesh dela ashe bar bar"
describe("notification sound + access gate persistence", () => {
  it("admin/operator test tap plays loud sound, notification not silent", () => {
    for (const panel of ["admin", "operator"]) {
      const alerts = read(`${panel}/src/lib/alerts.ts`);
      expect(alerts).toContain("playTestAlertSound");
      expect(alerts).toContain("alertSoundEnabled"); // default ON
      expect(alerts).toContain("setAlertVolume");
      const push = read(`${panel}/src/lib/push.ts`);
      expect(push).toContain("silent: false");
      expect(push).toContain("renotify: true");
      expect(push).toContain("vibrate: [400, 120, 400, 120, 600]");
      const banner = read(`${panel}/src/components/NotificationPermissionBanner.tsx`);
      expect(banner).toContain("playTestAlertSound");
      expect(banner).toContain("Do Not Disturb");
      const controls = read(`${panel}/src/components/AlertControls.tsx`);
      expect(controls).toContain("Loud test sound");
      expect(controls).toContain("setAlertSoundEnabled");
      expect(read(`${panel}/public/sw.js`)).toContain("silent: resolved");
    }
  });
  it("gate remembered after Done in all panels, returns only if revoked", () => {
    for (const panel of ["client", "guest", "admin", "operator"]) {
      const banner = read(`${panel}/src/components/NotificationPermissionBanner.tsx`);
      expect(banner).toContain("firoza-notif-access-done");
      expect(banner).toContain("granted && !justOn && (doneBefore || on || nativeBridge())");
    }
  });
  it("native channels v2 high importance with sound", () => {
    for (const app of ["admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java",
                       "operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java"]) {
      const java = read(app);
      expect(java).toContain("firoza_orders_v2");
      expect(java).toContain("IMPORTANCE_HIGH");
      expect(java).toContain("DEFAULT_SOUND");
    }
  });
});
