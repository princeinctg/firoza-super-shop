import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Notification, Product, User, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any;
let admin = "", op1 = "", op2 = "", cust = "", productId = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string, password: string) =>
  (await request(app).post("/api/auth/login").send({ email, password })).body.token;
const feed = async (t: string) => (await request(app).get("/api/notifications").set(auth(t))).body.data;
const makeOrder = async () => {
  const r = await request(app).post("/api/orders").set(auth(cust)).send({
    updateConsent: true,
    address: { fullName: "Notify Cust", phone: "01744444441", area: "Halishahar L Block", details: "House 1" },
    items: [{ productId, quantity: 1 }], paymentMethod: "COD" });
  expect(r.status).toBe(201);
  return r.body.data._id;
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  admin = await login("admin@firoza.shop", "Admin123");
  for (const n of [1, 2]) {
    const r = await request(app).post("/api/admin/operators").set(auth(admin))
      .send({ name: `Op${n}`, email: `op${n}@firoza.shop`, password: "Operator123", phone: `0174444444${n}` });
    expect([200, 201]).toContain(r.status);
  }
  op1 = await login("op1@firoza.shop", "Operator123");
  op2 = await login("op2@firoza.shop", "Operator123");
  await request(app).post("/api/auth/register").send({
    name: "Notify Cust", email: "staff-cust@example.com", phone: "01744444441",
    password: "secret123", updateConsent: true });
  cust = await login("staff-cust@example.com", "secret123");
  const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 10 } });
  productId = String(p._id);
  expect(admin && op1 && op2 && cust && productId).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: admin/operator notifications", () => {
  it("registration + new order reach admin and operator, not customer feed as staff", async () => {
    const a = await feed(admin), o = await feed(op1), c = await feed(cust);
    expect(a.some((n: any) => n.type === "registration")).toBe(true);
    expect(o.some((n: any) => n.type === "registration")).toBe(false); // admin-only
    const oid = await makeOrder();
    const a2 = await feed(admin), o2 = await feed(op1);
    const na = a2.find((n: any) => n.type === "new-order");
    expect(na?.link).toMatch(/^\/orders\?search=/);
    expect(o2.some((n: any) => n.type === "new-order")).toBe(true);
    expect(c.some((n: any) => n.type === "new-order")).toBe(false);
    // assign to op1 only
    const opUser: any = await User.findOne({ email: "op1@firoza.shop" });
    const asg = await request(app).patch(`/api/admin/orders/${oid}/assign`).set(auth(admin))
      .send({ operatorId: String(opUser._id) });
    expect(asg.status).toBe(200);
    expect((await feed(op1)).some((n: any) => n.type === "order-assigned")).toBe(true);
    expect((await feed(op2)).some((n: any) => n.type === "order-assigned")).toBe(false);
    // operator cannot assign
    expect((await request(app).patch(`/api/admin/orders/${oid}/assign`).set(auth(op1))
      .send({ operatorId: String(opUser._id) })).status).toBe(403);
  });

  it("cancellation scenarios: customer->both, operator->admin, admin->operator, deduped", async () => {
    const o1 = await makeOrder();
    await request(app).post(`/api/orders/${o1}/cancel`).set(auth(cust)).send({ reason: "Changed mind" });
    expect((await feed(admin)).some((n: any) => n.type === "order-cancelled" && /Changed mind/.test(n.message))).toBe(true);
    expect((await feed(op1)).some((n: any) => n.type === "order-cancelled")).toBe(true);
    const db1: any = await Order.findById(o1);
    expect(db1.cancellation.byRole).toBe("customer");
    expect(await Notification.countDocuments({ dedupeKey: `cancel:${o1}` })).toBe(1);

    const o2 = await makeOrder();
    await request(app).patch(`/api/admin/orders/${o2}/status`).set(auth(op1))
      .send({ status: "Cancelled", note: "No stock" });
    const adminFeed = await feed(admin);
    expect(adminFeed.filter((n: any) => n.type === "order-cancelled").length).toBeGreaterThanOrEqual(2);
    const opFeed = await feed(op2);
    // operator-cancel row is admin-only: op2 must not get the o2 cancel row
    const o2num = (await Order.findById(o2))?.orderNumber;
    expect(opFeed.some((n: any) => n.type === "order-cancelled" && n.message.includes(o2num))).toBe(false);

    const o3 = await makeOrder();
    await request(app).patch(`/api/admin/orders/${o3}/status`).set(auth(admin))
      .send({ status: "Cancelled", note: "Admin decision" });
    const o3num = (await Order.findById(o3))?.orderNumber;
    expect((await feed(op1)).some((n: any) => n.type === "order-cancelled" && n.message.includes(o3num))).toBe(true);
  });

  it("payment, announcement, complaint, preferences, RBAC", async () => {
    const oid = await makeOrder();
    await request(app).patch(`/api/admin/orders/${oid}/payment`).set(auth(op1))
      .send({ paymentStatus: "Paid" });
    expect((await feed(admin)).some((n: any) => n.type === "payment-paid")).toBe(true);
    expect((await feed(admin)).some((n: any) => n.type === "operator-activity")).toBe(true);

    const ann = await request(app).post("/api/admin/notifications/announce").set(auth(admin))
      .send({ title: "Shift change", message: "Tomorrow 9am", target: "operator" });
    expect(ann.status).toBe(201);
    expect((await feed(op1)).some((n: any) => n.type === "admin-announcement")).toBe(true);
    expect((await request(app).post("/api/admin/notifications/announce").set(auth(op1))
      .send({ title: "Hack", message: "x" })).status).toBe(403);
    expect((await request(app).post("/api/admin/notifications/announce").set(auth(cust))
      .send({ title: "Hack", message: "x" })).status).toBe(403);

    const sup = await request(app).post("/api/support").set(auth(cust))
      .send({ subject: "Late delivery", message: "Order is very late please help" });
    expect(sup.status).toBe(201);
    expect((await feed(admin)).some((n: any) => n.type === "complaint")).toBe(true);
    expect((await feed(op1)).some((n: any) => n.type === "complaint")).toBe(true);
    const list = await request(app).get("/api/admin/support").set(auth(op1));
    expect(list.status).toBe(200); expect(list.body.data.length).toBeGreaterThan(0);
    expect((await request(app).get("/api/admin/support").set(auth(cust))).status).toBe(403);

    // preferences: turn orders off for op2 -> new order hidden; security stays
    await request(app).patch("/api/notifications/preferences").set(auth(op2))
      .send({ preferences: { orders: false, security: false } });
    const pref = await request(app).get("/api/notifications/preferences").set(auth(op2));
    expect(pref.body.data.preferences.orders).toBe(false);
    expect(pref.body.data.preferences.security).toBe(true);
    await makeOrder();
    expect((await feed(op2)).some((n: any) => n.type === "new-order")).toBe(false);
    expect((await feed(op1)).some((n: any) => n.type === "new-order")).toBe(true);
  });
});
