import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Category, Brand } from "../src/models";

let mongo: MongoMemoryServer, app: any;
const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const realFetch = global.fetch;
function mockGemini(payload: any) {
  process.env.GEMINI_API_KEY = "test-key";
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }) })) as any;
}
beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  const cat: any = await Category.findOne({ slug: "skin-care" }) || await Category.findOne();
  const brand = await Brand.create({ name: "Simple", slug: "simple-vs" });
  await Product.create({ name: "Simple Face Wash 150ml", slug: "simple-face-wash-vs",
    category: cat._id, brand: brand._id, price: 550, discountPrice: 480,
    physicalStock: 8, images: ["https://example.com/fw.jpg"], tags: ["face", "wash"] });
}, 120000);
afterAll(async () => { global.fetch = realFetch; delete process.env.GEMINI_API_KEY;
  await mongoose.disconnect(); await mongo.stop(); });

describe("King: Daraz-style visual product search", () => {
  it("photo identified by AI ranks the matching DB product first", async () => {
    mockGemini({ productType: "face wash", brand: "simple", categoryGuess: "skin care",
      colors: ["white", "green"], keywords: ["simple", "face", "wash", "150ml"] });
    const r = await request(app).post("/api/products/visual-search")
      .send({ image: IMG, colors: ["white"] });
    expect(r.status).toBe(200);
    expect(r.body.analysis.source).toBe("gemini");
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data[0].name).toContain("Face Wash");
    expect(r.body.data[0].similarity).toBeGreaterThan(50);
  });
  it("unknown product returns empty, never random products", async () => {
    mockGemini({ productType: "spaceship toy", brand: "nasa", categoryGuess: "other",
      colors: ["silver"], keywords: ["spaceship", "rocket"] });
    const r = await request(app).post("/api/products/visual-search").send({ image: IMG });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual([]);
  });
  it("invalid / oversized image rejected; no key = honest local-colors fallback", async () => {
    expect((await request(app).post("/api/products/visual-search")
      .send({ image: "data:text/html;base64,PHNjcmlwdD4=" })).status).toBe(400);
    expect((await request(app).post("/api/products/visual-search")
      .send({ image: "data:image/png;base64," + "A".repeat(3_600_000) })).status).toBe(400);
    delete process.env.GEMINI_API_KEY;
    const r = await request(app).post("/api/products/visual-search")
      .send({ image: IMG, colors: ["purple"] });
    expect(r.status).toBe(200);
    expect(r.body.analysis.source).toBe("local-colors");
    expect(r.body.aiConfigured).toBe(false);
  });
  it("camera button wired in customer + guest search bars", () => {
    for (const panel of ["client", "guest"]) {
      const ui = readFileSync(`../${panel}/src/components/ui.tsx`, "utf8");
      const vs = readFileSync(`../${panel}/src/components/VisualSearch.tsx`, "utf8");
      expect(ui.match(/<VisualSearchButton \/>/g)?.length).toBe(1); // one search bar, PC + mobile
      expect(vs).toContain("/api/products/visual-search");
    }
    // Customer: unified camera (King 2026-12-29) — one CodeScanner view
    // auto-scans barcode/QR and captures the photo for visual search;
    // there is no separate capture="environment" file input anymore.
    const clientVs = readFileSync("../client/src/components/VisualSearch.tsx", "utf8");
    expect(clientVs).toContain("<CodeScanner");
    expect(clientVs).toContain("onCapture={(f) => pick(f)}");
    expect(clientVs).not.toContain('capture="environment"');
    // Guest panel still uses the plain camera file input.
    const guestVs = readFileSync("../guest/src/components/VisualSearch.tsx", "utf8");
    expect(guestVs).toContain('capture="environment"');
  });
});
