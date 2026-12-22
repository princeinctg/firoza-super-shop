import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import fs from "fs";
import path from "path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order } from "../src/models";

// King 2026-12-22: checkout consent checkbox must be ticked (client + guest).
let mongo: MongoMemoryServer, app: any, product: any;
const addr = { fullName: "Consent Guest", phone: "01712345678", area: "Halishahar", details: "House 1, Road 2" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Checkout marketing consent is mandatory", () => {
  it("guest order without tick is rejected with clear Bangla/EN message, no order created", async () => {
    const before = await Order.countDocuments();
    for (const body of [
      { address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] },
      { address: addr, paymentMethod: "COD", marketingConsent: false, items: [{ productId: String(product._id), quantity: 1 }] },
    ]) {
      const r = await request(app).post("/api/guest/orders").send(body);
      expect(r.status).toBe(400);
      expect(r.body.message).toContain("সম্মতির বক্সে টিক দিন");
      expect(r.body.message).toContain("tick the offers and ads consent box");
    }
    expect(await Order.countDocuments()).toBe(before);
  });

  it("guest order with tick succeeds and records consent", async () => {
    const r = await request(app).post("/api/guest/orders").send({
      address: addr, paymentMethod: "COD", marketingConsent: true,
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    const inDb: any = await Order.findOne({ orderNumber: r.body.data.orderNumber });
    expect(inDb.marketingConsent).toBe(true);
  });

  it("client + guest checkout UI: required checkbox, no optional wording, guard message", () => {
    for (const panel of ["client", "guest"]) {
      const src = fs.readFileSync(path.join(__dirname, "..", "..", panel, "src/app/checkout/page.tsx"), "utf8");
      expect(src).toContain('type="checkbox" required');
      expect(src).toContain("অর্ডার করতে অফার ও বিজ্ঞাপনের সম্মতির বক্সে টিক দিন।");
      expect(src).toContain("Please tick the offers and ads consent box to place your order.");
      expect(src).not.toContain("সম্মতি দিচ্ছি (ঐচ্ছিক)");
      expect(src).not.toContain("preferences (optional)");
    }
  });
});
