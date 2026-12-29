import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { parseVoiceProduct } from "../../admin/src/lib/voice-product";

// King 2026-12-29: Admin/Operator voice product/price, confirm before save.
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const products = [
  { _id: "1", name: "KitKat Chocolate 40gm", price: 55, brand: { name: "Nestlé" } },
  { _id: "2", name: "Egg 12 pcs", price: 150 },
];
const cats = [{ _id: "c1", name: "Chocolate" }];
const brands = [{ _id: "b1", name: "Nestlé" }];

describe("voice product parser", () => {
  it("KitKat 40 gram 60 taka stock 20", () => {
    const r = parseVoiceProduct("KitKat 40 gram 60 taka stock 20", { products, cats, brands } as any);
    expect(r.price).toBe(60);
    expect(r.stock).toBe(20);
    expect(r.packageSize).toBe("40gm");
    expect(r.matched?._id).toBe("1");
  });
  it("dim 12 taka matches egg, bare price", () => {
    const r = parseVoiceProduct("dim 12 taka", { products });
    expect(r.price).toBe(12);
    expect(r.matched?._id).toBe("2");
  });
  it("Bangla script + digits", () => {
    const r = parseVoiceProduct("ডিম ১৫ টাকা স্টক ৩০", { products });
    expect(r.price).toBe(15);
    expect(r.matched?._id).toBe("2");
  });
  it("number words: shat taka", () => {
    const r = parseVoiceProduct("KitKat shat taka", { products });
    expect(r.price).toBe(60);
  });
  it("new product with category spoken", () => {
    const r = parseVoiceProduct("Newbar chocolate 25 gram 30 taka", { products, categories: cats });
    expect(r.name.toLowerCase()).toContain("newbar");
    expect(r.category?._id).toBe("c1");
    expect(r.price).toBe(30);
  });
  it("no price -> warning, never invents", () => {
    const r = parseVoiceProduct("KitKat", { products });
    expect(r.price).toBeNull();
    expect(r.warnings).toContain("price");
  });
  for (const panel of ["admin", "operator"]) {
    it(`${panel}: mic in products form, confirm-only save`, () => {
      const page = read(`${panel}/src/app/products/page.tsx`);
      const comp = read(`${panel}/src/components/VoiceProduct.tsx`);
      expect(page).toContain("<VoiceProduct");
      expect(page).toContain("voicePriceUpdate");
      expect(comp).toContain("bn-BD");
      expect(comp).toContain("নিশ্চিত");
      expect(comp).not.toContain("method: \"PATCH\""); // save only via parent confirm handler
    });
  }
});
