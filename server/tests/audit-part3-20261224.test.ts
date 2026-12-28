import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-24 audit part 3 (local only, tomorrow one-batch deploy).
const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("audit part 3 fixes", () => {
  it("CDN fallback: every panel layout swaps failed /_next/image back to original", () => {
    for (const app of ["client", "guest", "admin", "operator"]) {
      const layout = read(`${app}/src/app/layout.tsx`);
      expect(layout, app).toContain("cdnFallback");
      expect(layout, app).toContain("/_next/image?");
      // English + light default unchanged
      expect(layout, app).toContain("firoza-theme')==='dark'");
      expect(layout, app).toContain("'bn':'en'");
    }
  });

  it("customer+guest slip download locked like admin (one tap = one sheet)", () => {
    for (const app of ["client", "guest"]) {
      const slip = read(`${app}/src/components/Slip.tsx`);
      expect(slip, app).toContain("disabled={downloading}");
      expect(slip, app).toContain("now - lastDownloadAt.current < 2500");
      expect(slip.split("window.print()").length - 1, app).toBe(1);
    }
  });

  it("pending58 import pages through all live products + creates missing categories", () => {
    const script = read("import-pending58.cjs");
    expect(script).toContain("allLiveProducts");
    expect(script).toContain("limit=60&page=");
    expect(script).not.toContain("limit=100");
    expect(script).toContain('jpost("/api/admin/categories"');
  });

  it("seed restart never reactivates admin-deactivated category/brand", () => {
    const seed = read("server/src/product-seed-20261224.ts");
    expect(seed).not.toContain("$set: { isActive: true }");
    expect(seed).toContain("Product.exists({ name: item.name })");
  });

  it("full amount collected normalizes Due -> Paid (never Due 0)", () => {
    const app = read("server/src/app.ts");
    expect(app).toContain('const effStatus = (status === "Due" && total > 0 && paid >= total) ? "Paid" : status;');
    expect(app).toContain("paymentStatus: effStatus");
  });

  it("AI camera white-bg AUTO OFF (King order): detail + original only, no fake", () => {
    for (const app of ["admin", "operator"]) {
      const cam = read(`${app}/src/lib/ai-camera.ts`);
      // King 2026-12-25 "Off korte bollam": auto white-bg stays OFF,
      // code kept for future; detail read + original pic only.
      expect(cam, app).toContain("export const AI_WHITE_BG_AUTO = false;");
      expect(cam, app).toContain("aiCameraDetailOnly");
      expect(cam, app).toContain('processed: "", details, score: 0,'); // never a fake processed pic
      expect(cam, app).toContain("if (!AI_WHITE_BG_AUTO) return;"); // AI server not woken
      expect(cam, app).not.toContain("canvasWhiteBg(dataUrl)"); // phone canvas fallback gone
      // Kept white-bg path still verifies raw corners strictly before padding.
      expect(cam, app).toContain("v.score >= 0.95 && v.min >= 0.8");
      const page = read(`${app}/src/app/products/page.tsx`);
      expect(page, app).toContain("!AI_WHITE_BG_AUTO");
      expect(page, app).toContain("aiCameraDetailOnly(original, statusCb, detailCb)");
    }
  });

  it("track not-found message localized client+guest", () => {
    for (const app of ["client", "guest"]) {
      const track = read(`${app}/src/app/track/page.tsx`);
      expect(track, app).toContain("অর্ডার পাওয়া যায়নি");
    }
  });
});
