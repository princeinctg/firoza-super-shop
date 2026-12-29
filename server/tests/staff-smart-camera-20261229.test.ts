import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { extractProductCode, quickEditPayload, isAmbiguous } from "../../admin/src/lib/staff-camera";

// King 2026-12-29: Admin/Operator search-bar camera — photo upload/capture
// or barcode/QR shows the product for gm/price change.
const read = (p: string) => readFileSync(join(__dirname, p), "utf8");

describe("staff smart camera helpers", () => {
  it("barcode/QR code extraction, unrelated URL rejected", () => {
    expect(extractProductCode("8901 234-567890")).toBe("8901234567890");
    expect(extractProductCode("https://x.vercel.app/product/kitkat-40gm-1")).toBe("kitkat-40gm-1");
    expect(extractProductCode("https://example.com/about")).toBe("");
  });
  it("quick edit payload: gm/price/stock, name gm follows, no purchasePrice", () => {
    const p = { name: "KitKat 40gm", packageSize: "40gm", price: 60, physicalStock: 20, purchasePrice: 45 };
    const r = quickEditPayload(p, { packageSize: "50gm", price: "70", physicalStock: "15" });
    expect(r.payload).toEqual({ price: 70, physicalStock: 15, packageSize: "50gm", name: "KitKat 50gm" });
    expect(r.payload).not.toHaveProperty("purchasePrice");
  });
  it("quick edit validation rejects bad price/stock", () => {
    const p = { name: "Dim", packageSize: "", price: 12 };
    expect(quickEditPayload(p, { packageSize: "", price: "0", physicalStock: "5" }).error).toBe("price");
    expect(quickEditPayload(p, { packageSize: "", price: "12", physicalStock: "-1" }).error).toBe("stock");
    expect(quickEditPayload(p, { packageSize: "", price: "12", physicalStock: "2.5" }).error).toBe("stock");
  });
  it("ambiguous photo matches require staff choice", () => {
    expect(isAmbiguous([{ similarity: 80 }, { similarity: 75 }])).toBe(true);
    expect(isAmbiguous([{ similarity: 95 }, { similarity: 60 }])).toBe(false);
    expect(isAmbiguous([{ similarity: 90 }])).toBe(false);
    expect(isAmbiguous([])).toBe(false);
  });
});

describe("staff smart camera wiring", () => {
  it("admin + operator: camera beside products search, quick edit + add option", () => {
    for (const app of ["admin", "operator"]) {
      const page = read(`../../${app}/src/app/products/page.tsx`);
      expect(page).toContain("SmartCameraSearch");
      expect(page).toContain("onAddProduct");
      const comp = read(`../../${app}/src/components/SmartCameraSearch.tsx`);
      expect(comp).toContain("CodeScanner"); // one camera: barcode/QR + photo
      expect(comp).toContain("onCapture={onCapture}"); // photo capture/upload visual match
      expect(comp).toContain("/api/products/visual-search");
      expect(comp).toContain("/api/products/code/");
      expect(comp).toContain("quickEditPayload");
      expect(comp).toContain("নিশ্চিত — সেভ করুন"); // confirm before save
      expect(comp).toContain("নতুন পণ্য যোগ করুন"); // unknown -> add product
      expect(comp).not.toContain("purchasePrice"); // operator scope
    }
  });
  it("server: staff PATCH exists and operator purchasePrice stripped", () => {
    const app = read("../src/app.ts");
    expect(app).toContain('app.patch("/api/admin/products/:id"');
    expect(app).toContain('req.user.role === "operator"');
    expect(app).toContain("delete obj.purchasePrice");
  });
});
