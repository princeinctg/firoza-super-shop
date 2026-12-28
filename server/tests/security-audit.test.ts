import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import crypto from "crypto";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Otp, Coupon, Order, Product, Category, Notification, PushSubscription, InventoryTx, ReturnRequest } from "../src/models";

// Regression tests for the 2026-12-22 backend/security audit:
// coupon/idempotency/order races, OTP + Google account safety, operator
// settings gap, mass-assignment/validation, webhook raw-body signature.
let mongo: MongoMemoryServer, app: any, adminToken = "", opToken = "", category: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const addr = (phone: string, extra: any = {}) => ({
  fullName: "Audit Guest", phone, area: "Dhanmondi", details: "House 1, Road 2", ...extra,
});
async function makeProduct(name: string, price = 500, stock = 20) {
  return Product.create({
    name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + crypto.randomBytes(2).toString("hex"),
    category: category._id, price, physicalStock: stock,
  });
}
const guestOrder = (body: any) => request(app).post("/api/guest/orders")
  .send({ updateConsent: true, paymentMethod: "COD", ...body });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([User.init(), Otp.init(), Coupon.init(), Order.init()]);
  await seedAll();
  app = createApp();
  category = await Category.findOne({});
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  await request(app).post("/api/admin/operators").set(auth(adminToken))
    .send({ name: "Audit Op", email: "audit-op@test.shop", password: "Operator123", phones: "01711111111" });
  opToken = (await request(app).post("/api/auth/login")
    .send({ email: "audit-op@test.shop", password: "Operator123" })).body.token;
  expect(adminToken && opToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); vi.restoreAllMocks(); });

describe("coupon + checkout races / idempotency", () => {
  it("concurrent guest checkouts spend a once-in-life coupon exactly once", async () => {
    const p: any = await makeProduct("Audit Coupon Race");
    await Coupon.create({ code: "RACEONCE", discountType: "fixed", discountValue: 100, minOrder: 0, isActive: true });
    const body = { address: addr("01712345001"), couponCode: "RACEONCE", items: [{ productId: String(p._id), quantity: 1 }] };
    const [a, b] = await Promise.all([guestOrder(body), guestOrder(body)]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
    const coupon: any = await Coupon.findOne({ code: "RACEONCE" });
    expect(coupon.usedCount).toBe(1);
    expect(coupon.usedByPhones).toEqual(["01712345001"]);
    expect(await Order.countDocuments({ couponCode: "RACEONCE" })).toBe(1);
    const after: any = await Product.findById(p._id);
    expect(after.reservedStock).toBe(1); // loser rolled its reservation back
  });

  it("concurrent checkouts respect a global usageLimit of 1", async () => {
    const p: any = await makeProduct("Audit Coupon Limit");
    await Coupon.create({ code: "RACELIMIT", discountType: "fixed", discountValue: 50, minOrder: 0, usageLimit: 1, isActive: true });
    const mk = (phone: string) => guestOrder({
      address: addr(phone), couponCode: "RACELIMIT", items: [{ productId: String(p._id), quantity: 1 }],
    });
    const [a, b] = await Promise.all([mk("01712345002"), mk("01712345003")]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
    expect((await Coupon.findOne({ code: "RACELIMIT" }) as any).usedCount).toBe(1);
  });

  it("idempotency key: sequential + concurrent replay returns one order; different payload 409", async () => {
    const p: any = await makeProduct("Audit Idempotent");
    const body = {
      address: addr("01712345004"), items: [{ productId: String(p._id), quantity: 2 }],
      idempotencyKey: "audit-key-0001",
    };
    const first = await guestOrder(body);
    expect(first.status).toBe(201);
    const replay = await guestOrder(body);
    expect(replay.status).toBe(200);
    expect(replay.body.data.orderNumber).toBe(first.body.data.orderNumber);
    const conflict = await guestOrder({ ...body, items: [{ productId: String(p._id), quantity: 1 }] });
    expect(conflict.status).toBe(409);
    expect(await Order.countDocuments({ guestPhone: "01712345004" })).toBe(1);
    expect((await Product.findById(p._id) as any).reservedStock).toBe(2);

    const body2 = { ...body, address: addr("01712345005"), idempotencyKey: "audit-key-0002" };
    const [x, y] = await Promise.all([guestOrder(body2), guestOrder(body2)]);
    expect([x.status, y.status].sort()).toEqual([200, 201]);
    expect(x.body.data.orderNumber).toBe(y.body.data.orderNumber);
    expect(await Order.countDocuments({ guestPhone: "01712345005" })).toBe(1);
  });

  it("delivery instructions cannot spoof the free-delivery area", async () => {
    const p: any = await makeProduct("Audit Delivery", 500);
    const r = await guestOrder({
      address: addr("01712345006", { instructions: "Halishahar L Block er pashe" }),
      items: [{ productId: String(p._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.deliveryCharge).toBe(60);
  });
});

describe("order transition races", () => {
  it("concurrent Delivered decrements stock and writes one Sale tx", async () => {
    const p: any = await makeProduct("Audit Deliver Race", 500, 10);
    const placed = await guestOrder({ address: addr("01712345007"), items: [{ productId: String(p._id), quantity: 3 }] });
    expect(placed.status).toBe(201);
    const id = placed.body.data._id;
    const patch = () => request(app).patch(`/api/admin/orders/${id}/status`)
      .set(auth(adminToken)).send({ status: "Delivered" });
    const [a, b] = await Promise.all([patch(), patch()]);
    expect([a.status, b.status]).toContain(200);
    const after: any = await Product.findById(p._id);
    expect(after.physicalStock).toBe(7);
    expect(after.reservedStock).toBe(0);
    expect(after.soldCount).toBe(3);
    expect(await InventoryTx.countDocuments({ orderNumber: placed.body.data.orderNumber, type: "Sale" })).toBe(1);
    // Return flow guard (2026-12-24): Requested -> Refunded jump is a
    // 409 conflict (cumulative refund cap itself is covered in
    // audit-remaining-20261224, where the flow is walked properly).
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const ret: any = await ReturnRequest.create({ order: id, user: cust._id, product: p._id, quantity: 1 });
    const bad = await request(app).patch(`/api/admin/returns/${ret._id}`)
      .set(auth(adminToken)).send({ status: "Refunded", refundAmount: 999999 });
    expect(bad.status).toBe(409);
  });

  it("concurrent payment edits: one wins, other gets 409, one history entry", async () => {
    const p: any = await makeProduct("Audit Payment Race", 500, 10);
    const placed = await guestOrder({ address: addr("01712345008"), items: [{ productId: String(p._id), quantity: 1 }] });
    const id = placed.body.data._id;
    const before: any = await Order.findById(id);
    // Both staff screens saw the same order version; expectedVersion
    // makes exactly one win even if requests reach the DB sequentially.
    const patch = (paymentStatus: string) => request(app).patch(`/api/admin/orders/${id}/payment`)
      .set(auth(adminToken)).send({ paymentStatus, paidAmount: 0, expectedVersion: before.__v });
    const [a, b] = await Promise.all([patch("Paid"), patch("Due")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const after: any = await Order.findById(id);
    expect(after.paymentHistory.length).toBe(before.paymentHistory.length + 1);
  });
});

describe("OTP + Google account safety", () => {
  it("register rejects invalid phone and >72-char password", async () => {
    const badPhone = await request(app).post("/api/auth/register").send({
      name: "Bad Phone", phone: "12345", password: "secret123", updateConsent: true,
    });
    expect(badPhone.status).toBe(400);
    const longPw = await request(app).post("/api/auth/register").send({
      name: "Long Pw", email: "longpw@example.com", password: "x".repeat(73), updateConsent: true,
    });
    expect(longPw.status).toBe(400);
  });

  it("resend-otp issues nothing for unknown or staff accounts; operator cannot verify-otp into a session", async () => {
    const unknown = await request(app).post("/api/auth/resend-otp").send({ email: "nobody2@example.com" });
    expect(unknown.status).toBe(200);
    expect(unknown.body.devOtp).toBeUndefined();
    expect(await Otp.countDocuments({ target: "nobody2@example.com" })).toBe(0);
    const staff = await request(app).post("/api/auth/resend-otp").send({ email: "audit-op@test.shop" });
    expect(staff.body.devOtp).toBeUndefined();
    expect(await Otp.countDocuments({ target: "audit-op@test.shop" })).toBe(0);
    const verify = await request(app).post("/api/auth/verify-otp")
      .send({ email: "audit-op@test.shop", code: "123456" });
    expect(verify.status).toBe(400);
    expect(verify.body.token).toBeUndefined();
  });

  it("OTP is single-use under concurrent verify", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      name: "Otp Race", email: "otp-race@example.com", password: "secret123", updateConsent: true,
    });
    expect(reg.status).toBe(201);
    const code = reg.body.devOtp;
    expect(code).toMatch(/^\d{6}$/);
    const verify = () => request(app).post("/api/auth/verify-otp")
      .send({ email: "otp-race@example.com", code });
    const [a, b] = await Promise.all([verify(), verify()]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
  });

  it("forgot/reset by phone works with +880 spelling", async () => {
    await request(app).post("/api/auth/register").send({
      name: "Phone Reset", phone: "01712345009", password: "secret123", updateConsent: true,
    });
    const forgot = await request(app).post("/api/auth/forgot-password").send({ phone: "+8801712345009", skipFace: true });
    expect(forgot.status).toBe(200);
    expect(forgot.body.devOtp).toMatch(/^\d{6}$/);
    const reset = await request(app).post("/api/auth/reset-password")
      .send({ phone: "8801712345009", code: forgot.body.devOtp, newPassword: "newsecret123" });
    expect(reset.status).toBe(200);
    const login = await request(app).post("/api/auth/login")
      .send({ phone: "01712345009", password: "newsecret123" });
    expect(login.status).toBe(200);
  });

  it("Google linking kills an unverified pre-registered password (pre-hijack)", async () => {
    await request(app).post("/api/auth/register").send({
      name: "Victim", email: "victim@example.com", password: "attacker123", updateConsent: true,
    });
    process.env.GOOGLE_CLIENT_ID = "test-client";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    const realFetch = global.fetch;
    global.fetch = vi.fn(async (url: any) => String(url).includes("oauth2.googleapis.com/token")
      ? { ok: true, json: async () => ({ access_token: "mock" }) } as any
      : { ok: true, json: async () => ({ sub: "g-victim", email: "victim@example.com", email_verified: true, name: "Victim" }) } as any) as any;
    try {
      const start = await request(app).get("/api/auth/google?return_to=https://firoza-super-shop-wv57.vercel.app");
      const state = new URL(start.headers.location).searchParams.get("state")!;
      const cookie = (start.headers["set-cookie"] as unknown as any[]).join(";").split(";")[0];
      const cb = await request(app)
        .get(`/api/auth/google/callback?code=mock&state=${encodeURIComponent(state)}`)
        .set("Cookie", cookie);
      expect(cb.headers.location).toContain("#token=");
    } finally {
      global.fetch = realFetch;
      delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET;
    }
    const attackerLogin = await request(app).post("/api/auth/login")
      .send({ email: "victim@example.com", password: "attacker123" });
    expect(attackerLogin.status).toBe(401);
    const u: any = await User.findOne({ email: "victim@example.com" });
    expect(u.emailVerified).toBe(true);
    expect(u.googleId).toBe("g-victim");
    expect(u.passwordHash).toBeUndefined();
  });
});

describe("RBAC settings gap + legacy roles + push ownership", () => {
  it("operator cannot change alarm sound, read notification settings, or blast push test", async () => {
    for (const [method, url, body] of [
      ["post", "/api/admin/settings/alarm-sound", { mode: "default" }],
      ["delete", "/api/admin/settings/alarm-sound", {}],
      ["get", "/api/admin/settings/notifications", {}],
      ["post", "/api/admin/push/test", {}],
    ] as const) {
      const r = await (request(app) as any)[method](url).set(auth(opToken)).send(body);
      expect(r.status, `${method} ${url}`).toBe(403);
    }
    // operator can still read the alarm sound (hear it in operator panel)
    const read = await request(app).get("/api/admin/settings/alarm-sound").set(auth(opToken));
    expect(read.status).toBe(200);
  });

  it("legacy support role gets no admin panel and no admin notifications", async () => {
    await User.create({
      name: "Legacy Support", email: "support@test.shop", role: "support", emailVerified: true,
      passwordHash: await (await import("bcryptjs")).default.hash("Support123", 10),
    });
    const login = await request(app).post("/api/auth/login")
      .send({ email: "support@test.shop", password: "Support123" });
    expect(login.status).toBe(200);
    const t = login.body.token;
    expect((await request(app).get("/api/admin/orders").set(auth(t))).status).toBe(403);
    expect((await request(app).get("/api/admin/products").set(auth(t))).status).toBe(403);
    const notifs = await request(app).get("/api/notifications").set(auth(t));
    expect(notifs.status).toBe(200);
    expect(notifs.body.data).toHaveLength(0);
  });

  it("operator cannot steal or unsubscribe the admin push subscription", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/admin-device";
    const sub = { endpoint, keys: { p256dh: "p256dh-key", auth: "auth-key" } };
    expect((await request(app).post("/api/admin/push/subscribe").set(auth(adminToken)).send({ subscription: sub })).status).toBe(200);
    expect((await request(app).post("/api/admin/push/subscribe").set(auth(opToken)).send({ subscription: sub })).status).toBe(409);
    await request(app).post("/api/admin/push/unsubscribe").set(auth(opToken)).send({ endpoint });
    expect(await PushSubscription.countDocuments({ endpoint })).toBe(1);
  });

  it("operator marking notifications read does not hide them from admin", async () => {
    await Notification.create({ audience: "admin", title: "Audit shared alert", message: "x", type: "order" });
    await request(app).post("/api/notifications/read-all").set(auth(opToken)).send({});
    const adminNotifs = await request(app).get("/api/notifications").set(auth(adminToken));
    const row = adminNotifs.body.data.find((n: any) => n.title === "Audit shared alert");
    expect(row).toBeTruthy();
    expect(row.isRead).toBe(false);
    const opNotifs = await request(app).get("/api/notifications").set(auth(opToken));
    expect(opNotifs.body.data.find((n: any) => n.title === "Audit shared alert").isRead).toBe(true);
  });
});

describe("validation / mass-assignment", () => {
  it("percent coupon cannot be patched past 100; negative maxDiscount rejected", async () => {
    const created = await request(app).post("/api/admin/coupons").set(auth(adminToken))
      .send({ code: "AUDITPCT", discountType: "percent", discountValue: 10 });
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    const bad = await request(app).patch(`/api/admin/coupons/${id}`).set(auth(adminToken))
      .send({ discountValue: 500 });
    expect(bad.status).toBe(400);
    const bad2 = await request(app).patch(`/api/admin/coupons/${id}`).set(auth(adminToken))
      .send({ maxDiscount: -50 });
    expect(bad2.status).toBe(400);
    expect((await Coupon.findById(id) as any).discountValue).toBe(10);
  });

  it("product create ignores _id/reservedStock and rejects negative purchasePrice", async () => {
    const fakeId = new mongoose.Types.ObjectId();
    const r = await request(app).post("/api/admin/products").set(auth(adminToken)).send({
      _id: String(fakeId), name: "Audit Mass Assign", category: String(category._id),
      price: 100, physicalStock: 5, reservedStock: 99, soldCount: 99, rating: 5, images: ["https://example.com/audit.jpg"],
    });
    expect(r.status).toBe(201);
    expect(String(r.body.data._id)).not.toBe(String(fakeId));
    expect(r.body.data.reservedStock || 0).toBe(0);
    expect(r.body.data.soldCount || 0).toBe(0);
    const bad = await request(app).post("/api/admin/products").set(auth(adminToken)).send({
      name: "Audit Negative Cost", category: String(category._id), price: 100, purchasePrice: -10,
    });
    expect(bad.status).toBe(400);
  });

  it("stock-out cannot go below reserved stock", async () => {
    const p: any = await makeProduct("Audit Stock Floor", 100, 5);
    await Product.findByIdAndUpdate(p._id, { reservedStock: 4 });
    const r = await request(app).post(`/api/admin/products/${p._id}/stock`)
      .set(auth(adminToken)).send({ type: "StockOut", quantity: 2 });
    expect(r.status).toBe(400);
    expect((await Product.findById(p._id) as any).physicalStock).toBe(5);
    const fractional = await request(app).post(`/api/admin/products/${p._id}/stock`)
      .set(auth(adminToken)).send({ type: "StockIn", quantity: 1.5 });
    expect(fractional.status).toBe(400);
  });
});

describe("WhatsApp webhook signature", () => {
  it("verifies HMAC over the raw body bytes", async () => {
    process.env.WHATSAPP_APP_SECRET = "audit-webhook-secret";
    try {
      // Spacing/key order that JSON.stringify would not reproduce.
      const raw = '{ "entry" : [ { "changes" : [ { "value" : { "messages" : [ { "type":"text", "from":"8801700000000", "text":{ "body":"hi" } } ] } } ] } ] }';
      const sig = "sha256=" + crypto.createHmac("sha256", "audit-webhook-secret").update(raw).digest("hex");
      const ok = await request(app).post("/api/whatsapp/webhook")
        .set("Content-Type", "application/json")
        .set("x-hub-signature-256", sig)
        .send(raw);
      expect(ok.status).toBe(200);
      const bad = await request(app).post("/api/whatsapp/webhook")
        .set("Content-Type", "application/json")
        .set("x-hub-signature-256", "sha256=" + "0".repeat(64))
        .send(raw);
      expect(bad.status).toBe(403);
    } finally {
      delete process.env.WHATSAPP_APP_SECRET;
    }
  });
});
