import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", first: any, second: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  const admin: any = await User.findOne({ role: "admin" });
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: admin.email, password: process.env.ADMIN_PASSWORD || "Admin123" })).body.token
    || (await request(app).post("/api/auth/login")
      .send({ email: admin.email, password: "admin123" })).body.token;
  for (const [name, email, phone] of [
    ["First Customer", "first-serial@example.com", "01711111111"],
    ["Second Customer", "second-serial@example.com", "01722222222"],
  ]) await request(app).post("/api/auth/register")
    .send({ name, email, phone, password: "secret123", updateConsent: true });
  first = await User.findOne({ email: "first-serial@example.com" });
  second = await User.findOne({ email: "second-serial@example.com" });
  // Oldest joined = serial #1 regardless of list display order.
  await User.updateOne({ _id: first._id }, { $set: { createdAt: new Date("2026-12-20T00:00:00Z") } });
  await User.updateOne({ _id: second._id }, { $set: { createdAt: new Date("2026-12-22T00:00:00Z") } });
  const product: any = await Product.findOne({ isActive: true }).sort({ price: 1 });
  await Order.create({ orderNumber: "SER-G1", user: null, guestName: "Guest One",
    guestPhone: "01733333333",
    items: [{ product: product._id, name: product.name, price: product.price, quantity: 1 }],
    subtotal: product.price, total: product.price, deliveryCharge: 0,
    address: { fullName: "Guest One", phone: "01733333333", area: "Halishahar", details: "House 2" },
    paymentStatus: "Unpaid", status: "Pending", paymentMethod: "COD" });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: customer count + account serial number", () => {
  it("list: stable serial by joined date, totals, guest G-serial", async () => {
    const r = await request(app).get("/api/admin/customers").set(auth(adminToken));
    expect(r.status).toBe(200);
    const rows = r.body.data;
    const a = rows.find((c: any) => c.email === "first-serial@example.com");
    const b = rows.find((c: any) => c.email === "second-serial@example.com");
    const g = rows.find((c: any) => c.isGuest);
    expect(b.serial).toBe(a.serial + 1);
    expect(a.totalCustomers).toBeGreaterThanOrEqual(2); expect(a.totalGuests).toBeGreaterThanOrEqual(1);
    expect(String(g.serial)).toMatch(/^G\d+$/);
  });
  it("search keeps original serial; detail shows serial + total", async () => {
    const r = await request(app).get("/api/admin/customers?search=" + encodeURIComponent("#" + ((await request(app).get("/api/admin/customers").set(auth(adminToken))).body.data.find((c: any) => c.email === "second-serial@example.com").serial))).set(auth(adminToken));
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0].email).toBe("second-serial@example.com");
    expect(r.body.data[0].serial).toBeGreaterThan(1);
    const d = await request(app).get(`/api/admin/customers/${second._id}`).set(auth(adminToken));
    expect(d.status).toBe(200);
    expect(d.body.data.customer.serial).toBe(r.body.data[0].serial);
    expect(d.body.data.customer.totalCustomers).toBeGreaterThanOrEqual(2);
  });
  it("admin + operator UI show total count and serial badge", () => {
    for (const panel of ["admin", "operator"]) {
      const list = readFileSync(`../${panel}/src/app/customers/page.tsx`, "utf8");
      const detail = readFileSync(`../${panel}/src/app/customers/[id]/page.tsx`, "utf8");
      expect(list).toContain("Total customers");
      expect(list).toContain("#{c.serial");
      expect(detail).toContain("Customer serial");
    }
  });
});
