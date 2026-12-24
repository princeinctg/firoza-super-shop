import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// King 2026-12-24: "Notification allow dilam abr done kno click korbo? 1 bar korle hoie na??"
describe("notification Allow auto-done, no extra Done tap", () => {
  it("all panels: no Done button, granted auto-closes gate", () => {
    for (const panel of ["client", "guest", "admin", "operator"]) {
      const b = read(`${panel}/src/components/NotificationPermissionBanner.tsx`);
      expect(b).not.toContain(">Done<");
      expect(b).not.toContain("justOn");
      expect(b).toContain("if (granted) return null;");
      expect(b).toContain("setGranted(true)"); // allow success closes immediately
      expect(b).toContain("sendBrowserTestNotification"); // auto test, no extra tap
      expect(b).toContain("Open Settings"); // deny guidance only
      expect(b).toContain("Camera / Photos"); // optional, gate closes without them
    }
  });
});
