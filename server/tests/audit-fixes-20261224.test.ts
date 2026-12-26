import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Coupon, Order, Product } from "../src/models";

// King overnight audit 2026-12-24: coupon guest<->account identity,
// paid-order cancel block, taxonomy existence.
let mongo: MongoMemoryServer, app: any, adminToken = "", custToken = "";
const auth = () => ({ Authorization: `Bearer ${adminToken}` });
const addr = (phone: string) => ({ fullName: "Audit Buyer", phone, area: "Halishahar", details: "House 1, Road 2" });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  const reg = await request(app).post("/api/auth/register")
    .send({ name: "Audit Cust", email: "audit-cust@example.com", phone: "01799999999", password: "secret123", confirmPassword: "secret123", updateConsent: true, marketingConsent: true });
  custToken = reg.body.token || (await request(app).post("/api/auth/login")
    .send({ email: "audit-cust@example.com", password: "secret123" })).body.token;
  expect(adminToken && custToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("overnight audit fixes", () => {
  it("once-in-life coupon cannot be reused guest -> account with same phone", async () => {
    const p: any = await Product.findOne().lean();
    const prod: any = await Product.create({ name: "Audit Coupon Prod", slug: "audit-coupon-prod", category: p.category, price: 1000, physicalStock: 20, images: ["https://example.com/a.jpg"] });
    await Coupon.create({ code: "AUDITONCE", discountType: "percent", discountValue: 10, isActive: true, isVisible: false });
    const guest = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, address: addr("01799999999"), paymentMethod: "COD", couponCode: "AUDITONCE", items: [{ productId: String(prod._id), quantity: 1 }] });
    expect(guest.status).toBe(201);
    const logged = await request(app).post("/api/orders").set("Authorization", `Bearer ${custToken}`)
      .send({ updateConsent: true, address: addr("01799999999"), paymentMethod: "COD", couponCode: "AUDITONCE", items: [{ productId: String(prod._id), quantity: 1 }] });
    expect(logged.status).toBe(400);
    expect(logged.body.message).toMatch(/once in life/);
  });

  it("paid order cancels within 24h with refund Pending (King 2026-12-26)", async () => {
    const p: any = await Product.findOne().lean();
    const cust: any = await mongoose.connection.collection("users").findOne({ email: "audit-cust@example.com" });
    const paid: any = await Order.create({
      orderNumber: "FSS-AUDITPAID", user: cust._id, items: [{ product: p._id, name: p.name, price: 100, quantity: 1 }],
      subtotal: 100, total: 140, deliveryCharge: 40, paymentMethod: "COD", paymentStatus: "Paid", paidAmount: 140, dueAmount: 0,
      address: addr("01799999999"), status: "Confirmed",
    });
    const r = await request(app).post(`/api/orders/${paid._id}/cancel`).set("Authorization", `Bearer ${custToken}`).send({ reason: "changed mind" });
    expect(r.status).toBe(200);
    expect(r.body.data.cancellation.refundStatus).toBe("Pending");
    expect((await Order.findById(paid._id) as any).status).toBe("Cancelled");

    const guestPaid: any = await Order.create({
      orderNumber: "FSS-AUDITGUESTPAID", isGuest: true, guestName: "G", guestPhone: "01788888888",
      items: [{ product: p._id, name: p.name, price: 100, quantity: 1 }],
      subtotal: 100, total: 140, deliveryCharge: 40, paymentMethod: "COD", paymentStatus: "Paid", paidAmount: 140, dueAmount: 0,
      address: addr("01788888888"), status: "Pending",
    });
    const g = await request(app).post("/api/guest/orders/cancel")
      .send({ orderNumber: "FSS-AUDITGUESTPAID", phone: "01788888888", reason: "changed mind" });
    expect(g.status).toBe(200);
    expect(g.body.data.cancellation.refundStatus).toBe("Pending");
    expect((await Order.findById(guestPaid._id) as any).status).toBe("Cancelled");
  });

  it("product with fake category/brand id is rejected; Bangla-only brand name gets a slug", async () => {
    const fake = new mongoose.Types.ObjectId();
    const r = await request(app).post("/api/admin/products").set(auth())
      .send({ name: "Fake Cat Prod", category: String(fake), price: 100, physicalStock: 1, images: ["https://example.com/a.jpg"] });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/Category/);
    const b = await request(app).post("/api/admin/brands").set(auth()).send({ name: "বাংলা ব্র্যান্ড" });
    expect(b.status).toBe(201);
    expect(b.body.data.slug).toMatch(/^brand-/);
  });
});
