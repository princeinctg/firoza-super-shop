import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any;
const addr = { fullName: "Gate Test", phone: "01712345678", area: "Halishahar L Block", details: "House 1, Road 2" };
const MAIN = "https://firoza-super-shop-wv57.vercel.app";
const GUEST = "https://firoza-super-shop-wv57.vercel.app";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Main site login gate (guest checkout disabled, King)", () => {
  it("main-site origin cannot guest-order (401 login required)", async () => {
    const r = await request(app).post("/api/guest/orders").set("Origin", MAIN)
      .send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(401);
    expect(r.body.message).toMatch(/sign up or sign in/i);
  });
  it("main-site origin cannot guest-validate coupon", async () => {
    const r = await request(app).post("/api/guest/coupons/validate").set("Origin", MAIN)
      .send({ code: "FIROZA5", phone: addr.phone, items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(401);
  });
  it("guest-panel origin cannot order either while guest checkout is disabled (403)", async () => {
    const saved = process.env.ALLOW_GUEST_CHECKOUT;
    delete process.env.ALLOW_GUEST_CHECKOUT;
    try {
      const r = await request(app).post("/api/guest/orders").set("Origin", GUEST).set("X-Firoza-Panel", "guest")
        .send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
      expect(r.status).toBe(403);
      expect(r.body.message).toMatch(/guest checkout is disabled/i);
    } finally {
      if (saved === undefined) delete process.env.ALLOW_GUEST_CHECKOUT;
      else process.env.ALLOW_GUEST_CHECKOUT = saved;
    }
  });
  it("legacy guest-panel order still works under ALLOW_GUEST_CHECKOUT=1 opt-in", async () => {
    // setup-env.ts opts the harness in; production default stays disabled.
    expect(process.env.ALLOW_GUEST_CHECKOUT).toBe("1");
    const r = await request(app).post("/api/guest/orders").set("Origin", GUEST).set("X-Firoza-Panel", "guest")
      .send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(201);
    expect(r.body.data.isGuest).toBe(true);
  });
  it("main order endpoint without token is 401", async () => {
    const r = await request(app).post("/api/orders").set("Origin", MAIN)
      .send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(401);
  });
});
