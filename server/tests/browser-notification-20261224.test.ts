import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// King 2026-12-24: "Browser e notification on kora jai na kno"
describe("browser notification on/off diagnosis", () => {
  it("all panels explain denied / in-app / login instead of silent fail", () => {
    for (const panel of ["client", "guest", "admin", "operator"]) {
      const push = read(`${panel}/src/lib/push.ts`);
      expect(push).toContain("NOTIF_DENIED_STEPS");
      expect(push).toContain("Site settings → Notifications");
      expect(push).toContain("NOTIF_INAPP_MSG");
      expect(push).toContain("Open this site in Chrome");
      expect(push).toContain("sendBrowserTestNotification");
      expect(push).toContain("✅ Notifications on");
      const banner = read(`${panel}/src/components/NotificationPermissionBanner.tsx`);
      expect(banner).toContain("Send test notification");
      expect(banner).toContain("justOn");
      // granted permission alone must not hide the banner in a browser:
      // the subscription has to be saved first
      expect(banner).toContain("doneBefore || on"); // King: Done dile refresh-e gate ar na
    }
  });
  it("customer/admin/operator map 401 to log-in-first message", () => {
    for (const panel of ["client", "admin", "operator"]) {
      const push = read(`${panel}/src/lib/push.ts`);
      expect(push).toContain("NOTIF_LOGIN_MSG");
      expect(push).toContain("Please log in first on this browser");
    }
  });
  it("service workers keep push handler + scope root", () => {
    for (const panel of ["client", "guest", "admin", "operator"]) {
      expect(read(`${panel}/public/sw.js`)).toContain('addEventListener("push"');
    }
  });
});
