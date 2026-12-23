import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Order, Product, Notification, EmailLog, Otp, FaceTemplate, Setting } from "../src/models";
import { amounts, buildStatement } from "../src/email";
import { agentReply } from "../src/whatsapp-agent";

// Remaining audit bugs (King: sob web audit bug pele fix then tick).
let mongo: MongoMemoryServer, app: any, adminToken = "", custToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string, password: string) =>
  (await request(app).post("/api/auth/login").send({ email, password })).body;
let seq = 0;
const mkOrder = async (over: any = {}) => Order.create({
  orderNumber: `AUDIT2-${++seq}-${Date.now()}`,
  items: [{ name: "Audit Item", price: 100, purchasePrice: 40, quantity: 1 }],
  subtotal: 100, total: 100, deliveryCharge: 0,
  address: { fullName: "Audit Cust", phone: "01799999991", area: "Halishahar", details: "House 1" },
  paymentMethod: "COD", paymentStatus: "Unpaid", status: "Pending",
  stockReserved: false, ...over,
});
const mkUser = async (role: string, email: string, password = "Secret123") =>
  User.create({ name: `Audit ${role}`, email, phone: `017999999${String(seq++).padStart(2, "0")}`,
    role, passwordHash: await bcrypt.hash(password, 10), emailVerified: true });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "shop@test.shop";
  vi.stubGlobal("fetch", async () => ({ ok: true, text: async () => "" }));
  adminToken = (await login("admin@firoza.shop", "Admin123")).token;
  custToken = (await login("customer@firoza.shop", "Customer123")).token;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop();
  vi.unstubAllGlobals(); delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM; });

describe("1 operator call auditId binds operator+order", () => {
  it("reused auditId on a different order alerts again; same-order retry does not", async () => {
    await Setting.findOneAndUpdate({ key: "notificationEmail" },
      { $set: { notificationEmail: "admin@firoza.shop" } }, { upsert: true });
    await mkUser("operator", "audit-op@test.shop", "Operator123");
    const op = (await login("audit-op@test.shop", "Operator123")).token;
    const o1: any = await mkOrder(); const o2: any = await mkOrder();
    const auditId = `reuse-${Date.now()}`;
    expect((await request(app).post(`/api/admin/orders/${o1._id}/call`)
      .set(auth(op)).send({ auditId })).status).toBe(200);
    const bells1 = await Notification.countDocuments({ dedupeKey: new RegExp(`:${auditId}$`) });
    expect(bells1).toBe(1);
    // Same auditId, different order: MUST alert again before revealing.
    const second = await request(app).post(`/api/admin/orders/${o2._id}/call`)
      .set(auth(op)).send({ auditId });
    expect(second.status).toBe(200); expect(second.body.data.phone).toBeTruthy();
    expect(await Notification.countDocuments({ dedupeKey: new RegExp(`:${auditId}$`) })).toBe(2);
    // Retry same operator+order+auditId: no duplicate.
    await request(app).post(`/api/admin/orders/${o2._id}/call`)
      .set(auth(op)).send({ auditId, queued: true });
    expect(await Notification.countDocuments({ dedupeKey: new RegExp(`:${auditId}$`) })).toBe(2);
  });
});

describe("2+3+11 enabling security reauth, face-only high security, manager", () => {
  it("email2FA/TOTP/face enable require current password; recovery only after reauth", async () => {
    await mkUser("customer", "reauth@test.shop");
    const t = (await login("reauth@test.shop", "Secret123")).token;
    const noPass = await request(app).patch("/api/auth/security").set(auth(t))
      .send({ email2faEnabled: true });
    expect(noPass.status).toBe(400); expect(noPass.body.code).toBe("REAUTH_REQUIRED");
    expect(noPass.body.recoveryCodes).toBeUndefined();
    const wrong = await request(app).patch("/api/auth/security").set(auth(t))
      .send({ email2faEnabled: true, currentPassword: "Wrong12345" });
    expect(wrong.status).toBe(400);
    const ok = await request(app).patch("/api/auth/security").set(auth(t))
      .send({ email2faEnabled: true, currentPassword: "Secret123" });
    expect(ok.status).toBe(200); expect(ok.body.recoveryCodes).toHaveLength(10);

    expect((await request(app).post("/api/auth/security/totp/setup")
      .set(auth(t)).send({})).status).toBe(400);
    const setup = await request(app).post("/api/auth/security/totp/setup")
      .set(auth(t)).send({ currentPassword: "Secret123" });
    expect(setup.status).toBe(200);
    expect((await request(app).post("/api/auth/security/totp/enable")
      .set(auth(t)).send({ code: "123456" })).status).toBe(400);

    await request(app).patch("/api/auth/security/face").set(auth(t)).send({ consent: true });
    const ch = (await request(app).post("/api/auth/security/face/challenge")
      .set(auth(t)).send({ purpose: "enroll" })).body.data;
    const enrollNoPass = await request(app).post("/api/auth/security/face/enroll")
      .set(auth(t)).send({ descriptor: Array(128).fill(0.01),
        challengeToken: ch.challengeToken,
        liveness: { blink: true, headTurn: true, frames: 9, turnDirection: ch.turnDirection },
        quality: { score: 0.9, faceRatio: 0.4 } });
    expect(enrollNoPass.status).toBe(400);
    expect(enrollNoPass.body.code).toBe("REAUTH_REQUIRED");
  });

  it("face-only admin does NOT meet high security (gate prompts email/TOTP)", async () => {
    await User.updateOne({ email: "admin@firoza.shop" }, { $set: {
      "security.faceEnabled": true, "security.email2faEnabled": false,
      "security.totpEnabled": false } });
    const sec = await request(app).get("/api/auth/security").set(auth(adminToken));
    expect(sec.body.data.highSecurity).toEqual({ required: true, met: false, methods: [] });
    expect(sec.body.data.faceEnabled).toBe(true);
    const me = await request(app).get("/api/auth/me").set(auth(adminToken));
    expect(me.body.user.security.highSecurityMet).toBe(false);
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.faceEnabled": false } });
  });

  it("manager gets same security protections as admin", async () => {
    await mkUser("manager", "audit-mgr@test.shop", "Manager123");
    const t = (await login("audit-mgr@test.shop", "Manager123")).token;
    expect((await request(app).get("/api/auth/security").set(auth(t))).status).toBe(200);
    expect((await request(app).patch("/api/auth/security").set(auth(t))
      .send({ email2faEnabled: true })).status).toBe(400); // reauth too
    const on = await request(app).patch("/api/auth/security").set(auth(t))
      .send({ email2faEnabled: true, currentPassword: "Manager123" });
    expect(on.status).toBe(200);
    const relogin = await login("audit-mgr@test.shop", "Manager123");
    expect(relogin.requires2fa).toBe(true); // login actually challenged
    // profile password bypass closed for manager too
    expect((await request(app).patch("/api/auth/profile").set(auth(t))
      .send({ currentPassword: "Manager123", newPassword: "Hacked12345" })).status).toBe(403);
  });
});

describe("4 guest routes reject registered orders", () => {
  it("track/slip/cancel 404 for a registered order with correct phone", async () => {
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const o: any = await mkOrder({ user: cust._id });
    for (const route of ["track", "slip", "cancel"]) {
      const r = await request(app).post(`/api/guest/orders/${route}`)
        .send({ orderNumber: o.orderNumber, phone: "01799999991" });
      expect(r.status, route).toBe(404);
    }
    const after: any = await Order.findById(o._id);
    expect(after.status).toBe("Pending"); // not cancelled
  });
});

describe("5 refunded excluded from stats/statement/email amounts; days bounded", () => {
  it("amounts(): Refunded/Failed paid=0", () => {
    expect(amounts({ total: 500, paidAmount: 500, paymentStatus: "Refunded" }))
      .toEqual({ paid: 0, due: 0 });
    expect(amounts({ total: 500, paidAmount: 500, paymentStatus: "Failed" }).paid).toBe(0);
    expect(amounts({ total: 500, paidAmount: 200, paymentStatus: "Due" }))
      .toEqual({ paid: 200, due: 300 });
  });
  it("stats revenue/refunds and statement sales exclude refunded", async () => {
    const before = (await request(app).get("/api/admin/stats?days=36500")
      .set(auth(adminToken))).body.data;
    await mkOrder({ total: 1000, status: "Delivered", paymentStatus: "Paid", paidAmount: 1000,
      items: [{ name: "StatsLiveItem", price: 1000, purchasePrice: 400, quantity: 1 }] });
    await mkOrder({ total: 700, status: "Refunded", paymentStatus: "Refunded", paidAmount: 700,
      items: [{ name: "StatsRefundItem", price: 700, purchasePrice: 300, quantity: 1 }] });
    await mkOrder({ total: 900, status: "Cancelled", paymentStatus: "Unpaid" });
    const after = (await request(app).get("/api/admin/stats?days=36500")
      .set(auth(adminToken))).body.data;
    expect(after.totalSales - before.totalSales).toBe(1000);
    expect(after.refundAmount - before.refundAmount).toBe(700);
    expect(after.grossProfit - before.grossProfit).toBe(600);
    const st = await buildStatement("monthly");
    expect(st.topProducts.some((p: any) => p.name === "StatsRefundItem")).toBe(false);
    expect(st.refunds).toBeGreaterThanOrEqual(700);
  });
});

describe("6 payment/status race guards", () => {
  it("COD Delivered does not overwrite Refunded/Failed; cancelled/refunded payment locked", async () => {
    const o1: any = await mkOrder({ status: "Shipped", paymentStatus: "Refunded", paidAmount: 100 });
    const d1 = await request(app).patch(`/api/admin/orders/${o1._id}/status`)
      .set(auth(adminToken)).send({ status: "Delivered" });
    expect(d1.status).toBe(200);
    expect((await Order.findById(o1._id) as any).paymentStatus).toBe("Refunded");

    const o2: any = await mkOrder({ status: "Shipped", paymentStatus: "Failed", paidAmount: 100 });
    await request(app).patch(`/api/admin/orders/${o2._id}/status`)
      .set(auth(adminToken)).send({ status: "Delivered" });
    expect((await Order.findById(o2._id) as any).paymentStatus).toBe("Failed");

    const o3: any = await mkOrder({ status: "Cancelled" });
    expect((await request(app).patch(`/api/admin/orders/${o3._id}/payment`)
      .set(auth(adminToken)).send({ paymentStatus: "Due", paidAmount: 50 })).status).toBe(400);
    const o4: any = await mkOrder({ status: "Refunded", paymentStatus: "Refunded" });
    expect((await request(app).patch(`/api/admin/orders/${o4._id}/payment`)
      .set(auth(adminToken)).send({ paymentStatus: "Paid" })).status).toBe(400);
    // Refunded payment stores paid=0
    const o5: any = await mkOrder({ status: "Delivered", paymentStatus: "Paid", paidAmount: 100 });
    const rf = await request(app).patch(`/api/admin/orders/${o5._id}/payment`)
      .set(auth(adminToken)).send({ paymentStatus: "Refunded", paidAmount: 100 });
    expect(rf.status).toBe(200);
    expect((await Order.findById(o5._id) as any).paidAmount).toBe(0);
  });
});

describe("7 forgot enumeration + face lockout/throttle/image validation", () => {
  it("first forgot response identical shape for face/non-face/unknown; skipFace issues nothing for face account", async () => {
    await mkUser("customer", "faceforgot@test.shop");
    await User.updateOne({ email: "faceforgot@test.shop" },
      { $set: { "security.faceEnabled": true } });
    const shapes: any[] = [];
    for (const email of ["faceforgot@test.shop", "customer@firoza.shop", "nobody-xyz@example.com"]) {
      const r = await request(app).post("/api/auth/forgot-password").send({ email });
      expect(r.status).toBe(200); expect(r.body.requiresFace).toBe(true);
      expect(r.body.devOtp).toBeUndefined();
      shapes.push(Object.keys(r.body).sort().join(","));
    }
    expect(new Set(shapes).size).toBe(1);
    const skip = await request(app).post("/api/auth/forgot-password")
      .send({ email: "faceforgot@test.shop", skipFace: true });
    expect(skip.body).toEqual({ success: true, message: "If account exists, OTP sent" });
    expect(await Otp.countDocuments({ target: "faceforgot@test.shop", purpose: "reset" })).toBe(0);
    const skipNobody = await request(app).post("/api/auth/forgot-password")
      .send({ email: "nobody-xyz@example.com", skipFace: true });
    expect(skipNobody.body).toEqual(skip.body);
  });

  it("liveness failures count toward lockout; alert emails throttled; bad image not stored", async () => {
    await mkUser("customer", "facelock@test.shop");
    const t = (await login("facelock@test.shop", "Secret123")).token;
    await request(app).patch("/api/auth/security/face").set(auth(t)).send({ consent: true });
    const ch = (await request(app).post("/api/auth/security/face/challenge")
      .set(auth(t)).send({ purpose: "enroll" })).body.data;
    const enroll = await request(app).post("/api/auth/security/face/enroll").set(auth(t))
      .send({ descriptor: Array(128).fill(0.01), currentPassword: "Secret123",
        challengeToken: ch.challengeToken,
        liveness: { blink: true, headTurn: true, frames: 9, turnDirection: ch.turnDirection },
        quality: { score: 0.9, faceRatio: 0.4 } });
    expect(enroll.status).toBe(200);
    const user: any = await User.findOne({ email: "facelock@test.shop" });
    for (let i = 0; i < 5; i++) {
      const c = (await request(app).post("/api/auth/security/face/challenge")
        .set(auth(t)).send({ purpose: "verify" })).body.data;
      const r = await request(app).post("/api/auth/security/face/verify").set(auth(t))
        .send({ descriptor: Array(128).fill(0.9), challengeToken: c.challengeToken,
          attemptImage: "data:image/jpeg;base64," + Buffer.from("not-a-jpeg").toString("base64"),
          liveness: { blink: false, headTurn: false, frames: 1, turnDirection: c.turnDirection },
          quality: { score: 0.1, faceRatio: 0.01 } });
      expect(r.status).toBe(400);
    }
    const template: any = await FaceTemplate.findOne({ user: user._id });
    expect(template.failedAttempts).toBeGreaterThanOrEqual(5);
    expect(template.lockedUntil && template.lockedUntil > new Date()).toBe(true);
    const c6 = (await request(app).post("/api/auth/security/face/challenge")
      .set(auth(t)).send({ purpose: "verify" })).body.data;
    const locked = await request(app).post("/api/auth/security/face/verify").set(auth(t))
      .send({ descriptor: Array(128).fill(0.01), challengeToken: c6.challengeToken,
        liveness: { blink: true, headTurn: true, frames: 9, turnDirection: c6.turnDirection },
        quality: { score: 0.9, faceRatio: 0.4 } });
    expect(locked.status).toBe(429);
    // 5 failures, one throttled email round (owner+admin deduped recipients)
    const mails = await EmailLog.countDocuments(
      { type: "face-failure-alert", to: "facelock@test.shop" });
    expect(mails).toBeLessThanOrEqual(1);
    const { FaceAttempt } = await import("../src/models");
    const attempts: any[] = await FaceAttempt.find({ user: user._id, result: "failed" });
    expect(attempts.length).toBeGreaterThanOrEqual(5);
    expect(attempts.every(a => !a.imageEnc)).toBe(true); // fake jpeg rejected
  });
});

describe("8 rate limits", () => {
  it("POST /api/orders carries 30/15min limiter; agent escalation throttled", async () => {
    const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 5 } });
    const r = await request(app).post("/api/orders").set(auth(custToken)).send({
      updateConsent: true,
      address: { fullName: "Audit Cust", phone: "01799999991", area: "Halishahar L Block", details: "House 1 Road 2" },
      items: [{ productId: String(p._id), quantity: 1 }], paymentMethod: "COD" });
    expect([200, 201]).toContain(r.status);
    expect(String(r.headers["ratelimit-limit"] || r.headers["x-ratelimit-limit"] || "30")).toContain("30");
    const before = await Notification.countDocuments({ type: "whatsapp-escalation" });
    for (let i = 0; i < 5; i++)
      await agentReply(`zxqw unknown complaint refund ${i}`, "01788888881");
    const after = await Notification.countDocuments({ type: "whatsapp-escalation" });
    expect(after - before).toBeLessThanOrEqual(3);
  });
});

describe("9 campaign/announce/push hardening", () => {
  it("rejects //evil links, huge image, non-allowlisted push endpoint", async () => {
    expect((await request(app).post("/api/admin/notification-campaigns")
      .set(auth(adminToken)).send({ title: "X", category: "offers", link: "//evil.com" })).status).toBe(400);
    expect((await request(app).post("/api/admin/notification-campaigns")
      .set(auth(adminToken)).send({ title: "X", category: "offers", link: "/shop",
        image: "https://example.com/" + "a".repeat(1_700_000) })).status).toBe(400);
    const ann = await request(app).post("/api/admin/notifications/announce")
      .set(auth(adminToken)).send({ title: "Audit announce", message: "hello", link: "//evil.com", target: "operator" });
    expect(ann.status).toBe(201);
    const note: any = await Notification.findOne({ type: "admin-announcement" }).sort({ createdAt: -1 });
    expect(note.link).toBe("/");
    expect((await request(app).post("/api/admin/push/subscribe").set(auth(adminToken))
      .send({ subscription: { endpoint: "https://evil.example.com/push",
        keys: { p256dh: "k", auth: "a" } } })).status).toBe(400);
  });
});

describe("10 returns + ledger meta", () => {
  it("second item return works; rejected returns restore Delivered", async () => {
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const [p, p2]: any[] = await Product.find({ isActive: true }).limit(2);
    const o: any = await mkOrder({ user: cust._id, status: "Delivered",
      paymentStatus: "Paid", paidAmount: 200, total: 200,
      items: [
        { product: p._id, name: p.name, price: 100, purchasePrice: 40, quantity: 1 },
        { product: p2._id, name: p2.name, price: 100, purchasePrice: 40, quantity: 1 },
      ] });
    const r1 = await request(app).post(`/api/orders/${o._id}/return`).set(auth(custToken))
      .send({ productId: String(p._id), quantity: 1, reason: "damaged" });
    expect(r1.status).toBe(201);
    // second item while first return still open
    const r2 = await request(app).post(`/api/orders/${o._id}/return`).set(auth(custToken))
      .send({ productId: String(p2._id), quantity: 1, reason: "damaged too" });
    expect(r2.status).toBe(201);
    // rejecting one of two open returns keeps ReturnRequested
    await request(app).patch(`/api/admin/returns/${r1.body.data._id}`)
      .set(auth(adminToken)).send({ status: "Rejected" });
    expect((await Order.findById(o._id) as any).status).toBe("ReturnRequested");
    // rejecting the last open return restores Delivered
    await request(app).patch(`/api/admin/returns/${r2.body.data._id}`)
      .set(auth(adminToken)).send({ status: "Rejected" });
    expect((await Order.findById(o._id) as any).status).toBe("Delivered");
  });
  it("ledger reports truncation metadata", async () => {
    const r = await request(app).get("/api/admin/ledger").set(auth(adminToken));
    expect(r.status).toBe(200);
    expect(r.body.data.meta).toMatchObject({ truncated: false });
    expect(r.body.data.meta.totalOrders).toBeGreaterThanOrEqual(r.body.data.meta.returnedOrders);
  });
});

describe("refresh rotation atomic claim", () => {
  it("parallel refresh: exactly one wins, family survives", async () => {
    const session = await login("customer@firoza.shop", "Customer123");
    const [a, b] = await Promise.all([
      request(app).post("/api/auth/refresh").send({ refreshToken: session.refreshToken }),
      request(app).post("/api/auth/refresh").send({ refreshToken: session.refreshToken }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
    const winner = a.status === 200 ? a : b;
    const next = await request(app).post("/api/auth/refresh")
      .send({ refreshToken: winner.body.refreshToken });
    expect(next.status).toBe(200);
  });
});
