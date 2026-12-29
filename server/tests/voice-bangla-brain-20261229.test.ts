import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { parseVoiceOrder } from "../../client/src/lib/voice-order";
import { parseVoiceProduct } from "../../admin/src/lib/voice-product";
import { expandBanglaBrain, BANGLA_BRAIN } from "../../client/src/lib/voice-fuzzy";

// King 2026-12-29: "voice bangla buje na, dim bolle chine na,
// chocolate bolle biscuit dekhay" + "Tare bangla buja brain daw".
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const products = [
  { _id: "egg", name: "Eggs 1 dozon", price: 150, category: { name: "Grocery & Pantry" } },
  { _id: "chocbar", name: "Hi5 Chocolate Bar 10gm", price: 10, category: { name: "Chocolate" } },
  { _id: "chocbiscuit", name: "Haque Romancio White Chocolate Biscuit", price: 30, category: { name: "Biscuits & Cookies" } },
  { _id: "biscuit", name: "Olympic Biscuit 40gm", price: 20, category: { name: "Biscuits & Cookies" } },
  { _id: "kitkat", name: "Nestle KitKat Chocolate 12.1gm", price: 40, brand: { name: "Nestlé" }, category: { name: "Chocolate" } },
  { _id: "rice", name: "Miniket Rice 5kg", price: 350, category: { name: "Grocery & Pantry" } },
  { _id: "oil", name: "Fresh Soyabean Oil 1 litre", price: 180, category: { name: "Grocery & Pantry" } },
  { _id: "hairoil", name: "Parachute Coconut Hair Oil 100ml", price: 90, category: { name: "Personal Care" } },
  { _id: "chicken", name: "Chicken 1kg", price: 200, category: { name: "Grocery & Pantry" } },
  { _id: "soap", name: "Lux Soap 100gm", price: 60, category: { name: "Personal Care" } },
];

describe("bangla brain voice matching", () => {
  it("brain dictionary covers King grocery words, script + roman", () => {
    for (const w of ["dim","ডিম","chal","চাল","tel","তেল","lobon","chini","ata","moyda","dudh","cha","kofi","biscuit","বিস্কুট","chocolate","চকলেট","saban","shampoo","murgi","mach","alu","peyaj","roshun","morich","holud"])
      expect(BANGLA_BRAIN[w], w).toBeTruthy();
    expect(expandBanglaBrain(["sorishar","tel"])).toEqual(["mustard","oil"]);
    expect(expandBanglaBrain(["চুলের","তেল"])).toEqual(["hair","oil"]);
  });
  it("dim / ডিম / 2 ta dim -> Eggs", () => {
    expect(parseVoiceOrder("dim", products).items[0]?.product._id).toBe("egg");
    expect(parseVoiceOrder("ডিম", products).items[0]?.product._id).toBe("egg");
    const r = parseVoiceOrder("2 ta dim", products);
    expect(r.items[0]?.product._id).toBe("egg");
    expect(r.items[0]?.quantity).toBe(2);
  });
  it("chocolate / চকলেট -> chocolate category first, never biscuit", () => {
    for (const q of ["chocolate", "চকলেট", "choklet"]) {
      const r = parseVoiceOrder(q, products);
      expect(r.items[0]?.product.category.name, q).toBe("Chocolate");
      expect(r.items[0]?.product._id, q).not.toBe("chocbiscuit");
      // many chocolates exist: must ask, not silently pick
      expect(r.items[0]?.ambiguous, q).toBe(true);
      expect(r.items[0]?.alternatives.length, q).toBeGreaterThan(0);
    }
  });
  it("biscuit / বিস্কুট / biskit -> biscuit, not chocolate bar", () => {
    for (const q of ["biscuit", "বিস্কুট", "biskit"]) {
      const r = parseVoiceOrder(q, products);
      expect(["biscuit","chocbiscuit"], q).toContain(r.items[0]?.product._id);
    }
    expect(parseVoiceOrder("chocolate biscuit", products).items[0]?.product._id).toBe("chocbiscuit");
  });
  it("kitkat / kitket / কিটক্যাট -> KitKat", () => {
    for (const q of ["kitkat", "kitket", "কিটক্যাট"])
      expect(parseVoiceOrder(q, products).items[0]?.product._id, q).toBe("kitkat");
  });
  it("chal / চাল -> rice, tel / তেল -> oil, chuler tel -> hair oil", () => {
    expect(parseVoiceOrder("1 kg chal", products).items[0]?.product._id).toBe("rice");
    expect(parseVoiceOrder("চাল", products).items[0]?.product._id).toBe("rice");
    expect(parseVoiceOrder("tel", products).items[0]?.product._id).toBe("oil");
    expect(parseVoiceOrder("তেল", products).items[0]?.product._id).toBe("oil");
    expect(parseVoiceOrder("chuler tel", products).items[0]?.product._id).toBe("hairoil");
  });
  it("murgi -> chicken, saban -> soap (admin price too)", () => {
    expect(parseVoiceOrder("murgi", products).items[0]?.product._id).toBe("chicken");
    expect(parseVoiceOrder("সাবান", products).items[0]?.product._id).toBe("soap");
    expect(parseVoiceProduct("dim 12 taka", { products }).matched?._id).toBe("egg");
    expect(parseVoiceProduct("চকলেট ৫০ টাকা", { products }).matched?.category?.name).toBe("Chocolate");
  });
  it("khanti Bangla + Banglish mixed sentences same result", () => {
    expect(parseVoiceOrder("2 ta dim dao", products).items[0]?.product._id).toBe("egg");
    expect(parseVoiceOrder("২টা ডিম দাও", products).items[0]?.product._id).toBe("egg");
    expect(parseVoiceOrder("ek kg chal lagbe", products).items[0]?.product._id).toBe("rice");
    expect(parseVoiceOrder("এক কেজি চাল লাগবে", products).items[0]?.product._id).toBe("rice");
    expect(parseVoiceOrder("amake ekta choklet dao", products).items[0]?.product.category.name).toBe("Chocolate");
    expect(parseVoiceOrder("আমাকে একটা চকলেট দাও", products).items[0]?.product.category.name).toBe("Chocolate");
  });
  it("customer voice loads ALL product pages (API caps 60/page)", () => {
    const comp = read("client/src/components/VoiceOrder.tsx");
    expect(comp).toContain("page=${page}");
    expect(comp).toContain("totalPages");
    expect(comp).not.toContain("limit=200");
  });
  it("brain identical in all 3 panels", () => {
    const a = read("client/src/lib/voice-fuzzy.ts");
    expect(read("admin/src/lib/voice-fuzzy.ts")).toBe(a);
    expect(read("operator/src/lib/voice-fuzzy.ts")).toBe(a);
    expect(a).toContain("BANGLA_BRAIN");
  });
});
