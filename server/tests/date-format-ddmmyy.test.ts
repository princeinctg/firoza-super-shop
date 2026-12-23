import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { dhakaDate, fmtDateOnly } from "../src/email";
import { dhakaTime } from "../src/security";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const panels = ["client", "guest", "admin", "operator"];
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
// King 2026-12-23: sob jaigai date DD-MM-YY — graphs, orders, all panels.
describe("date format DD-MM-YY everywhere", () => {
  it("server email/security dates are DD-MM-YY (Asia/Dhaka)", () => {
    // 2026-12-23 12:54 Dhaka = 06:54 UTC
    expect(fmtDateOnly("2026-12-23T06:54:00Z")).toBe("23-12-26");
    expect(dhakaDate("2026-12-23T06:54:00Z")).toBe("23-12-26, 12:54 PM");
    expect(dhakaTime("2026-12-23T06:54:05Z")).toBe("23-12-26, 12:54:05 PM (Asia/Dhaka)");
    // Dhaka date, not UTC date, near midnight
    expect(fmtDateOnly("2026-12-23T19:30:00Z")).toBe("24-12-26");
  });
  it("every panel has fmtDate/fmtDateTime/fmtGraphDate helper", () => {
    for (const p of panels) {
      const api = read(`${p}/src/lib/api.ts`);
      expect(api, p).toContain("export function fmtDate");
      expect(api, p).toContain("export function fmtDateTime");
      expect(api, p).toContain("export const fmtGraphDate = fmtDate");
      expect(api, p).toContain('timeZone: "Asia/Dhaka"');
    }
  });
  it("no panel display date uses locale/short-month/ISO slice", () => {
    for (const p of panels) {
      for (const f of walk(path.join(root, p, "src"))) {
        if (!/\.(ts|tsx)$/.test(f)) continue;
        const src = fs.readFileSync(f, "utf8");
        expect(src, f).not.toContain("toLocaleDateString");
        expect(src, f).not.toMatch(/new Date\([^)]*\)\.toLocaleString/);
        expect(src, f).not.toContain("String(v).slice(5)"); // old MM-DD graph tick
      }
    }
  });
  it("admin graphs tick + tooltip use DD-MM-YY", () => {
    const page = read("admin/src/components/DashboardCharts.tsx"); // charts dynamic-imported
    expect(page).toContain("tickFormatter={(v: any) => fmtGraphDate(v)}");
    expect(page).toContain("labelFormatter={(v: any) => fmtGraphDate(v)}");
  });
  it("orders in every panel use fmtDateTime", () => {
    expect(read("client/src/app/orders/page.tsx")).toContain("fmtDateTime(o.createdAt)");
    expect(read("guest/src/app/track/page.tsx")).toContain("fmtDateTime(order.createdAt)");
    expect(read("admin/src/app/orders/page.tsx")).toContain("fmtDateTime(o.createdAt)");
    expect(read("operator/src/app/orders/page.tsx")).toContain("fmtDateTime(o.createdAt)");
  });
});
