import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-28: "Konta order notification konta reminder notification…
// alada korle buja jaito" + reminder voice "পণ্য যুক্ত করতে হবে".
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("notification categories alada (Admin + Operator web)", () => {
  for (const panel of ["admin", "operator"]) {
    it(`${panel}: category mapping + meta + per-category prefs`, () => {
      const s = read(`${panel}/src/lib/alerts.ts`);
      for (const c of ["order", "reminder", "stock", "security", "info"])
        expect(s).toContain(`"${c}"`);
      expect(s).toContain("categoryForNotification");
      expect(s).toContain("NOTIF_CATEGORY_META");
      expect(s).toContain("firoza-notif-${cat}-${kind}");
      expect(s).toContain("playCategoryTest");
      expect(s).toContain("playReminderAlarm");
      expect(s).toContain("playSecurityAlarm");
      expect(s).toContain("playCrimeAlarm");
    });
    it(`${panel}: reminder + product voice exact phrase`, () => {
      const s = read(`${panel}/src/lib/alerts.ts`);
      expect(s).toContain("পণ্য যুক্ত করতে হবে");
      expect(s).toContain("ক্রিমিনাল পাওয়া গেছে");
      expect(s).toContain("নতুন অর্ডার এসেছে");
    });
    it(`${panel}: settings test button per category in Notification page`, () => {
      const c = read(`${panel}/src/components/NotificationCategories.tsx`);
      expect(c).toContain("playCategoryTest");
      expect(c).toContain("NOTIF_CATEGORIES.map");
      expect(read(`${panel}/src/app/reminders/page.tsx`)).toContain("<NotificationCategories />");
    });
    it(`${panel}: Shell routes by category, badge + native category`, () => {
      const s = read(`${panel}/src/components/Shell.tsx`);
      expect(s).toContain("categoryForNotification(type, n.category)");
      expect(s).toContain("NOTIF_CATEGORY_META[n.category]");
      expect(s).toContain('notifyBrowser(`⏰ ${n.title}`');
      expect(s).toContain('"reminder")');
      expect(s).toContain('"security")');
    });
    it(`${panel}: sound upload accept audio only (gallery bug)`, () => {
      const page = read(`${panel}/src/app/reminders/page.tsx`);
      expect(page).toContain('accept="audio/*,.mp3,.wav,.ogg,.m4a"');
    });
  }
});

describe("server reminder category", () => {
  it("reminder is a real category end-to-end", () => {
    expect(read("server/src/models.ts")).toContain('"support", "reminder"');
    expect(read("server/src/reminder-scheduler.ts")).toContain('category: "reminder"');
    expect(read("server/src/app.ts")).toContain('type: "reminder", category: "reminder"');
    expect(read("server/src/push.ts")).toContain('type === "reminder" ? "reminder"');
  });
});

describe("native channels per category (Admin + Operator)", () => {
  for (const [app, role] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
    it(`${role}: v4 channels, distinct names/vibration, audio chooser kept, v3.1`, () => {
      for (const f of ["MainActivity.java", "AlertService.java"]) {
        const s = read(`${app}/native/src/com/firoza/supershop/${role}/${f}`);
        for (const ch of ["firoza_order_v6", "firoza_reminder_v4", "firoza_stock_v4", "firoza_security_v4", "firoza_info_v4"])
          expect(s).toContain(ch);
        expect(s).toContain("Order Notification");
        expect(s).toContain("Reminder Notification");
        expect(s).toContain("Stock Out Notification");
        expect(s).toContain("Security / Criminal Alert");
        expect(s).toContain("channelFor");
        expect(s).toContain("FLAG_INSISTENT");
      }
      const main = read(`${app}/native/src/com/firoza/supershop/${role}/MainActivity.java`);
      expect(main).toContain("Choose sound");
      expect(main).toContain('pick.setType("audio/*")');
      expect(read(`${app}/native/build-apk.sh`)).toContain("--version-name 3.10");
    });
  }
});
