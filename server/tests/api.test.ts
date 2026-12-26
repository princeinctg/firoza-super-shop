import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

let mongo: MongoMemoryServer, app: any, customerToken = "", adminToken = "", productId = "", orderId = "";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Firoza Super Shop API", () => {
  it("health + 24 categories, no fresh categories", async () => {
    const h = await request(app).get("/api/health"); expect(h.status).toBe(200);
    const c = await request(app).get("/api/categories");
    expect(c.body.data.length).toBe(24);
    expect(JSON.stringify(c.body.data).toLowerCase()).not.toMatch(/fresh fish|vegetable/);
  });
  it("products list + search", async () => {
    const p = await request(app).get("/api/products?limit=30");
    expect(p.body.data.length).toBeGreaterThanOrEqual(20);
    productId = p.body.data[0]._id;
    expect(p.body.data[0].availableStock).toBeDefined();
    expect(p.body.data[0].purchasePrice).toBeUndefined();
    const s = await request(app).get("/api/products?search=ferrero");
    expect(s.body.data.length).toBeGreaterThanOrEqual(1);
  });
  it("register + dev OTP verify + login", async () => {
    const r = await request(app).post("/api/auth/register").send({ name: "Test User", email: "test@firoza.shop", password: "secret123", confirmPassword: "secret123", updateConsent: true, marketingConsent: true });
    expect(r.status).toBe(201); expect(r.body.devOtp).toMatch(/^\d{6}$/);
    const bad = await request(app).post("/api/auth/verify-otp").send({ email: "test@firoza.shop", code: "000000" });
    expect(bad.status).toBe(400);
    const v = await request(app).post("/api/auth/verify-otp").send({ email: "test@firoza.shop", code: r.body.devOtp });
    expect(v.status).toBe(200); expect(v.body.user.emailVerified).toBe(true);
    const dup = await request(app).post("/api/auth/register").send({ name: "X Y", email: "test@firoza.shop", password: "secret123", updateConsent: true, marketingConsent: true });
    expect(dup.status).toBe(409);
    const login = await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(login.status).toBe(200); customerToken = login.body.token;
    const admin = await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" });
    adminToken = admin.body.token; expect(admin.body.user.role).toBe("admin");
  });
  it("google without keys redirects with honest error, not 501", async () => {
    const g = await request(app).get("/api/auth/google");
    expect(g.status).toBe(302);
    expect(g.headers.location).toContain("error=google_not_configured");
  });
  it("cart + coupon + COD checkout reserves stock", async () => {
    const before: any = await Product.findById(productId);
    const cart = await request(app).post("/api/cart").set("Authorization", `Bearer ${customerToken}`).send({ productId, quantity: 2 });
    expect(cart.status).toBe(200); expect(cart.body.data.subtotal).toBeGreaterThan(0);
    const order = await request(app).post("/api/orders").set("Authorization", `Bearer ${customerToken}`)
      .send({ updateConsent: true, marketingConsent: true, address: { fullName: "Demo", phone: "01800000000", area: "Dhanmondi", details: "House 1, Road 2" }, paymentMethod: "COD" });
    expect(order.status).toBe(201); orderId = order.body.data._id;
    expect(order.body.data.status).toBe("Pending");
    const after: any = await Product.findById(productId);
    expect(after.reservedStock).toBe(before.reservedStock + 2);
  });
  it("cancel releases reserved stock", async () => {
    const before: any = await Product.findById(productId);
    const c = await request(app).post(`/api/orders/${orderId}/cancel`).set("Authorization", `Bearer ${customerToken}`).send({ reason: "test" });
    expect(c.status).toBe(200); expect(c.body.data.status).toBe("Cancelled");
    const after: any = await Product.findById(productId);
    expect(after.reservedStock).toBe(before.reservedStock - 2);
  });
  it("oversell blocked", async () => {
    const p: any = await Product.findById(productId);
    const r = await request(app).post("/api/orders").set("Authorization", `Bearer ${customerToken}`)
      .send({ updateConsent: true, marketingConsent: true, address: { fullName: "D", phone: "01", details: "x" }, items: [{ productId, quantity: p.physicalStock + 100 }] });
    expect(r.status).toBe(400);
  });
  it("admin guard + stats + stock in", async () => {
    const denied = await request(app).get("/api/admin/stats").set("Authorization", `Bearer ${customerToken}`);
    expect(denied.status).toBe(403);
    const stats = await request(app).get("/api/admin/stats").set("Authorization", `Bearer ${adminToken}`);
    expect(stats.status).toBe(200); expect(stats.body.data.totalProducts).toBeGreaterThanOrEqual(20);
    const stock = await request(app).post(`/api/admin/products/${productId}/stock`).set("Authorization", `Bearer ${adminToken}`).send({ type: "StockIn", quantity: 5 });
    expect(stock.status).toBe(200);
  });
  it("AI agent answers product price/stock from DB", async () => {
    const r = await request(app).post("/api/agent/chat").send({ message: "Ferrero Rocher price?" });
    expect(r.status).toBe(200);
    expect(r.body.reply).toMatch(/Ferrero/);
    expect(r.body.reply).toMatch(/৳/);
    expect(r.body.escalated).toBe(false);
  });
  it("AI agent escalates unknown question to owner", async () => {
    const r = await request(app).post("/api/agent/chat").send({ message: "I want to complain about a damaged parcel, refund please", phone: "01711111111" });
    expect(r.status).toBe(200);
    expect(r.body.escalated).toBe(true);
    expect(r.body.reply).toMatch(/Zakaria Islam Farhan/);
  });
  it("WhatsApp webhook verify + status honest when unconfigured", async () => {
    const s = await request(app).get("/api/whatsapp/status");
    expect(s.body.configured).toBe(false);
    expect(s.body.ownerNumberSet).toBe(false);
    const v = await request(app).get("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123");
    expect(v.status).toBe(403);
  });
  it("admin order flow to Delivered deducts physical stock", async () => {
    const order = await request(app).post("/api/orders").set("Authorization", `Bearer ${customerToken}`)
      .send({ updateConsent: true, marketingConsent: true, address: { fullName: "Demo", phone: "01812345678", area: "Dhanmondi", details: "House 1, Road 2" }, items: [{ productId, quantity: 1 }] });
    const before: any = await Product.findById(productId);
    const upd = await request(app).patch(`/api/admin/orders/${order.body.data._id}/status`).set("Authorization", `Bearer ${adminToken}`).send({ status: "Delivered" });
    expect(upd.status).toBe(200); expect(upd.body.data.paymentStatus).toBe("Paid");
    const after: any = await Product.findById(productId);
    expect(after.physicalStock).toBe(before.physicalStock - 1);
    expect(after.soldCount).toBe(before.soldCount + 1);
  });
});
