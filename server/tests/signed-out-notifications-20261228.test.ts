import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-28 18:49: "sign out kora notification dekhai" — Customer
// website signed OUT still showed Notifications (34). Sign-out = no
// bell, no badge, no list, no toast. Logged-in feed unchanged.
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("signed-out notifications hidden (King 2026-12-28)", () => {
  const bell = read("client/src/components/NotificationBell.tsx");
  it("customer bell never fetches the public/guest feed", () => {
    expect(bell).not.toContain("/api/notifications/public");
    expect(bell).not.toContain("guestState");
    expect(bell).toContain("signed-out-no-notifications");
  });
  it("signed out: poll clears and bell renders nothing", () => {
    expect(bell).toContain("if (!token()) { clearSignedOut(); return; }");
    expect(bell).toContain("if (!loggedIn) return null");
    expect(bell).toContain("setAppBadge(0)");
    expect(bell).toContain('localStorage.removeItem("firoza-notifications-guest-state")');
  });
  it("logged-in feed, categories, mark read/delete preserved", () => {
    expect(bell).toContain('api("/api/notifications")');
    expect(bell).toContain('const CATS = ["all", "products", "offers", "mega", "orders", "delivery", "payments", "returns", "cancellations", "support"]');
    expect(bell).toContain("/read`");
    expect(bell).toContain('api("/api/notifications/read-all"');
  });
  it("logout clears session + unregisters device token (customer)", () => {
    const ui = read("client/src/components/ui.tsx");
    const profile = read("client/src/app/profile/page.tsx");
    expect(ui).toContain("unregisterNativeDevice");
    expect(profile).toContain("unregisterNativeDevice");
    expect(read("client/src/lib/session.ts")).toContain("firoza-notifications-guest-state");
  });
  it("admin/operator: notification poll token-guarded, login page bare", () => {
    for (const panel of ["admin", "operator"]) {
      const shell = read(`${panel}/src/components/Shell.tsx`);
      expect(shell).toContain('if (!localStorage.getItem("firoza-admin-token")) return;');
      expect(shell).toContain('if (path === "/login") return');
      expect(read(`${panel}/src/lib/api.ts`)).toContain("unregisterNativeDevice");
    }
  });
});
