import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";
let mongod: any, app: any;
beforeAll(async () => {
  mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri()); await seedAll(); app = createApp();
});
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });
describe("biggest discount hero product (King)", () => {
  it("returns highest % discount in-stock product; updates automatically", async () => {
    const p: any = await Product.findOne().lean();
    await Product.updateMany({}, { $unset: { discountPrice: 1 } });
    const none = await request(app).get("/api/products/biggest-discount");
    expect(none.status).toBe(200); expect(none.body.data).toBeNull();
    const a: any = await Product.create({ name: "Hero A 20pct", slug: "hero-a", category: p.category, price: 1000, discountPrice: 800, physicalStock: 5, images: ["https://example.com/a.jpg"] });
    const b: any = await Product.create({ name: "Hero B 50pct", slug: "hero-b", category: p.category, price: 600, discountPrice: 300, physicalStock: 5, images: ["https://example.com/b.jpg"] });
    // bigger % but out of stock -> skipped
    await Product.create({ name: "Hero C 90pct OOS", slug: "hero-c", category: p.category, price: 1000, discountPrice: 100, physicalStock: 0 });
    const r = await request(app).get("/api/products/biggest-discount");
    expect(r.body.data.name).toBe("Hero B 50pct");
    expect(r.body.data.discountPercent).toBe(50);
    expect(r.body.data.images[0]).toContain("b.jpg");
    // admin gives A a bigger discount + new name/pic -> hero winner changes automatically
    await Product.findByIdAndUpdate(a._id, { name: "Hero A Renamed", discountPrice: 400, images: ["https://example.com/a2.jpg"] });
    const r2 = await request(app).get("/api/products/biggest-discount");
    expect(r2.body.data.name).toBe("Hero A Renamed");
    expect(r2.body.data.discountPercent).toBe(60);
    expect(r2.body.data.images[0]).toContain("a2.jpg");
    void b;
  });
});
