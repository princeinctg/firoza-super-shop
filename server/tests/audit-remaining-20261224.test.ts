import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import crypto from "crypto";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Order, Product, ReturnRequest, StoredImage } from "../src/models";
import { expireStaleGuestOrders } from "../src/guest-expiry";
import { maskPiiText } from "../src/pii";
import { decryptBackup } from "../src/security";

let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string, password: string) =>
  (await request(app).post("/api/auth/login").send({ email, password })).body.token;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("audit remaining 2026-12-24", () => {
  it("operator push text masks mobile + email", () => {
    const out = maskPiiText("Call 01712345678 or +8801812345678, mail rahul.uddin@gmail.com");
    expect(out).not.toContain("01712345678");
    expect(out).not.toContain("rahul.uddin@");
    expect(out).toContain("017****678");
    expect(out).toContain("ra****@gmail.com");
  });

  it("guest unpaid order auto-expires after 6h, stock released; paid/registered safe", async () => {
    const p: any = await Product.findOne({ isActive: true });
    await Product.findByIdAndUpdate(p._id, { $inc: { reservedStock: 2 } });
    const old = new Date(Date.now() - 7 * 3600_000);
    const mk = (n: string, extra: any) => Order.create({
      orderNumber: n, user: null, isGuest: true, guestName: "Fake", guestPhone: "01711111111",
      items: [{ product: p._id, name: p.name, price: 100, quantity: 2 }],
      subtotal: 200, total: 200, address: { fullName: "Fake", phone: "01711111111", area: "Halishahar", details: "House 1" },
      status: "Pending", paymentStatus: "Unpaid", stockReserved: true, ...extra,
    });
    const stale: any = await mk("FSS-TESTEXPIRE1", {});
    await Order.collection.updateOne({ _id: stale._id }, { $set: { createdAt: old } });
    const paid: any = await mk("FSS-TESTEXPIRE2", { paymentStatus: "Paid", paidAmount: 200 });
    await Order.collection.updateOne({ _id: paid._id }, { $set: { createdAt: old } });
    const before: any = await Product.findById(p._id);
    const n = await expireStaleGuestOrders(new Date());
    expect(n).toBe(1);
    expect((await Order.findById(stale._id))?.status).toBe("Cancelled");
    expect((await Order.findById(paid._id))?.status).toBe("Pending");
    const after: any = await Product.findById(p._id);
    expect(after.reservedStock).toBe(before.reservedStock - 2);
    expect(await expireStaleGuestOrders(new Date())).toBe(0); // idempotent
  });

  it("return flow guard + cumulative refund cap + order refunded state", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const p: any = await Product.findOne({ isActive: true });
    const o: any = await Order.create({
      orderNumber: "FSS-TESTRETURN1", user: cust._id,
      items: [{ product: p._id, name: p.name, price: 500, quantity: 1 }],
      subtotal: 500, total: 500, address: { fullName: "Cust", phone: "01722222222", area: "Halishahar", details: "H1" },
      status: "ReturnRequested", paymentStatus: "Paid", paidAmount: 500, stockReserved: false,
    });
    const r: any = await ReturnRequest.create({ order: o._id, user: cust._id, product: p._id, quantity: 1, reason: "x" });
    const jump = await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ status: "Refunded", refundAmount: 500 });
    expect(jump.status).toBe(409);
    expect((await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ status: "Approved" })).status).toBe(200);
    expect((await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ status: "Inspected", condition: "resalable", refundAmount: 600 })).status).toBe(400);
    expect((await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ status: "Inspected", condition: "resalable", refundAmount: 500 })).status).toBe(200);
    // condition locked after stock counted
    expect((await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ condition: "damaged" })).status).toBe(409);
    expect((await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ status: "Refunded", refundReference: "TRX-RETURN1" })).status).toBe(200); // weekly audit: reference required
    const ord: any = await Order.findById(o._id);
    expect(ord.status).toBe("Refunded");
    expect(ord.paymentStatus).toBe("Refunded");
    // finished return cannot reopen
    expect((await request(app).patch(`/api/admin/returns/${r._id}`).set(auth(admin))
      .send({ status: "Approved" })).status).toBe(409);
  });

  it("encrypted backup includes MongoDB images; GC dry-run then delete orphan only", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const data = Buffer.from("fake-png-bytes");
    const sha = crypto.createHash("sha256").update(data).digest("hex");
    const img: any = await StoredImage.create({ data, contentType: "image/png", size: data.length, sha256: sha });
await StoredImage.collection.updateOne({ _id: img._id }, { $set: { createdAt: new Date(Date.now() - 40 * 86400_000) } });
    const bk = await request(app).post("/api/admin/backup").set(auth(admin))
      .send({ currentPassword: "Admin123", backupPassword: "backup-pass-123" });
    expect(bk.status).toBe(200);
    const plain = JSON.parse(decryptBackup(bk.body.backup, "backup-pass-123") || "{}");
    expect(plain.version).toBe(2);
    const found = plain.data.images.find((i: any) => i._id === String(img._id));
    expect(found).toBeTruthy();
    expect(Buffer.from(found.dataBase64, "base64").toString()).toBe("fake-png-bytes");

    const dry = await request(app).post("/api/admin/images/gc").set(auth(admin)).send({ dryRun: true });
    expect(dry.body.data.orphans).toBeGreaterThanOrEqual(1);
    expect(await StoredImage.findById(img._id)).toBeTruthy();
    const real = await request(app).post("/api/admin/images/gc").set(auth(admin)).send({ dryRun: false });
    expect(real.body.data.deleted).toBeGreaterThanOrEqual(1);
    expect(await StoredImage.findById(img._id)).toBeNull();
  });

  it("fake cleanup deletes listed orders, keeps Md Adnan", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const bcrypt = (await import("bcryptjs")).default;
    const adnan: any = await User.create({ name: "Md Adnan", email: "adnan@example.com",
      phone: "01733333333", passwordHash: await bcrypt.hash("secret123", 10), role: "customer" });
    await User.create({ name: "Verified Shop", email: "reserved-probe@example.com",
      passwordHash: await bcrypt.hash("secret123", 10), role: "customer" });
    const p: any = await Product.findOne({ isActive: true });
    await Order.create({ orderNumber: "FSS-MXXL8KB8507", user: null, isGuest: true,
      guestName: "Chiki", guestPhone: "01844444444",
      items: [{ product: p._id, name: p.name, price: 100, quantity: 1 }],
      subtotal: 100, total: 100, address: { fullName: "Chiki", phone: "01844444444", area: "Halishahar", details: "H1" },
      status: "Pending", paymentStatus: "Paid", paidAmount: 100, stockReserved: false });
    const bad = await request(app).post("/api/admin/cleanup/fake-test-data").set(auth(admin))
      .send({ confirm: "yes", currentPassword: "Admin123" });
    expect(bad.status).toBe(400);
    const r = await request(app).post("/api/admin/cleanup/fake-test-data").set(auth(admin))
      .send({ confirm: "DELETE FAKE", currentPassword: "Admin123" });
    expect(r.status).toBe(200);
    expect(r.body.data.deletedOrders).toBe(1);
    expect(await Order.findOne({ orderNumber: "FSS-MXXL8KB8507" })).toBeNull();
    expect(await User.findById(adnan._id)).toBeTruthy();
    expect(await User.findOne({ email: "reserved-probe@example.com" })).toBeNull();
  });

  it("customer history paginates with total, no silent cap", async () => {
    const cust = await login("customer@firoza.shop", "Customer123");
    const r = await request(app).get("/api/orders/history?page=1&limit=1").set(auth(cust));
    expect(r.status).toBe(200);
    expect(r.body.pagination).toBeTruthy();
    expect(r.body.pagination.limit).toBe(1);
    expect(typeof r.body.pagination.total).toBe("number");
  });
});
