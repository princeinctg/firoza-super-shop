import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp, signToken } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User } from "../src/models";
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
    // Admin writes go through the API (real flow): each successful write
    // invalidates the search/catalog snapshot, so the hero updates at once.
    const admin: any = await User.findOne({ role: "admin" });
    const auth = { Authorization: `Bearer ${await signToken(admin)}` };
    const mk = async (body: any) => {
      const r = await request(app).post("/api/admin/products").set(auth)
        .send({ category: String(p.category), ...body });
      expect(r.status).toBe(201);
      return r.body.data;
    };
    const a: any = await mk({ name: "Hero A 20pct", price: 1000, discountPrice: 800, physicalStock: 5, images: ["https://example.com/a.jpg"] });
    const b: any = await mk({ name: "Hero B 50pct", price: 600, discountPrice: 300, physicalStock: 5, images: ["https://example.com/b.jpg"] });
    // bigger % but out of stock -> skipped
    await mk({ name: "Hero C 90pct OOS", price: 1000, discountPrice: 100, physicalStock: 0, images: ["https://example.com/c.jpg"] }); // picture mandatory on create (King 2026-12-23)
    const r = await request(app).get("/api/products/biggest-discount");
    expect(r.body.data.name).toBe("Hero B 50pct");
    expect(r.body.data.discountPercent).toBe(50);
    expect(r.body.data.images[0]).toContain("b.jpg");
    // admin gives A a bigger discount + new name/pic -> hero winner changes automatically
    const patched = await request(app).patch(`/api/admin/products/${a._id}`).set(auth)
      .send({ name: "Hero A Renamed", discountPrice: 400, images: ["https://example.com/a2.jpg"] });
    expect(patched.status).toBe(200);
    const r2 = await request(app).get("/api/products/biggest-discount");
    expect(r2.body.data.name).toBe("Hero A Renamed");
    expect(r2.body.data.discountPercent).toBe(60);
    expect(r2.body.data.images[0]).toContain("a2.jpg");
    void b;
  });
});
