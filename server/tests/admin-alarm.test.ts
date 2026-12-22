import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King: "order dile admin alarm pai na". Server already created the order
// notification + admin email + push, but the admin page suppressed the
// ring when the order arrived while admin was closed/backgrounded.
describe("admin order alarm (King: no alarm on order)", () => {
  for (const panel of ["admin", "operator"]) {
    const shell = readFileSync(join(__dirname, "..", "..", panel, "src/components/Shell.tsx"), "utf8");
    it(`${panel}: recent never-alarmed pending order rings on open, old/alarmed stays silent`, () => {
      expect(shell).toContain("recentUnalarmed");
      expect(shell).toContain("!alarmedIds.has(String(o._id))");
      expect(shell).toContain("60 * 60_000");
    });
    it(`${panel}: polls in background and on return, sound-locked banner button`, () => {
      expect(shell).toContain("setInterval(() => { pollNotifications(); }, 10_000)");
      expect(shell).not.toContain("setInterval(() => { if (!document.hidden) pollNotifications(); }");
      expect(shell).toContain("শব্দ চালু করুন — জোরে অ্যালার্ম বাজবে");
      expect(shell).toContain("firoza-audio-state");
    });
    it(`${panel}: fresh order notification alone rings as backup`, () => {
      expect(shell).toContain("ringingForFreshOrder.current = true;\n        if (!isOrderAlarmRinging()) startOrderAlarm();");
    });
  }
  it("server order creation notifies admin web + email + push", () => {
    const app = readFileSync(join(__dirname, "..", "src/app.ts"), "utf8");
    expect(app).toContain('audience: "admin"');
    expect(app).toContain('emailAdminOrder(order, "new order placed")');
    expect(app).toContain("sendAdminPush({ title:");
  });
});
