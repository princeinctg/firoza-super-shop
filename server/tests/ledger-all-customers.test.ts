import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User } from "../src/models";
let mongod: any, app: any, adminToken = "";
beforeAll(async () => {
  mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri()); await seedAll(); app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
});
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });
describe("ledger all customers email + guest (King)", () => {
  it("shows registered email customer with no order + guest customer, merged by phone", async () => {
    const p: any = await Product.findOne({ physicalStock: { $gt: 5 } }).lean();
    // registered email customer, never ordered
    await User.create({ name: "No Order Email", email: "noorder@example.com", phone: "01799999999", password: "x", role: "customer" });
    // guest order (with guest email in address)
    const g = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "Guest Buyer", phone: "01888888888", email: "guestbuyer@example.com", area: "Halishahar", details: "House 1" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }] });
    expect(g.status).toBe(201);
    // guest order using the registered customer's phone -> merges, no duplicate
    const g2 = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "No Order Email", phone: "01799999999", area: "Halishahar", details: "House 2" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }] });
    expect(g2.status).toBe(201);
    const pay = await request(app).patch(`/api/admin/orders/${g.body.data._id}/payment`)
      .set("Authorization", `Bearer ${adminToken}`).send({ paymentStatus: "Paid", paidMethod: "SureCash" });
    expect(pay.status).toBe(200); expect(pay.body.data.paidMethod).toBe("SureCash");
    const led = await request(app).get("/api/admin/ledger").set("Authorization", `Bearer ${adminToken}`);
    expect(led.status).toBe(200);
    const cs = led.body.data.customers;
    const emailCust = cs.filter((c: any) => c.email === "noorder@example.com");
    expect(emailCust).toHaveLength(1); // merged, not duplicated
    expect(emailCust[0].isGuest).toBe(false);
    expect(emailCust[0].orders).toBe(1);
    const guest = cs.find((c: any) => c.phone === "01888888888");
    expect(guest).toBeTruthy(); expect(guest.isGuest).toBe(true);
    expect(guest.email).toBe("guestbuyer@example.com");
    expect(guest.paidMethods).toEqual([expect.objectContaining({ method: "SureCash", orders: 1 })]);
    expect(led.body.data.paidByMethod).toEqual(expect.arrayContaining([expect.objectContaining({ method: "SureCash" })]));
    // seeded demo customer (email, maybe no orders) also present
    expect(cs.some((c: any) => c.email === "customer@firoza.shop" && !c.isGuest)).toBe(true);
    expect(led.body.data.totals.registeredCustomers).toBeGreaterThanOrEqual(2);
    expect(led.body.data.totals.guestCustomers).toBeGreaterThanOrEqual(1);
    expect(led.body.data.totals.customers).toBe(cs.length);
  });
});
