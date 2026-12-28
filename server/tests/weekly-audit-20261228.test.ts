import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order } from "../src/models";

// Weekly audit 2026-12-28 regressions.
let mongo: MongoMemoryServer, app: any, adminToken = "", product: any;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  expect(adminToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });
const auth = () => ({ Authorization: `Bearer ${adminToken}` });

describe("weekly audit 2026-12-28", () => {
  it("stock adjustment works (was ReferenceError crash)", async () => {
    const r = await request(app).post(`/api/admin/products/${product._id}/stock`)
      .set(auth()).send({ type: "StockIn", quantity: 3 });
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
  });
  it("payment methods default COD + Bangla QR only, bKash order rejected", async () => {
    const view = await request(app).get("/api/settings/payment-methods");
    expect(view.body.data).toMatchObject({ COD: true, BanglaQR: true, bKash: false, Visa: false });
    const r = await request(app).post("/api/guest/orders").send({
      updateConsent: true, marketingConsent: true,
      address: { fullName: "Guest Rahim", phone: "01712345678", area: "Dhanmondi", details: "House 1, Road 2" },
      paymentMethod: "bKash", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(400);
  });
  it("Refunded needs reference on status and payment routes", async () => {
    const o: any = await Order.create({
      orderNumber: "WA28-1", items: [], subtotal: 100, total: 100,
      paymentMethod: "BanglaQR", paymentStatus: "Paid", paidAmount: 100,
      status: "Delivered", address: { fullName: "T", phone: "01712345678", details: "x" } });
    const noRef = await request(app).patch(`/api/admin/orders/${o._id}/status`)
      .set(auth()).send({ status: "Refunded" });
    expect(noRef.status).toBe(400);
    const noRefPay = await request(app).patch(`/api/admin/orders/${o._id}/payment`)
      .set(auth()).send({ paymentStatus: "Refunded" });
    expect(noRefPay.status).toBe(400);
    const ok = await request(app).patch(`/api/admin/orders/${o._id}/status`)
      .set(auth()).send({ status: "Refunded", refundReference: "TRX123" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.paymentStatus).toBe("Refunded");
  });
});
