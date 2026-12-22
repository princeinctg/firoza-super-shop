import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

// King (2026-12-23, latest): admin panel screenshot is NORMAL — watermark,
// black overlay and screenshot block removed entirely for admin/manager.
// Operator watermark rules are unchanged: operator role ONLY, ONLY on
// Customers / Customer Ledger / Orders / Marketing.
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("admin screenshot normal, operator guard unchanged (King 2026-12-23)", () => {
  const adminShell = read("admin/src/components/Shell.tsx");
  const operatorShell = read("operator/src/components/Shell.tsx");

  it("admin web: no admin watermark/black-overlay/block branch at all", () => {
    expect(adminShell).not.toContain("adminSensitive");
    expect(adminShell).not.toContain("admin-all-pages");
    expect(adminShell).not.toContain("admin-sensitive");
    // The only guard that can render watermark/black screen is operator's.
    expect(adminShell).toContain("const guardSensitive = operatorSensitive;");
    expect(adminShell).toContain(
      'const OPERATOR_PROTECTED = ["/customers", "/ledger", "/orders", "/marketing"];');
    expect(adminShell).toContain(
      'data-operator-watermark="customers-ledger-orders-marketing-only"');
  });

  it("operator web: watermark rules unchanged (4 pages only)", () => {
    expect(operatorShell).toContain(
      'const OPERATOR_PROTECTED = ["/customers", "/ledger", "/orders", "/marketing"];');
    expect(operatorShell).toContain(
      'data-operator-watermark="customers-ledger-orders-marketing-only"');
  });

  it("server: admin/manager screenshot reports ignored, alerts operator-only", () => {
    const app = read("server/src/app.ts");
    expect(app).toContain('if (role !== "operator" || !isOperatorProtectedPath(path))');
    expect(app).toContain('if (!who || who.role !== "operator") return false;');
    expect(app).not.toContain("Admin panel security alert");
  });

  it("admin app: no FLAG_SECURE / screen-capture block; operator app keeps it", () => {
    expect(read("admin-mobile/App.tsx")).not.toContain("ScreenCapture");
    expect(read("admin-mobile/App.tsx")).not.toContain("preventScreenCapture");
    expect(read("admin-mobile/app.json")).not.toContain("withFlagSecure");
    expect(existsSync(join(root, "admin-mobile/plugins/withFlagSecure.js"))).toBe(false);
    expect(read("admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java"))
      .not.toContain("FLAG_SECURE,");
    expect(read("admin-mobile/package.json")).not.toContain("expo-screen-capture");
    // Operator app unchanged.
    expect(read("operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java"))
      .toContain("FLAG_SECURE");
    expect(existsSync(join(root, "operator-mobile/plugins/withFlagSecure.js"))).toBe(true);
  });
});
