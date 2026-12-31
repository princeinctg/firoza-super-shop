import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-28: notification sound + vibration, and CDN measure ❌ fail
// on every pic while pics loaded fine.
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("notification sound + vibration (Admin + Operator native)", () => {
  for (const [app, role] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
    it(`${role}: v4 category channels, alarm sound for orders, strong vibration, insistent order alert`, () => {
      for (const f of ["MainActivity.java", "AlertService.java"]) {
        const s = read(`${app}/native/src/com/firoza/supershop/${role}/${f}`);
        expect(s).toContain("firoza_order_v6");
        expect(s).not.toContain("firoza_orders_v3");
        expect(s).toContain("TYPE_ALARM");
        expect(s).toContain("USAGE_ALARM");
        expect(s).toContain("enableVibration(true)");
        expect(s).toContain("new long[]{0, 700, 150, 700, 150, 1000}");
        expect(s).toContain("FLAG_INSISTENT");
        expect(s).toContain("IMPORTANCE_HIGH");
      }
      expect(read(`${app}/native/build-apk.sh`)).toContain("--version-name 3.11");
    });
  }
  it("web alarm still rings + vibrates in both panels", () => {
    for (const panel of ["admin", "operator"]) {
      const s = read(`${panel}/src/lib/alerts.ts`);
      expect(s).toContain("startOrderAlarm");
      expect(s).toContain("navigator.vibrate");
      expect(s).toContain("alertSoundEnabled");
    }
  });
});

describe("CDN speed card removed, CDN delivery stays (King 2026-12-31)", () => {
  it("Admin CDN card renders nothing and measures/downloads nothing", () => {
    const s = read("admin/src/components/CdnStatus.tsx");
    expect(s).toContain("return null");
    expect(s).not.toContain("new Image()");
    expect(s).not.toContain("img-load");
    expect(s).not.toContain("fetch(");
  });
  it("customer optimizer route allows cross-origin image fetch", () => {
    const s = read("client/next.config.mjs");
    expect(s).toContain('source: "/_next/image"');
    expect(s).toContain("Access-Control-Allow-Origin");
    expect(s).toContain("x-vercel-cache");
  });
});

describe("sound add option in Settings (Admin + Operator)", () => {
  it("built-in choices + vibration toggle saved per device and used by alarm", () => {
    for (const panel of ["admin", "operator"]) {
      const a = read(`${panel}/src/lib/alerts.ts`);
      expect(a).toContain("alertSoundChoice");
      expect(a).toContain("alertVibrationEnabled");
      expect(a).toContain("vibrateNow");
      const ui = read(`${panel}/src/components/AlertControls.tsx`);
      expect(ui).toContain("Notification sound add");
      expect(ui).toContain("Vibration");
    }
    expect(read("admin/src/components/AlertControls.tsx")).toContain("Nijer sound add koro");
    expect(read("admin/src/components/AlertControls.tsx")).toContain("/api/admin/settings/alarm-sound");
  });
});

describe("sound upload opens audio picker, not pic gallery", () => {
  it("native chooser respects audio accept types in both apps", () => {
    for (const [app, role] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
      const s = read(`${app}/native/src/com/firoza/supershop/${role}/MainActivity.java`);
      expect(s).toContain("getAcceptTypes()");
      expect(s).toContain("wantsAudio");
      expect(s).toContain('pick.setType("audio/*")');
      expect(s).toContain("Choose sound");
    }
    expect(read("admin/src/components/AlertControls.tsx")).toContain('accept="audio/*,.mp3,.wav,.ogg,.m4a"');
  });
});

describe("menu label Notification (King: Notification nam dela vlo hoto)", () => {
  it("nav + page title read Notification in both panels", () => {
    for (const panel of ["admin", "operator"]) {
      const s = read(`${panel}/src/lib/i18n.tsx`);
      expect(s).toContain('"nav.reminders": "Notification"');
      expect(s).toContain('"nav.reminders": "নোটিফিকেশন"');
      expect(s).toContain('"reminders.title": "Notification"');
    }
  });
});
