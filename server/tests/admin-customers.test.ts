import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", custId = "";
const guestAddr = { fullName: "Guest Karim", phone: "01812345678", area: "Mirpur", details: "House 5, Road 3" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  const cust: any = await User.findOne({ email: "customer@firoza.shop" });
  custId = String(cust._id);
  cust.phone = "01712345678"; cust.avatar = "https://example.com/pic.png";
  cust.addresses.push({ label: "Home", fullName: cust.name, phone: "01712345678", area: "Dhanmondi", details: "House 1, Road 2", isDefault: true });
  await cust.save();
  const product: any = await Product.findOne({ isActive: true }).sort({ price: 1 });
  const custToken = (await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
  await request(app).post("/api/orders").set("Authorization", `Bearer ${custToken}`)
    .send({ updateConsent: true, marketingConsent: true, address: { fullName: cust.name, phone: "01712345678", area: "Dhanmondi", details: "House 1, Road 2" }, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
  await request(app).post("/api/guest/orders")
    .send({ updateConsent: true, marketingConsent: true, address: guestAddr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 2 }] });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

const noSecrets = (body: any) => {
  const text = JSON.stringify(body);
  expect(text).not.toContain("passwordHash");
  expect(text).not.toContain("googleId");
  expect(text).not.toContain("codeHash");
  expect(text).not.toContain("Customer123");
};

describe("Admin customer directory + detail", () => {
  it("requires admin auth", async () => {
    expect((await request(app).get("/api/admin/customers")).status).toBe(401);
    expect((await request(app).get(`/api/admin/customers/${custId}`)).status).toBe(401);
  });
  it("lists registered + guest customers with registration info and paid/due, no secrets", async () => {
    const r = await request(app).get("/api/admin/customers").set("Authorization", `Bearer ${adminToken}`);
    expect(r.status).toBe(200); noSecrets(r.body);
    const reg = r.body.data.find((c: any) => c.id === custId);
    expect(reg).toBeTruthy();
    expect(reg.email).toBe("customer@firoza.shop");
    expect(reg.phone).toBe("01712345678");
    expect(reg.avatar).toContain("pic.png");
    expect(reg.area).toBe("Dhanmondi");
    expect(reg.address).toContain("House 1");
    expect(reg.orders).toBeGreaterThanOrEqual(1);
    expect(reg.pendingOrders).toBeGreaterThanOrEqual(1);
    expect(reg.unpaidOrders).toBeGreaterThanOrEqual(1);
    expect(reg.paidOrders).toBe(0);
    expect(reg.dueOrders).toBe(0);
    expect(reg.due).toBe(0); // unpaid is not double-counted as due
    expect(reg.unpaid).toBeGreaterThan(0);
    expect(reg.total).toBeGreaterThan(0);
    const guest = r.body.data.find((c: any) => c.isGuest && c.phone === "01812345678");
    expect(guest).toBeTruthy(); expect(guest.name).toBe("Guest Karim"); expect(guest.area).toBe("Mirpur");
    const search = await request(app).get("/api/admin/customers?search=mirpur").set("Authorization", `Bearer ${adminToken}`);
    expect(search.body.data.some((c: any) => c.phone === "01812345678")).toBe(true);
  });
  it("detail shows profile, addresses, order history and summary, no secrets", async () => {
    const r = await request(app).get(`/api/admin/customers/${custId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(r.status).toBe(200); noSecrets(r.body);
    expect(r.body.data.customer.email).toBe("customer@firoza.shop");
    expect(r.body.data.customer.addresses.length).toBeGreaterThanOrEqual(1);
    expect(r.body.data.customer.addresses[0].area).toBe("Dhanmondi");
    expect(r.body.data.customer.address).toContain("House 1");
    expect(r.body.data.orders.length).toBeGreaterThanOrEqual(1);
    expect(r.body.data.orders[0].items[0].purchasePrice).toBeUndefined();
    expect(r.body.data.summary.total).toBeGreaterThan(0);
    expect(r.body.data.summary.due + r.body.data.summary.unpaid).toBeGreaterThan(0);
    expect(r.body.data.summary.pendingOrders).toBeGreaterThanOrEqual(1);
    expect(r.body.data.summary.unpaidOrders).toBeGreaterThanOrEqual(1);
    expect(r.body.data.summary.orders).toBe(r.body.data.orders.length);
  });
  it("downloads customer info sheet CSV per customer and all customers, no secrets", async () => {
    expect((await request(app).get("/api/admin/customers/export.csv")).status).toBe(401);
    const all = await request(app).get("/api/admin/customers/export.csv").set("Authorization", `Bearer ${adminToken}`);
    expect(all.status).toBe(200);
    expect(all.headers["content-type"]).toContain("text/csv");
    expect(all.headers["content-disposition"]).toContain("firoza-customers-info-sheet.csv");
    expect(all.text).toContain("customer@firoza.shop");
    expect(all.text).toContain("Guest Karim");
    expect(all.text).not.toContain("passwordHash"); expect(all.text).not.toContain("Customer123");
    const one = await request(app).get(`/api/admin/customers/${custId}/export.csv`).set("Authorization", `Bearer ${adminToken}`);
    expect(one.status).toBe(200);
    expect(one.text).toContain("Customer Info Sheet");
    expect(one.text).toContain("customer@firoza.shop");
    expect(one.text).toContain("Dhanmondi");
    expect(one.text).toContain("Order Number");
    const guest = await request(app).get("/api/admin/customers/guest-01812345678/export.csv").set("Authorization", `Bearer ${adminToken}`);
    expect(guest.status).toBe(200); expect(guest.text).toContain("Guest Karim");
    expect((await request(app).get("/api/admin/customers/nope/export.csv").set("Authorization", `Bearer ${adminToken}`)).status).toBe(404);
  });
  it("guest detail by phone key; unknown customer 404", async () => {
    const r = await request(app).get("/api/admin/customers/guest-01812345678").set("Authorization", `Bearer ${adminToken}`);
    expect(r.status).toBe(200); noSecrets(r.body);
    expect(r.body.data.customer.isGuest).toBe(true);
    expect(r.body.data.customer.addresses[0].area).toBe("Mirpur");
    expect(r.body.data.orders.length).toBe(1);
    expect((await request(app).get("/api/admin/customers/nope").set("Authorization", `Bearer ${adminToken}`)).status).toBe(404);
  });
});

describe("Signup address reaches admin", () => {
  it("register with area/address, admin list+ledger show email and address", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      name: "Address Tester", email: "addr-tester@example.com", phone: "01912345678",
      area: "Halishahar L Block", address: "House 9, Road 4",
      password: "Tester123", confirmPassword: "Tester123", updateConsent: true, marketingConsent: true,
    });
    expect(reg.status).toBe(201);
    const list = await request(app).get("/api/admin/customers?search=addr-tester").set("Authorization", `Bearer ${adminToken}`);
    const row = list.body.data.find((c: any) => c.email === "addr-tester@example.com");
    expect(row).toBeTruthy(); expect(row.area).toBe("Halishahar L Block"); expect(row.address).toContain("House 9");
    const ledger = await request(app).get("/api/admin/ledger").set("Authorization", `Bearer ${adminToken}`);
    const lrow = ledger.body.data.customers.find((c: any) => c.email === "addr-tester@example.com");
    expect(lrow.area).toBe("Halishahar L Block"); expect(lrow.address).toContain("House 9");
  });
});
