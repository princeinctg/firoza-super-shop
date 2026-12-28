import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-24: "Customer slip download korte gele 3 ta ashe kno??"
// + button label just "Download" + no duplicate files/notifications at all.
const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("customer slip/info-sheet: one tap = one download", () => {
  const sheet = read("admin/src/lib/customerSheet.ts");

  it("central guard dedupes in-flight + cooldown taps per sheet", () => {
    expect(sheet).toContain("export function onceSheet");
    expect(sheet).toContain("sheetJobs?.get(key)"); // in-flight dedupe lookup
    expect(sheet).toContain("SHEET_COOLDOWN_MS = 2500");
    expect(sheet).toContain("onceSheet(`csv:${path}`");
    expect(sheet).toContain("onceSheet(`pdf:${key}`");
    expect(sheet).toContain("onceSheet(`pdf:all:${search}`");
    // exactly one anchor click path in the whole module
    expect(sheet.split("a.click()").length - 1).toBe(1);
    expect(sheet.split("window.open(").length - 1).toBe(1);
  });

  it("admin app WebView saves via native bridge, native dedupes too", () => {
    expect(sheet).toContain("bridge.saveDownload");
    const java = read("admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java");
    expect(java).toContain("public synchronized void saveDownload");
    expect(java).toContain("now - lastSaveAt < 3000");
    expect(java).toContain("MediaStore.Downloads");
  });

  it("buttons lock while downloading (no duplicate toasts either)", () => {
    for (const p of ["admin/src/app/customers/page.tsx", "admin/src/app/customers/[id]/page.tsx"]) {
      const page = read(p);
      expect(page).toContain("sheetBusy");
      expect(page).toContain("disabled={!!sheetBusy}");
    }
  });

  it("slip button label is just Download / ডাউনলোড, locked on tap", () => {
    const slip = read("admin/src/components/Slip.tsx");
    expect(slip).toContain('L("ডাউনলোড", "Download")');
    expect(slip).not.toContain("Print / Download PDF");
    expect(slip).toContain("disabled={downloading}");
    expect(slip.split("window.print()").length - 1).toBe(1);
  });

  it("operator still cannot download customer info (permission unchanged)", () => {
    const op = read("operator/src/app/customers/page.tsx");
    expect(op).not.toContain("downloadCustomerCsv");
    expect(op).not.toContain("printCustomerPdf");
    const opSlip = read("operator/src/components/Slip.tsx");
    expect(opSlip).not.toContain("window.print()");
  });
});
