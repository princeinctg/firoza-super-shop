import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order, Coupon } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", product: any;
const addr = { fullName: "Audit Rahim", phone: "01712345679", area: "Halishahar", details: "House 1, Road 2" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  product = await Product.findOne({ isActive: true, discountPrice: { $exists: false } }).sort({ price: 1 })
    || await Product.findOne({ isActive: true }).sort({ price: 1 });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("bug audit fixes", () => {
  it("search with regex metachars does not crash server", async () => {
    const r = await request(app).get("/api/products?search=%5B");
    expect(r.status).toBe(200);
    const h = await request(app).get("/api/health");
    expect(h.status).toBe(200);
    const bad = await request(app).get("/api/orders/not-an-id").set("Authorization", `Bearer ${adminToken}`);
    expect([400, 404]).toContain(bad.status);
  });
  it("guest history requires order number + phone (no phone-only leak)", async () => {
    const noProof = await request(app).post("/api/guest/orders/history").send({ phone: addr.phone });
    expect(noProof.status).toBe(400);
  });
  it("newsletter stores email, rejects invalid", async () => {
    expect((await request(app).post("/api/newsletter").send({ email: "bad" })).status).toBe(400);
    expect((await request(app).post("/api/newsletter").send({ email: "audit@example.com" })).status).toBe(200);
  });
  it("invalid status transition rejected; cancel releases coupon", async () => {
    const before = (await Coupon.findOne({ code: "FIROZA5" }) as any).usedCount;
    const full: any = await Product.findOne({ isActive: true, $expr: { $gte: ["$physicalStock", 5] } }).sort({ price: 1 });
    const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", couponCode: "FIROZA5",
      items: [{ productId: String(full._id), quantity: 1 }],
    });
    // coupon may be rejected if product discounted; then order without coupon
    const order = r.status === 201 ? r.body.data
      : (await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(full._id), quantity: 1 }] })).body.data;
    expect(order.orderNumber).toBeTruthy();
    const jump = await request(app).patch(`/api/admin/orders/${order._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`).send({ status: "Refunded" });
    expect(jump.status).toBe(400);
    const cancel = await request(app).post("/api/guest/orders/cancel").send({ orderNumber: order.orderNumber, phone: addr.phone, reason: "test cancel" });
    expect(cancel.status).toBe(200);
    if (r.status === 201) {
      const after = (await Coupon.findOne({ code: "FIROZA5" }) as any).usedCount;
      expect(after).toBe(before);
    }
    const revive = await request(app).patch(`/api/admin/orders/${order._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`).send({ status: "Delivered" });
    expect(revive.status).toBe(400);
    const hist = await request(app).post("/api/guest/orders/history").send({ phone: addr.phone, orderNumber: order.orderNumber });
    expect(hist.status).toBe(200);
  });
  it("public product hides internal stock fields", async () => {
    const r = await request(app).get("/api/products?limit=1");
    expect(r.body.data[0].physicalStock).toBeUndefined();
    expect(r.body.data[0].purchasePrice).toBeUndefined();
    expect(typeof r.body.data[0].availableStock).toBe("number");
  });
  it("whatsapp webhook without app secret is not open", async () => {
    const r = await request(app).post("/api/whatsapp/webhook").send({ entry: [] });
    expect([403, 503]).toContain(r.status);
  });
});
