import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", product: any;
const addr = { fullName: "Guest Rahim", phone: "01712345678", area: "Dhanmondi", details: "House 1, Road 2" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  expect(adminToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Visa / Mastercard payment methods", () => {
  it("COD + Bangla QR only by default; admin can turn card methods on", async () => {
    const r = await request(app).get("/api/settings/payment-methods");
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ COD: true, BanglaQR: true, Visa: false, Mastercard: false, OKWallet: false, bKash: false });
    const on = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: true, BanglaQR: true, Visa: true, Mastercard: true, OKWallet: true } });
    expect(on.status).toBe(200);
    expect(on.body.data.Visa).toBe(true);
  });

  it.each(["Visa", "Mastercard", "OKWallet"])("%s guest order stays Pending/Unpaid, never fake Paid, no card data stored", async (method) => {
    const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: method,
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.paymentMethod).toBe(method);
    expect(r.body.data.paymentStatus).toBe("Pending");
    expect(r.body.data.paidAmount).toBe(0);
    expect(r.body.data.dueAmount).toBe(r.body.data.total);
    expect(r.body.data.status).toBe("Pending");
    expect(JSON.stringify(r.body)).not.toMatch(/cardNumber|cvv/i);
  });

  it("admin toggle off Visa rejects order, restore works", async () => {
    const off = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: true, Visa: false, Mastercard: true } });
    expect(off.status).toBe(200);
    expect(off.body.data.Visa).toBe(false);
    const rejected = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "Visa",
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.message).toMatch(/unavailable/i);
    const back = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: true, Visa: true, Mastercard: true } });
    expect(back.body.data.Visa).toBe(true);
  });
});
