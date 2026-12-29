import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { parseVoiceOrder } from "../../client/src/lib/voice-order";
import { parseVoiceProduct } from "../../admin/src/lib/voice-product";
import { rankVoiceMatches, tokenSimilarity, foldPhonetic, pickBestTranscript } from "../../client/src/lib/voice-fuzzy";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const products = [
  { _id: "1", name: "KitKat Chocolate 40gm", price: 60, brand: { name: "Nestlé" }, category: { name: "Chocolate" } },
  { _id: "2", name: "Egg 12 pcs", price: 150, category: { name: "Dairy & Eggs" } },
  { _id: "3", name: "Kurkure Chips 50gm", price: 50, brand: { name: "PepsiCo" }, category: { name: "Snacks" } },
  { _id: "4", name: "Pran Biscuit 200gm", price: 80, brand: { name: "Pran" }, category: { name: "Biscuit" } },
  { _id: "5", name: "Sun Chips Potato Chips 75gm", price: 40, category: { name: "Snacks" } },
  { _id: "6", name: "Moon Chips Potato Chips 75gm", price: 40, category: { name: "Snacks" } },
];

describe("advanced voice fuzzy", () => {
  it("accent variants fold", () => {
    expect(foldPhonetic("kitket")).toBe("kitkat");
    expect(tokenSimilarity("choklet", "chocolate")).toBe(1);
    expect(tokenSimilarity("biskit", "biscuit")).toBe(1);
    expect(tokenSimilarity("kurkuri", "kurkure")).toBe(1);
  });
  it("misheard kitket choklet still finds KitKat, confident", () => {
    const r = parseVoiceOrder("2 ta kitket choklet", products);
    expect(r.items[0]?.product._id).toBe("1");
    expect(r.items[0]?.quantity).toBe(2);
    expect(r.items[0]?.ambiguous).toBe(false);
  });
  it("Bangla-English mixed: dim + kurkuri chips", () => {
    const r = parseVoiceOrder("dim 2 ta ar kurkuri chips 1 ta", products);
    expect(r.items.map((i) => i.product._id)).toContain("3");
  });
  it("brand spoken identifies product", () => {
    const rank = rankVoiceMatches(["pran", "biskit"], products);
    expect(rank.best?.product._id).toBe("4");
    expect(rank.best!.confidence).toBeGreaterThan(0.8);
  });
  it("unrelated speech never silently matches", () => {
    const r = parseVoiceOrder("xyzabc qwerty", products);
    expect(r.items.length).toBe(0);
    expect(r.unmatched.length).toBeGreaterThan(0);
  });
  it("close alternatives are ambiguous (must confirm)", () => {
    const r = parseVoiceOrder("chips potato 75gm", products);
    const item = r.items.find((i) => ["5", "6"].includes(i.product._id));
    expect(item?.ambiguous).toBe(true);
    expect(item!.alternatives.length).toBeGreaterThan(0);
  });
  it("low confidence gives suggestions, not cart item", () => {
    const r = parseVoiceOrder("kitkatxyz biscuitzz", products);
    // either unmatched with suggestions or ambiguous — never confident silent
    for (const i of r.items) expect(i.ambiguous).toBe(true);
  });
  it("pickBestTranscript chooses product-aware alternative", () => {
    const best = pickBestTranscript(["xyz abc", "2 ta dim"], (t) => parseVoiceOrder(t, products).items.length);
    expect(best).toBe("2 ta dim");
  });
  it("admin voice: misheard name + price, ambiguous blocks via flag", () => {
    const r = parseVoiceProduct("kitket 60 taka", { products });
    expect(r.matched?._id).toBe("1");
    expect(r.price).toBe(60);
    expect(r.confidence).toBeGreaterThan(0.45);
  });
  for (const panel of ["client", "admin", "operator"]) {
    it(`${panel}: mic processing + internal high sensitivity, no UI option + honest noise note`, () => {
      const fuzzy = read(`${panel}/src/lib/voice-fuzzy.ts`);
      expect(fuzzy).toContain("noiseSuppression");
      expect(fuzzy).toContain("autoGainControl");
      expect(fuzzy).toContain("echoCancellation");
      const comp = read(panel === "client" ? "client/src/components/VoiceOrder.tsx" : `${panel}/src/components/VoiceProduct.tsx`);
      expect(comp).toContain("warmMicrophone");
      expect(comp).toContain("maxAlternatives");
      expect(comp).toContain("continuous");
      expect(comp).toContain("১০০%");
      expect(comp).not.toContain("Mic sensitivity");
      expect(comp).toContain("rec.maxAlternatives = 5");
      expect(comp).toContain("Keep listening");
      // King: voice result + alternatives-e product pic
      expect(comp).toContain("VoiceThumb");
      expect(comp).toContain("voiceImgOf");
      expect(comp).toContain("optimizedImage(src, 160)");
    });
  }
});
