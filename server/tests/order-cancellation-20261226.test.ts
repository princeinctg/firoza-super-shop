import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order, User } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any;
let cust: string, cust2: string, admin: string, operator: string, custId: any;
const addr = { fullName: "Cancel Tester", phone: "01712345678", area: "Halishahar", details: "House 1 Road 2" };
let seq = 0;
async function makeOrder(patch: any = {}) {
  seq++;
  return Order.create({ orderNumber: `CXL-${seq}`, user: custId, isGuest: false,
    items: [{ product: product._id, name: product.name, price: 100, quantity: 1 }],
    subtotal: 100, total: 160, deliveryCharge: 60, address: addr,
    paymentMethod: "COD", paymentStatus: "Unpaid", status: "Pending", stockReserved: false, ...patch });
}
const old = () => new Date(Date.now() - 25 * 3600_000);

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true });
  const login = async (email: string, password: string) =>
    (await request(app).post("/api/auth/login").send({ email, password })).body.token;
  cust = await login("customer@firoza.shop", "Customer123");
  admin = await login("admin@firoza.shop", "Admin123");
  custId = (await User.findOne({ email: "customer@firoza.shop" }))!._id;
  const bcrypt = (await import("bcryptjs")).default;
  await User.create({ name: "Other Cust", email: "other@x.com", phone: "01899999999",
    passwordHash: await bcrypt.hash("Other12345", 10), role: "customer", emailVerified: true });
  cust2 = await login("other@x.com", "Other12345");
  await request(app).post("/api/admin/operators").set("Authorization", `Bearer ${admin}`)
    .send({ name: "Op One", email: "op@test.shop", password: "Operator123", phones: "01711111111" });
  operator = await login("op@test.shop", "Operator123");
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Order cancellation system (King 2026-12-26)", () => {
  it("1 customer cancels within 24h with reason, COD = no refund, audit saved", async () => {
    const o: any = await makeOrder();
    const r = await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "Ordered by mistake" });
    expect(r.status).toBe(200); expect(r.body.data.status).toBe("Cancelled");
    expect(r.body.data.cancellation.refundStatus).toBe("None");
    expect(r.body.data.cancelDeadline).toBeTruthy();
    const db: any = await Order.findById(o._id);
    expect(db.cancellationHistory).toHaveLength(1);
    expect(db.cancellationHistory[0].byRole).toBe("customer");
  });
  it("2 reason is required", async () => {
    const o: any = await makeOrder();
    const r = await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({});
    expect(r.status).toBe(400);
  });
  it("3 customer blocked after 24 hours (server time)", async () => {
    const o: any = await makeOrder();
    await Order.collection.updateOne({ _id: o._id }, { $set: { createdAt: old() } });
    const r = await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "late" });
    expect(r.status).toBe(400); expect(r.body.code).toBe("CANCEL_WINDOW_EXPIRED");
  });
  it("4 customer cannot cancel another customer's order", async () => {
    const o: any = await makeOrder();
    const r = await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust2}`).send({ reason: "x" });
    expect(r.status).toBe(404);
  });
  it("5 prepaid cancel creates refund Pending, never instant Refunded", async () => {
    const o: any = await makeOrder({ paymentMethod: "bKash", paymentStatus: "Paid", paidAmount: 160 });
    const r = await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "changed mind" });
    expect(r.status).toBe(200);
    expect(r.body.data.cancellation.refundStatus).toBe("Pending");
    expect(r.body.data.cancellation.refundAmount).toBe(160);
    expect(r.body.data.paymentStatus).toBe("Paid");
  });
  it("6 duplicate cancel does not double-refund/stock", async () => {
    const o: any = await makeOrder({ paymentStatus: "Paid", paidAmount: 160 });
    await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "a" });
    const r = await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "a" });
    expect(r.status).toBe(400);
    const db: any = await Order.findById(o._id);
    expect(db.cancellationHistory).toHaveLength(1);
  });
  it("7 operator cancels anytime after 24h, reason required, recorded", async () => {
    const o: any = await makeOrder();
    await Order.collection.updateOne({ _id: o._id }, { $set: { createdAt: old() } });
    const noReason = await request(app).patch(`/api/admin/orders/${o._id}/status`).set("Authorization", `Bearer ${operator}`).send({ status: "Cancelled" });
    expect(noReason.status).toBe(400);
    const r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set("Authorization", `Bearer ${operator}`).send({ status: "Cancelled", reason: "Out of stock" });
    expect(r.status).toBe(200); expect(r.body.data.cancellation.byRole).toBe("operator");
  });
  it("8 admin cancels Shipped order anytime; Delivered cannot cancel", async () => {
    const o: any = await makeOrder({ status: "Shipped" });
    await Order.collection.updateOne({ _id: o._id }, { $set: { createdAt: old() } });
    const r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set("Authorization", `Bearer ${admin}`).send({ status: "Cancelled", reason: "Customer refused" });
    expect(r.status).toBe(200);
    const d: any = await makeOrder({ status: "Delivered" });
    const r2 = await request(app).patch(`/api/admin/orders/${d._id}/status`).set("Authorization", `Bearer ${admin}`).send({ status: "Cancelled", reason: "x" });
    expect(r2.status).toBe(400);
  });
  it("9 refund flow: reference required, Refunded once, duplicate blocked", async () => {
    const o: any = await makeOrder({ paymentMethod: "bKash", paymentStatus: "Paid", paidAmount: 160 });
    await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "a" });
    const noRef = await request(app).patch(`/api/admin/orders/${o._id}/refund`).set("Authorization", `Bearer ${admin}`).send({ refundStatus: "Refunded" });
    expect(noRef.status).toBe(400);
    const proc = await request(app).patch(`/api/admin/orders/${o._id}/refund`).set("Authorization", `Bearer ${operator}`).send({ refundStatus: "Processing" });
    expect(proc.status).toBe(200);
    const done = await request(app).patch(`/api/admin/orders/${o._id}/refund`).set("Authorization", `Bearer ${admin}`).send({ refundStatus: "Refunded", refundReference: "TRX123" });
    expect(done.status).toBe(200); expect(done.body.data.paymentStatus).toBe("Refunded");
    const dup = await request(app).patch(`/api/admin/orders/${o._id}/refund`).set("Authorization", `Bearer ${admin}`).send({ refundStatus: "Refunded", refundReference: "TRX124" });
    expect(dup.status).toBe(409);
  });
  it("10 cancelled order cannot continue to Packed/Shipped/Delivered", async () => {
    const o: any = await makeOrder();
    await request(app).post(`/api/orders/${o._id}/cancel`).set("Authorization", `Bearer ${cust}`).send({ reason: "a" });
    for (const s of ["Packed", "Shipped", "OutForDelivery", "Delivered"]) {
      const r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set("Authorization", `Bearer ${admin}`).send({ status: s });
      expect(r.status).toBe(400);
    }
  });
  it("11 admin cancellation history lists who cancelled", async () => {
    const r = await request(app).get("/api/admin/orders/cancellations").set("Authorization", `Bearer ${admin}`);
    expect(r.status).toBe(200); expect(r.body.data.length).toBeGreaterThan(3);
    expect(r.body.data[0].cancellation).toBeTruthy();
    const denied = await request(app).get("/api/admin/orders/cancellations").set("Authorization", `Bearer ${cust}`);
    expect(denied.status).toBe(403);
  });
  it("12 guest cancels within 24h with phone+reason; after 24h blocked", async () => {
    const g: any = await makeOrder({ user: null, isGuest: true, guestName: "Guest", guestPhone: "01712345678" });
    const r = await request(app).post("/api/guest/orders/cancel").send({ orderNumber: g.orderNumber, phone: "01712345678", reason: "mistake" });
    expect(r.status).toBe(200);
    const g2: any = await makeOrder({ user: null, isGuest: true, guestName: "Guest", guestPhone: "01712345678" });
    await Order.collection.updateOne({ _id: g2._id }, { $set: { createdAt: old() } });
    const r2 = await request(app).post("/api/guest/orders/cancel").send({ orderNumber: g2.orderNumber, phone: "01712345678", reason: "late" });
    expect(r2.status).toBe(400);
  });
});
