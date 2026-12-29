import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { extractProductCode, codeKind } from "../../client/src/lib/code-scan";

// King 2026-12-29: search-bar camera diye barcode/QR scan hobe kina.
const read = (p: string) => readFileSync(join(__dirname, p), "utf8");

describe("barcode/QR code extraction", () => {
  it("plain EAN barcode, spaces/hyphens stripped", () => {
    expect(extractProductCode("8901234567890")).toBe("8901234567890");
    expect(extractProductCode("8901 234-567890")).toBe("8901234567890");
    expect(codeKind("8901234567890")).toBe("barcode");
  });
  it("QR product URL -> slug/id", () => {
    expect(extractProductCode("https://firoza-super-shop-wv57.vercel.app/product/kitkat-40gm-123"))
      .toBe("kitkat-40gm-123");
    expect(codeKind("https://x.vercel.app/product/abc")).toBe("qr");
  });
  it("QR ?barcode= param", () => {
    expect(extractProductCode("https://shop.example/?barcode=12345678")).toBe("12345678");
  });
  it("unrelated URL / empty -> no code (never unrelated product)", () => {
    expect(extractProductCode("https://example.com/about")).toBe("");
    expect(extractProductCode("")).toBe("");
    expect(codeKind("")).toBe("unknown");
  });
});

describe("barcode/QR wiring", () => {
  it("server exact lookup by barcode/sku/slug/id, active only, friendly 404", () => {
    const app = read("../src/app.ts");
    expect(app).toContain('app.get("/api/products/code/:code"');
    expect(app).toContain("{ barcode: { $in: candidates } }");
    expect(app).toContain("{ sku: { $in: candidates } }");
    expect(app).toContain("isActive: true, $or: or");
    // code route must be registered before /:id
    expect(app.indexOf("/api/products/code/:code")).toBeLessThan(app.indexOf('app.get("/api/products/:id"'));
  });
  it("customer camera: ONE tap auto camera, NO option menu (King correction)", () => {
    const vs = read("../../client/src/components/VisualSearch.tsx");
    expect(vs).not.toContain("tablist");
    expect(vs).not.toContain("বারকোড স্ক্যান");
    expect(vs).toContain("onCapture");
    expect(vs).toContain("/api/products/code/");
    expect(vs).toContain("addToLocalCart(codeProduct, 1)");
    expect(vs).toContain("ছবি দিয়ে খুঁজুন");
  });
  it("scanner: BarcodeDetector + manual fallback, no fake result", () => {
    for (const app of ["client", "admin", "operator"]) {
      const sc = read(`../../${app}/src/components/CodeScanner.tsx`);
      expect(sc).toContain("BarcodeDetector");
      expect(sc).toContain("getUserMedia");
      expect(sc).toContain("manual");
      expect(sc).toContain("auto camera, no menu"); // auto-starts on open
      expect(sc).toContain("বারকোড/QR ধরলেই নিজে স্ক্যান হবে");
    }
  });
  it("admin + operator product form scan fills barcode field", () => {
    for (const app of ["admin", "operator"]) {
      const page = read(`../../${app}/src/app/products/page.tsx`);
      expect(page).toContain("CodeScanner");
      expect(page).toContain("set({ barcode:");
    }
  });
});
