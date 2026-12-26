import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any, order: any, adminToken = "", custToken = "";
const addr = { fullName: "Slip Rahim", phone: "01712345678", district: "Dhaka", area: "Dhanmondi", details: "House 1, Road 2" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  custToken = (await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
  const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
  order = r.body.data;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Due/Paid slip + cost history", () => {
  it("admin selects Due (partial paid) -> slip shows DUE amounts", async () => {
    const partial = Math.floor(order.total / 2);
    const r = await request(app).patch(`/api/admin/orders/${order._id}/payment`)
      .set("Authorization", `Bearer ${adminToken}`).send({ paymentStatus: "Due", paidAmount: partial });
    expect(r.status).toBe(200);
    expect(r.body.data.paymentStatus).toBe("Due");
    expect(r.body.data.paidAmount).toBe(partial);
    expect(r.body.data.dueAmount).toBe(order.total - partial);
    expect(r.body.slip.slipType).toBe("DUE");
    const slip = await request(app).post("/api/guest/orders/slip").send({ orderNumber: order.orderNumber, phone: addr.phone, reason: "test cancel" });
    expect(slip.status).toBe(200); expect(slip.body.data.dueAmount).toBe(order.total - partial);
    expect(slip.body.data.items[0].purchasePrice).toBeUndefined();
    const wrong = await request(app).post("/api/guest/orders/slip").send({ orderNumber: order.orderNumber, phone: "01999999999" });
    expect(wrong.status).toBe(404);
  });
  it("guest cost history by phone shows paid/due/unpaid summary", async () => {
    const r = await request(app).post("/api/guest/orders/history").send({ phone: "+8801712345678", orderNumber: order.orderNumber });
    expect(r.status).toBe(200);
    expect(r.body.data.summary.dueOrders).toBe(1);
    expect(r.body.data.summary.dueAmount).toBeGreaterThan(0);
    expect(r.body.data.summary.paidAmount).toBeGreaterThan(0);
  });
  it("admin selects Paid -> slip PAID, due zero; invalid status rejected", async () => {
    const bad = await request(app).patch(`/api/admin/orders/${order._id}/payment`).set("Authorization", `Bearer ${adminToken}`).send({ paymentStatus: "Whatever" });
    expect(bad.status).toBe(400);
    const r = await request(app).patch(`/api/admin/orders/${order._id}/payment`).set("Authorization", `Bearer ${adminToken}`).send({ paymentStatus: "Paid" });
    expect(r.body.data.paidAmount).toBe(order.total); expect(r.body.data.dueAmount).toBe(0);
    expect(r.body.slip.slipType).toBe("PAID");
    const hist = await request(app).post("/api/guest/orders/history").send({ phone: addr.phone, orderNumber: order.orderNumber });
    expect(hist.body.data.summary.paidOrders).toBe(1); expect(hist.body.data.summary.dueAmount).toBe(0);
  });
  it("admin ledger + stats payment summary with percents", async () => {
    const led = await request(app).get("/api/admin/ledger").set("Authorization", `Bearer ${adminToken}`);
    expect(led.status).toBe(200);
    expect(led.body.data.totals.paid).toBeGreaterThan(0);
    expect(led.body.data.totals.paidPercent).toBeGreaterThan(0);
    expect(led.body.data.customers.length).toBeGreaterThan(0);
    const noAuth = await request(app).get("/api/admin/ledger");
    expect(noAuth.status).toBe(401);
    const stats = await request(app).get("/api/admin/stats?days=30").set("Authorization", `Bearer ${adminToken}`);
    expect(stats.body.data.paymentSummary.paidPercent).toBeGreaterThan(0);
  });
  it("customer profile picture upload saves avatar (base64 fallback in test)", async () => {
    // 1x1 transparent PNG
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    const noAuth = await request(app).post("/api/auth/profile/picture").send({ dataUrl: png });
    expect(noAuth.status).toBe(401);
    const r = await request(app).post("/api/auth/profile/picture").set("Authorization", `Bearer ${custToken}`).send({ dataUrl: png });
    expect(r.status).toBe(200); expect(r.body.avatar).toBeTruthy(); expect(r.body.user.avatar).toBe(r.body.avatar);
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${custToken}`);
    expect(me.body.user.avatar).toBe(r.body.avatar);
    const bad = await request(app).post("/api/auth/profile/picture").set("Authorization", `Bearer ${custToken}`).send({ dataUrl: "data:image/png;base64,AAAA" });
    expect(bad.status).toBe(400);
  });
  it("logged-in customer history + slip endpoints work", async () => {
    const o = await request(app).post("/api/orders").set("Authorization", `Bearer ${custToken}`)
      .send({ updateConsent: true, marketingConsent: true, address: { ...addr, phone: "01812345678" }, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(o.status).toBe(201);
    const hist = await request(app).get("/api/orders/history").set("Authorization", `Bearer ${custToken}`);
    expect(hist.status).toBe(200); expect(hist.body.data.summary.unpaidOrders).toBeGreaterThanOrEqual(1);
    const slip = await request(app).get(`/api/orders/${o.body.data._id}/slip`).set("Authorization", `Bearer ${custToken}`);
    expect(slip.status).toBe(200); expect(slip.body.data.orderNumber).toBe(o.body.data.orderNumber);
  });
});
