import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Coupon, EmailLog, Notification, Order, User } from "../src/models";
import { decryptBackup } from "../src/security";

// King 2026-12-23: admin must keep >=1 high security; admin/operator
// block customer, coupon abuse view, bot/problem account fix tools.
let mongod: any, app: any, adminToken = "", opToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await seedAll(); app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  const bcrypt = await import("bcryptjs");
  await User.create({ name: "Test Operator", email: "operator@test.shop",
    phone: "01711111111", role: "operator",
    passwordHash: await bcrypt.hash("Operator123", 10) });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });

describe("account tools + admin high security", () => {
  it("admin cannot turn off last high-security method", async () => {
    await User.updateOne({ email: "admin@firoza.shop" }, { $set: {
      "security.email2faEnabled": true, "security.totpEnabled": false,
      "security.faceEnabled": false } });
    const sec = await request(app).get("/api/auth/security").set(auth(adminToken));
    expect(sec.body.data.highSecurity).toEqual(
      { required: true, met: true, methods: ["email2fa"] });
    const off = await request(app).patch("/api/auth/security").set(auth(adminToken))
      .send({ email2faEnabled: false });
    expect(off.status).toBe(400);
    expect(off.body.code).toBe("ADMIN_HIGH_SECURITY_REQUIRED");
    // with a second method on, turning one off works (password+code)
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.totpEnabled": true } });
    const code = await request(app).post("/api/auth/security/confirm-code")
      .set(auth(adminToken)).send({ action: "disable-email-2fa", currentPassword: "Admin123" });
    expect(code.status).toBe(200);
    const ok = await request(app).patch("/api/auth/security").set(auth(adminToken))
      .send({ email2faEnabled: false, confirmationToken: code.body.confirmationToken,
        confirmCode: code.body.devCode });
    expect(ok.status).toBe(200);
    expect(ok.body.data.highSecurity.methods).toEqual(["totp"]);
  });

  it("operator blocks customer (sessions dead), admin unblocks, audit notified", async () => {
    // make an operator with known password via admin API if needed:
    const op: any = await User.findOne({ role: "operator" });
    opToken = (await request(app).post("/api/auth/login")
      .send({ email: op.email, password: "Operator123" })).body.token;
    expect(opToken).toBeTruthy();
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const custToken = (await request(app).post("/api/auth/login")
      .send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
    const blocked = await request(app).post(`/api/admin/customers/${cust._id}/fix`)
      .set(auth(opToken)).send({ action: "block", reason: "bot coupon abuse" });
    expect(blocked.status).toBe(200);
    expect(blocked.body.data.isBlocked).toBe(true);
    expect((await request(app).get("/api/auth/me").set(auth(custToken))).status).toBe(401);
    expect((await request(app).post("/api/auth/login")
      .send({ email: "customer@firoza.shop", password: "Customer123" })).status).not.toBe(200);
    const note = await Notification.findOne({ type: "customer-fix" }).lean();
    expect(note).toBeTruthy();
    const un = await request(app).post(`/api/admin/customers/${cust._id}/fix`)
      .set(auth(adminToken)).send({ action: "unblock" });
    expect(un.status).toBe(200);
    expect((await request(app).post("/api/auth/login")
      .send({ email: "customer@firoza.shop", password: "Customer123" })).status).toBe(200);
    // staff accounts cannot be targeted through customer tools
    const bad = await request(app).post(`/api/admin/customers/${op._id}/fix`)
      .set(auth(adminToken)).send({ action: "block" });
    expect(bad.status).toBe(404);
  });

  it("coupon abuse view flags same-phone multi-account coupon user, operator masked", async () => {
    let n = 0;
    const mk = async (email: string) => User.create({ name: "Bot Test", email,
      phone: `0179999999${n++}`, phones: ["01799999999"], role: "customer", passwordHash: "x" });
    const a: any = await mk("bot1@example.com");
    await mk("bot2@example.com"); await mk("bot3@example.com");
    await Coupon.create({ code: "ABUSE10", discountType: "percent", discountValue: 10,
      usedCount: 3, usedBy: [a._id] });
    for (let i = 0; i < 3; i++)
      await Order.create({ orderNumber: `ABUSE-${i}`, user: a._id, items: [],
        subtotal: 1000, discount: 100, total: 900, deliveryCharge: 0,
        couponCode: "ABUSE10", status: i === 0 ? "Cancelled" : "Delivered",
        paymentStatus: "Unpaid",
        address: { fullName: "Bot Test", phone: "01799999999", area: "Halishahar", details: "H1" } });
    const r = await request(app).get("/api/admin/coupons/abuse").set(auth(opToken));
    expect(r.status).toBe(200);
    const suspect = r.body.data.suspects.find((x: any) => x.id === String(a._id));
    expect(suspect).toBeTruthy();
    expect(suspect.accountsSamePhone).toBe(3);
    expect(suspect.couponOrders).toBe(3);
    expect(suspect.phone).not.toBe("01799999990"); // operator masked
    const row = r.body.data.coupons.find((c: any) => c.code === "ABUSE10");
    expect(row.discountTotal).toBe(300);
    expect(row.cancelledOrders).toBe(1);
  });

  it("operator big-offer campaign shows on public hero endpoint until expiry", async () => {
    const made = await request(app).post("/api/admin/notification-campaigns")
      .set(auth(opToken)).send({ title: "MEGA DHAMAKA 50% OFF", message: "Big offer",
        category: "mega", discountPercent: 50, link: "/shop",
        expiresAt: new Date(Date.now() + 86400000).toISOString(), activeCampaign: true });
    expect(made.status).toBe(201);
    const active = await request(app).get("/api/campaigns/active");
    expect(active.body.data.title).toBe("MEGA DHAMAKA 50% OFF");
    expect(new Date(active.body.data.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const note = await Notification.findOne({ type: "campaign-change" }).lean();
    expect(note).toBeTruthy(); // operator action alerts admin
  });

  it("database backup: encrypted only, audit email with account/device/IP", async () => {
    const plain = await request(app).get("/api/admin/backup").set(auth(adminToken));
    expect(plain.status).toBe(400);
    expect(plain.body.code).toBe("ENCRYPTED_BACKUP_REQUIRED");
    const wrong = await request(app).post("/api/admin/backup").set(auth(adminToken))
      .send({ currentPassword: "wrong", backupPassword: "BackupPass123" });
    expect(wrong.status).toBe(400);
    const short = await request(app).post("/api/admin/backup").set(auth(adminToken))
      .send({ currentPassword: "Admin123", backupPassword: "short" });
    expect(short.status).toBe(400);
    const opTry = await request(app).post("/api/admin/backup").set(auth(opToken))
      .send({ currentPassword: "Operator123", backupPassword: "BackupPass123" });
    expect(opTry.status).toBe(403);
    const r = await request(app).post("/api/admin/backup").set(auth(adminToken))
      .set("User-Agent", "Mozilla/5.0 (Linux; Android 13; POCO X2) Chrome/120 Mobile")
      .send({ currentPassword: "Admin123", backupPassword: "BackupPass123" });
    expect(r.status).toBe(200);
    const env = r.body.backup;
    expect(env.format).toBe("firoza-encrypted-backup-v1");
    expect(JSON.stringify(env)).not.toContain("customer@firoza.shop");
    expect(decryptBackup(env, "WrongPass123")).toBeNull();
    const opened = JSON.parse(decryptBackup(env, "BackupPass123")!);
    expect(opened.shop).toBe("Firoza Super Shop");
    expect(JSON.stringify(opened)).not.toContain("passwordHash");
    const mail: any = await EmailLog.findOne({ type: "backup-audit" }).lean();
    expect(mail).toBeTruthy();
    const note = await Notification.findOne({ type: "backup-download" }).lean();
    expect(note).toBeTruthy();
  });
});
