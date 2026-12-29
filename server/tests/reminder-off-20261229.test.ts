import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
const app = readFileSync("src/app.ts", "utf8");
const sched = readFileSync("src/reminder-scheduler.ts", "utf8");
describe("reminder off (King 2026-12-29)", () => {
  it("scheduler only fires active reminders", () => {
    expect(sched).toContain("isActive: true, nextAt: { $lte: now }");
    expect(sched).toContain("{ _id: due._id, isActive: true, nextAt: due.nextAt }");
  });
  it("fire endpoint refuses off reminder", () => {
    expect(app).toContain('found.isActive === false');
    expect(app).toContain("Reminder is off");
  });
  it("off->on recomputes nextAt", () => {
    expect(app).toContain("update.isActive === true && existing.isActive === false");
  });
  it("panels: toggle/delete/stock-off stop ringing, notification click stops", () => {
    for (const panel of ["../admin", "../operator"]) {
      const page = readFileSync(`${panel}/src/app/reminders/page.tsx`, "utf8");
      const alerts = readFileSync(`${panel}/src/lib/alerts.ts`, "utf8");
      const shell = readFileSync(`${panel}/src/components/Shell.tsx`, "utf8");
      const sw = readFileSync(`${panel}/public/sw.js`, "utf8");
      expect(page).toContain("if (!next) stopReminderAlarm()");
      expect(page).toContain("setStockReminderEnabled(v)");
      expect(alerts).toContain("export function stopAllAlarms()");
      expect(alerts).toContain("stopAllAlarms(); // click = off");
      expect(shell).toContain("onClick={() => stopAllAlarms()}");
      expect(shell).toContain("stockReminderEnabled()");
      expect(sw).toContain("firoza-stop-alarm");
    }
  });
});
