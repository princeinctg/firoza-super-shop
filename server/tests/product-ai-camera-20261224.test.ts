import { describe, it, expect, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { enhanceProductImage, extractProductDetails, parseProductDetails } from "../src/product-image-ai";

// King 2026-12-24: "AI Camera" — Admin/Operator product photo auto white
// bg + high scale via existing server Gemini key, fallback original.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const oldKey = process.env.GEMINI_API_KEY;
afterEach(() => { if (oldKey) process.env.GEMINI_API_KEY = oldKey; else delete process.env.GEMINI_API_KEY; });

describe("AI Camera product image", () => {
  it("no key -> 503 fallback original, bad image -> 400", async () => {
    delete process.env.GEMINI_API_KEY;
    const r = await enhanceProductImage(PNG);
    expect(r.ok).toBe(false); expect(r.status).toBe(503); expect(r.code).toBe("AI_NOT_CONFIGURED");
    expect((await enhanceProductImage("nope")).status).toBe(400);
  });
  it("gemini image response -> processed dataUrl, key only in header", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real";
    let seenHeader = ""; let seenBody = "";
    const fakeFetch: any = async (_url: string, init: any) => {
      seenHeader = init.headers["x-goog-api-key"]; seenBody = init.body;
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [
        { inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] }) };
    };
    const r = await enhanceProductImage(PNG, fakeFetch);
    expect(r.ok).toBe(true); expect(r.dataUrl).toBe("data:image/png;base64,QUJD");
    expect(seenHeader).toBe("test-key-not-real");
    expect(seenBody).not.toContain("test-key-not-real");
    expect(seenBody).toContain("PURE WHITE background");
  });
  it("quota 429 -> clear fallback message", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real";
    const fakeFetch: any = async () => ({ ok: false, status: 429,
      text: async () => JSON.stringify({ error: { message: "quota" } }) });
    const r = await enhanceProductImage(PNG, fakeFetch);
    expect(r.ok).toBe(false); expect(r.status).toBe(429); expect(r.message).toMatch(/original/);
  });
  it("admin+operator UI: AI Camera button, before/after, choices, upscale", () => {
    for (const panel of ["admin", "operator"]) {
      const page = fs.readFileSync(path.join(__dirname, `../../${panel}/src/app/products/page.tsx`), "utf8");
      expect(page).toContain("AI Camera");
      expect(page).toContain("/api/admin/product-image/enhance");
      expect(page).toContain("useAllAiPhotos");
      expect(page).toContain("Use all");
      expect(page).toContain("mergeAiDetails");
      expect(page).toContain("moveAiPhoto");
      expect(page).toContain("Set cover");
      // King 2026-12-27: separate Retake + Remove, plus Back/Close.
      expect(page).toContain('L("Abar pic","Retake")');
      expect(page).toContain('L("Bad","Remove")');
      expect(page).toContain('L("Back / Bondho", "Back / Close")');
      expect(page).toContain("closeAiCamera");
      // White-bg AUTO OFF: detail + original; kept path gated by the flag.
      expect(page).toContain("!AI_WHITE_BG_AUTO");
      expect(page).toContain("aiCameraDetailOnly(original, statusCb, detailCb)");
      expect(page).toContain('["Front","Back","Side","Other"]');
      const lib = fs.readFileSync(path.join(__dirname, `../../${panel}/src/lib/image.ts`), "utf8");
      expect(lib).toContain("upscaleWhite");
    }
    const app = fs.readFileSync(path.join(__dirname, "../src/app.ts"), "utf8");
    expect(app).toContain('"/api/admin/product-image/enhance", ...A');
    for (const panel of ["client", "guest"]) {
      const page = fs.readFileSync(path.join(__dirname, `../../${panel}/src/app/product/[id]/page.tsx`), "utf8");
      expect(page).toContain("auto-slide");
    }
  });

  it("packet read: name+gm, brand, category, imported evidence, no invented price", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real";
    const fakeFetch: any = async (_u: string, init: any) => {
      expect(init.body).toContain("Never invent discount");
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        name: "Bounty Coconut Chocolate Bar 57gm", brand: "Bounty", category: "Chocolate",
        subcategory: "", variant: "Coconut", packageSize: "57gm", unit: "pcs",
        description: "Coconut chocolate bar", tags: ["bounty","chocolate"],
        isImported: true, originEvidence: "Made in Netherlands",
        suggestedPrice: 150, priceEvidence: "",
        confidence: { name: .95, brand: .9, category: .8, packageSize: .9, isImported: .85, suggestedPrice: .4 } }) }] } }] }) };
    };
    const r = await extractProductDetails(PNG, fakeFetch);
    expect(r.ok).toBe(true);
    expect(r.details?.name).toContain("57gm");
    expect(r.details?.isImported).toBe(true);
    expect(r.details?.suggestedPrice).toBeNull(); // no MRP evidence -> no price
    expect(r.details?.uncertainFields).toContain("suggestedPrice");
    // deshi evidence + printed MRP kept
    const d = parseProductDetails(JSON.stringify({ name: "Euro Fresh Gum 5 Sticks", brand: "Euro",
      isImported: false, originEvidence: "Product of Bangladesh",
      suggestedPrice: 20, priceEvidence: "MRP Tk 20", confidence: { name: 1 } }));
    expect(d?.isImported).toBe(false); expect(d?.suggestedPrice).toBe(20);
  });
  it("UI: editable details preview, uncertain highlight, confirm overwrite, stock 10", () => {
    for (const panel of ["admin", "operator"]) {
      const page = fs.readFileSync(path.join(__dirname, `../../${panel}/src/app/products/page.tsx`), "utf8");
      expect(page).toContain("applyAiDetails");
      expect(page).toContain("uncertainFields");
      expect(page).toContain("window.confirm");
      expect(page).toContain("Suggested price (packet MRP)");
      expect(page).toContain("front+back merged");
      expect(page).toContain('physicalStock: "10"');
      expect(page).not.toContain("discountPrice: String(d.suggestedPrice)");
    }
    const app = fs.readFileSync(path.join(__dirname, "../src/app.ts"), "utf8");
    expect(app).toContain("extractProductDetails(req.body?.dataUrl)");
  });

  it("audit fixes: foreign-currency price rejected, gm appended, oversize OCR rejected", async () => {
    const foreign = parseProductDetails(JSON.stringify({ name: "Bounty Bar", brand: "Bounty",
      packageSize: "57gm", suggestedPrice: 60, priceEvidence: "MRP \u20b960", confidence: {} }));
    expect(foreign?.suggestedPrice).toBeNull();
    expect(foreign?.name).toContain("57gm");
    const bdt = parseProductDetails(JSON.stringify({ name: "X 10gm", brand: "X",
      suggestedPrice: 20, priceEvidence: "MRP Tk 20", confidence: {} }));
    expect(bdt?.suggestedPrice).toBe(20);
    const big = "data:image/png;base64," + "A".repeat(6_000_001);
    expect((await extractProductDetails(big)).status).toBe(413);
  });
  it("audit fixes: 300s enhance timeout, error details kept, new brand name resolvable", () => {
    for (const panel of ["admin", "operator"]) {
      const page = fs.readFileSync(path.join(__dirname, `../../${panel}/src/app/products/page.tsx`), "utf8");
      // Kept white-bg enhance path: Nano Banana is slow, 300s budget.
      expect(page).toContain("timeoutSignal(300_000)");
      // Detail-only path (white-bg OFF): bounded retry read, 60s/attempt.
      const cam = fs.readFileSync(path.join(__dirname, `../../${panel}/src/lib/ai-camera.ts`), "utf8");
      expect(cam).toContain("export const AI_WHITE_BG_AUTO = true;"); // King 2026-12-28: white bg abar ON
      expect(cam).toContain("attempt <= 3");
      expect(cam).toContain("setTimeout(() => ctrl.abort(), 60_000)");
      const api = fs.readFileSync(path.join(__dirname, `../../${panel}/src/lib/api.ts`), "utf8");
      expect(api).toContain("err.details = data.details");
    }
    const app = fs.readFileSync(path.join(__dirname, "../src/app.ts"), "utf8");
    expect(app).toContain("resolveBrandName");
  });
  it("pending 10 seed: exact names/prices, webp pics, existing skipped not clobbered", () => {
    // Seed items split into part1-8 (build size); main file keeps the
    // skip-existing logic. Assert against all of them together.
    const seedMain = fs.readFileSync(path.join(__dirname, "../src/product-seed-20261224.ts"), "utf8");
    const seed = seedMain + [1,2,3,4,5,6,7,8].map(n =>
      fs.readFileSync(path.join(__dirname, `../src/product-seed-20261224-part${n}.ts`), "utf8")).join("\n");
    const pending = fs.readFileSync(path.join(__dirname, "../../PENDING-PRODUCTS.md"), "utf8");
    const want: [string, number][] = [
      ["Kinder Joy Blue Edition with Surprise", 120], ["Bounty Coconut Chocolate Bar 57gm", 150],
      ["The Belgian Dark Chocolate Himalayan Salt 70gm", 750], ["The Belgian 50% Dark Chocolate 70gm", 750],
      ["Nestle KitKat Chocolate 12.1gm", 30], ["Nestle KitKat Coated Wafer Chocolate 18.5gm", 55],
      ["Nestle KitKat Coated Wafer Chocolate 28.5gm", 75], ["Sakura Alkaline Water 8.8+ pH 250ml", 30],
      ["Kodomo Hair & Body Wash Mild Original 200ml", 590], ["Johnson's Baby Cream 50gm", 250]];
    for (const [name, price] of want) {
      expect(pending).toContain(name);
      const i = seed.indexOf(`name: "${name}"`); expect(i, name).toBeGreaterThan(-1);
      const seg = seed.slice(i, seed.indexOf("imageBase64", i)); // this item only
      expect(seg, name).toMatch(new RegExp(`price: ${price},( discountPrice: \\d+,)? stock: 10`));
    }
    expect(seed).toContain("if (await Product.exists({ name: item.name })) { skipped++; continue; }");
    expect(seed).not.toContain("existing.price = item.price");
  });
});
