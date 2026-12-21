import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", opToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  const created = await request(app).post("/api/admin/operators").set(auth(adminToken))
    .send({ name: "Op Test", email: "op@test.shop", password: "Operator123" });
  expect(created.status).toBe(201);
  opToken = (await request(app).post("/api/auth/login").send({ email: "op@test.shop", password: "Operator123" })).body.token;
  expect(opToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Operator power = everything except Dashboard, Statement, Settings", () => {
  it("can use Products/Orders/Customers/Ledger/Categories/Coupons/Reminders/Marketing", async () => {
    for (const url of ["/api/admin/products", "/api/admin/orders", "/api/admin/customers",
      "/api/admin/customers/export.csv", "/api/admin/ledger", "/api/admin/categories",
      "/api/admin/coupons", "/api/admin/reminders", "/api/admin/settings/marketing",
      "/api/admin/marketing/audience", "/api/admin/marketing/export.csv", "/api/admin/search?q=a"]) {
      const r = await request(app).get(url).set(auth(opToken));
      expect(r.status, url).toBe(200);
    }
    const mkt = await request(app).post("/api/admin/settings/marketing").set(auth(opToken)).send({});
    expect(mkt.status).toBe(200);
  });

  it("can change order Paid/Due and delete a coupon", async () => {
    const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 2 } });
    const order = await request(app).post("/api/guest/orders").send({
      address: { fullName: "Guest Op", phone: "01712345678", area: "Halishahar L Block", details: "House 1" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }],
    });
    expect(order.status).toBe(201);
    const list = await request(app).get("/api/admin/orders").set(auth(opToken));
    const found = list.body.data.find((o: any) => o.orderNumber === order.body.data.orderNumber);
    const pay = await request(app).patch(`/api/admin/orders/${found._id}/payment`).set(auth(opToken))
      .send({ paymentStatus: "Paid", paidAmount: found.total });
    expect(pay.status).toBe(200);
    expect(pay.body.data.paymentStatus).toBe("Paid");

    const coupon = await request(app).post("/api/admin/coupons").set(auth(opToken))
      .send({ code: "OPTEST5", discountType: "percent", discountValue: 5 });
    expect(coupon.status).toBe(201);
    const del = await request(app).delete(`/api/admin/coupons/${coupon.body.data._id}`).set(auth(opToken));
    expect(del.status).toBe(200);
  });

  it("cannot use Dashboard, Statement or Settings", async () => {
    const blocked: [string, string, any?][] = [
      ["get", "/api/admin/stats"],
      ["get", "/api/admin/statements/preview?period=monthly"],
      ["post", "/api/admin/statements/send", { period: "monthly" }],
      ["post", "/api/admin/settings/notifications", { notificationEmail: "x@y.com" }],
      ["post", "/api/admin/settings/payment-methods", { methods: { COD: true } }],
      ["post", "/api/admin/settings/delivery-areas", { areas: [] }],
      ["post", "/api/admin/settings/payment-qr", {}],
      ["get", "/api/admin/operators"],
      ["get", "/api/admin/backup"],
      ["get", "/api/admin/email-logs"],
    ];
    for (const [method, url, body] of blocked) {
      const r = await (request(app) as any)[method](url).set(auth(opToken)).send(body || {});
      expect(r.status, `${method} ${url}`).toBe(403);
    }
  });
});
