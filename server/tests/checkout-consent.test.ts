import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import fs from "fs";
import path from "path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order, User } from "../src/models";

// King 2026-12-22 safe consent: required tick = order/account updates + terms;
// marketing offers/ads tick is separate + optional and never blocks order/signup.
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

describe("Safe consent: updates required, marketing optional", () => {
  it("guest order without update tick is rejected, no order created (marketing tick alone not enough)", async () => {
    const before = await Order.countDocuments();
    for (const body of [
      { address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] },
      { address: addr, paymentMethod: "COD", updateConsent: false, marketingConsent: true, items: [{ productId: String(product._id), quantity: 1 }] },
    ]) {
      const r = await request(app).post("/api/guest/orders").send(body);
      expect(r.status).toBe(400);
      expect(r.body.message).toContain("অর্ডার আপডেট ও শর্তের বক্সে টিক দিন");
      expect(r.body.message).toContain("tick the order updates and terms box");
    }
    expect(await Order.countDocuments()).toBe(before);
  });

  it("guest order with update tick but NO marketing tick succeeds, marketing stored false", async () => {
    const r = await request(app).post("/api/guest/orders").send({
      address: addr, paymentMethod: "COD", updateConsent: true,
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    const inDb: any = await Order.findOne({ orderNumber: r.body.data.orderNumber });
    expect(inDb.updateConsent).toBe(true);
    expect(inDb.marketingConsent).toBe(false);
  });

  it("guest order with both ticks records marketing consent true", async () => {
    const r = await request(app).post("/api/guest/orders").send({
      address: { ...addr, phone: "01812345678" }, paymentMethod: "COD",
      updateConsent: true, marketingConsent: true,
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    const inDb: any = await Order.findOne({ orderNumber: r.body.data.orderNumber });
    expect(inDb.marketingConsent).toBe(true);
  });

  it("signup without update tick rejected; with update tick only succeeds, marketing false", async () => {
    const bad = await request(app).post("/api/auth/register").send({
      name: "Safe Consent", email: "safeconsent@example.com", password: "secret123", marketingConsent: true });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain("অ্যাকাউন্ট আপডেট ও শর্তের বক্সে টিক দিন");
    const ok = await request(app).post("/api/auth/register").send({
      name: "Safe Consent", email: "safeconsent@example.com", password: "secret123", updateConsent: true });
    expect(ok.status).toBe(201);
    const u: any = await User.findOne({ email: "safeconsent@example.com" }).lean();
    expect(u.updateConsent).toBe(true);
    expect(u.marketingConsent).toBe(false);
  });

  it("UI: required update checkbox + optional marketing checkbox (checkout client/guest, register)", () => {
    for (const panel of ["client", "guest"]) {
      const src = fs.readFileSync(path.join(__dirname, "..", "..", panel, "src/app/checkout/page.tsx"), "utf8");
      expect(src).toContain('type="checkbox" required checked={updateConsent}');
      expect(src).toContain('type="checkbox" checked={marketingConsent}');
      expect(src).toContain("অর্ডার আপডেট (কনফার্মেশন, ডেলিভারি ও পেমেন্টের খবর) পেতে ও শর্তে সম্মতি দিচ্ছি *");
      expect(src).toContain("সম্মতি দিচ্ছি (ঐচ্ছিক)");
      expect(src).toContain("preferences (optional)");
      expect(src).not.toContain("offers and ads consent box to place your order");
    }
    const reg = fs.readFileSync(path.join(__dirname, "..", "..", "client/src/app/register/page.tsx"), "utf8");
    expect(reg).toContain('required type="checkbox" checked={updateConsent}');
    expect(reg).toContain('type="checkbox" checked={marketingConsent}');
    expect(reg).toContain("অ্যাকাউন্ট আপডেট (OTP, অর্ডার ও ডেলিভারির খবর) পেতে ও শর্তে সম্মতি দিচ্ছি *");
    expect(reg).toContain("সম্মতি দিচ্ছি (ঐচ্ছিক)");
  });
});
