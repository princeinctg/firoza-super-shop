import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Otp, Order, Notification, Product, EmailLog, FaceAttempt } from "../src/models";
import { buildFcmMessage } from "../src/fcm";

// King (2026-12-23): forgot password dileo face ashbe when face enabled
// (customer + admin); customer order -> admin + operator alarm, one
// accepts -> the other's notification/alarm off (race-safe claim).
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const DESC = Array.from({ length: 128 }, () => 0.01);
// Face is now a login 2FA method (King 2026-12-24): after enrolling,
// password login returns requires2fa and the face proof completes it.
const login = async (email: string, password: string) => {
  const r = await request(app).post("/api/auth/login").send({ email, password });
  if (!r.body.requires2fa) return r.body.token;
  const ch = (await request(app).post("/api/auth/2fa/face/challenge")
    .send({ twoFactorToken: r.body.challengeToken })).body.data;
  const v = await request(app).post("/api/auth/2fa/face/verify")
    .send({ twoFactorToken: r.body.challengeToken, ...proof(ch) });
  return v.body.token;
};
const WRONG = Array.from({ length: 128 }, () => 0.9);
const proof = (challenge: any, descriptor = DESC) => ({
  descriptor, challengeToken: challenge.challengeToken,
  liveness: { blink: true, headTurn: true, frames: 12, turnDirection: challenge.turnDirection },
  quality: { score: 0.95, faceRatio: 0.4 },
});
async function enrollFace(token: string, password = "Customer123") {
  await request(app).patch("/api/auth/security/face").set(auth(token)).send({ consent: true });
  const ch = (await request(app).post("/api/auth/security/face/challenge")
    .set(auth(token)).send({ purpose: "enroll" })).body.data;
  const r = await request(app).post("/api/auth/security/face/enroll")
    .set(auth(token)).send({ ...proof(ch), currentPassword: password });
  expect(r.status).toBe(200);
  expect(r.body.data.faceEnabled).toBe(true);
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("forgot password + face enabled (customer)", () => {
  it("face appears first, no OTP until face matches; mismatch alerts, match resets", async () => {
    const token = await login("customer@firoza.shop", "Customer123");
    await enrollFace(token);
    const first = await request(app).post("/api/auth/forgot-password")
      .send({ email: "customer@firoza.shop" });
    expect(first.status).toBe(200);
    expect(first.body.requiresFace).toBe(true);
    expect(first.body.faceChallenge.challengeToken).toBeTruthy();
    expect(first.body.devOtp).toBeUndefined();
    expect(await Otp.countDocuments({ target: "customer@firoza.shop", purpose: "reset" })).toBe(0);

    const bad = await request(app).post("/api/auth/forgot-password")
      .send({ email: "customer@firoza.shop", ...proof(first.body.faceChallenge, WRONG) });
    expect(bad.status).toBe(200); // generic shape, no mismatch leak
    expect(bad.body.requiresFace).toBe(true);
    expect(bad.body.code).toBeUndefined();
    expect(await Otp.countDocuments({ target: "customer@firoza.shop", purpose: "reset" })).toBe(0);
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    expect(await FaceAttempt.countDocuments({ user: cust._id, purpose: "forgot-password", result: "failed" })).toBe(1);

    const second = await request(app).post("/api/auth/forgot-password")
      .send({ email: "customer@firoza.shop" });
    expect(second.body.requiresFace).toBe(true);
    const good = await request(app).post("/api/auth/forgot-password")
      .send({ email: "customer@firoza.shop", ...proof(second.body.faceChallenge) });
    expect(good.status).toBe(200);
    expect(good.body.requiresFace).toBeUndefined();
    expect(good.body.devOtp).toMatch(/^\d{6}$/);
    const reset = await request(app).post("/api/auth/reset-password")
      .send({ email: "customer@firoza.shop", code: good.body.devOtp, newPassword: "FaceReset123" });
    expect(reset.status).toBe(200);
    expect(await login("customer@firoza.shop", "FaceReset123")).toBeTruthy();
  });

  it("face OFF account: no face step, OTP sent directly (King 2026-12-24)", async () => {
    const bcrypt = (await import("bcryptjs")).default;
    await User.create({ name: "No Face", email: "noface@example.com", phone: "01755555551",
      passwordHash: await bcrypt.hash("secret123", 10), role: "customer", emailVerified: true });
    const first = await request(app).post("/api/auth/forgot-password").send({ email: "noface@example.com" });
    expect(first.status).toBe(200);
    expect(first.body.requiresFace).toBeUndefined(); // face UI only when face ON
    expect(first.body.devOtp).toMatch(/^\d{6}$/);
  });
});

describe("forgot password + face enabled (admin)", () => {
  it("admin also gets face before OTP", async () => {
    const token = await login("admin@firoza.shop", "Admin123");
    await enrollFace(token, "Admin123");
    const first = await request(app).post("/api/auth/forgot-password")
      .send({ email: "admin@firoza.shop" });
    expect(first.body.requiresFace).toBe(true);
    expect(first.body.devOtp).toBeUndefined();
    const good = await request(app).post("/api/auth/forgot-password")
      .send({ email: "admin@firoza.shop", ...proof(first.body.faceChallenge) });
    expect(good.status).toBe(200);
    expect(good.body.devOtp).toMatch(/^\d{6}$/);
  });
});

describe("order accept claim: one accepts, other alarm off", () => {
  it("race-safe accept, bell resolved/read for all, accepted emails, second accept 409", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    for (const n of [1, 2]) {
      const r = await request(app).post("/api/admin/operators").set(auth(admin))
        .send({ name: `AcceptOp${n}`, email: `accept-op${n}@firoza.shop`,
          password: "Operator123", phone: `0176666666${n}` });
      expect([200, 201]).toContain(r.status);
    }
    const op1 = await login("accept-op1@firoza.shop", "Operator123");
    const op2 = await login("accept-op2@firoza.shop", "Operator123");
    const cust = await login("customer@firoza.shop", "FaceReset123");
    const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 10 } });
    const placed = await request(app).post("/api/orders").set(auth(cust)).send({
      updateConsent: true,
      address: { fullName: "Accept Cust", phone: "01766666660", area: "Halishahar L Block", details: "House 2" },
      items: [{ productId: String(p._id), quantity: 1 }], paymentMethod: "COD" });
    expect(placed.status).toBe(201);
    const oid = placed.body.data._id, onum = placed.body.data.orderNumber;

    const feed = async (t: string) => (await request(app).get("/api/notifications").set(auth(t))).body;
    for (const t of [admin, op1, op2]) {
      const f = await feed(t);
      const n = f.data.find((x: any) => x.type === "new-order" && x.orderNumber === onum);
      expect(n).toBeTruthy();
      expect(n.isRead).toBe(false);
      expect(n.meta.alarmState).toBe("ringing");
    }

    // Admin and operator accept at the same moment: exactly one wins.
    const [r1, r2] = await Promise.all([
      request(app).patch(`/api/admin/orders/${oid}/status`).set(auth(admin)).send({ status: "Confirmed" }),
      request(app).patch(`/api/admin/orders/${oid}/status`).set(auth(op1)).send({ status: "Confirmed" }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.code).toBe("ORDER_ALREADY_ACCEPTED");
    expect(loser.body.message).toContain("alarm off");

    const order: any = await Order.findById(oid);
    expect(order.status).toBe("Confirmed");
    expect(order.acceptedBy).toBeTruthy();
    expect(order.acceptedAt).toBeTruthy();
    expect(["admin", "operator"]).toContain(order.acceptedByRole);

    // Bell: resolved + read for admin and BOTH operators (alarm off).
    for (const t of [admin, op1, op2]) {
      const f = await feed(t);
      const n = f.data.find((x: any) => x.type === "new-order" && x.orderNumber === onum);
      expect(n.isRead).toBe(true);
      expect(n.resolution).toBe("accepted");
      expect(n.meta.alarmState).toBe("accepted");
      expect(n.title).toContain("alarm off");
    }
    const row: any = await Notification.findOne({ dedupeKey: `new-order:${oid}` });
    expect(row.resolvedAt).toBeTruthy();
    expect(row.readBy.length).toBeGreaterThanOrEqual(3);

    // Email status update: admin accepted copy + operator accepted copy
    // (deduped event identity), superseding the new-order emails.
    expect(await EmailLog.countDocuments({ orderNumber: onum, type: "admin-order-accepted — alarm off" })).toBeGreaterThanOrEqual(1);
    expect(await EmailLog.countDocuments({ orderNumber: onum, type: "operator-order-accepted" })).toBeGreaterThanOrEqual(1);

    // Late accept by the other operator: 409 already-accepted, no dup email.
    const late = await request(app).patch(`/api/admin/orders/${oid}/status`)
      .set(auth(op2)).send({ status: "Confirmed" });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("ORDER_ALREADY_ACCEPTED");
    expect(await Notification.countDocuments({ dedupeKey: `new-order:${oid}` })).toBe(1);
  });

  it("silent accepted push replaces ringing push (SW + FCM payload)", () => {
    const msg: any = buildFcmMessage("tok", { title: "t", body: "b", tag: "new-order:x",
      category: "orders", type: "order-accepted", alarmState: "accepted", silent: true });
    expect(msg.message.data.alarmState).toBe("accepted");
    expect(msg.message.android.notification.sound).toBeUndefined();
    expect(msg.message.android.notification.tag).toBe("new-order:x");
    for (const panel of ["admin", "operator"]) {
      const sw = fs.readFileSync(path.join(__dirname, `../../${panel}/public/sw.js`), "utf8");
      expect(sw).toContain("firoza-order-resolved");
      expect(sw).toContain("silent: resolved");
      const shell = fs.readFileSync(path.join(__dirname, `../../${panel}/src/components/Shell.tsx`), "utf8");
      expect(shell).toContain("firoza-order-resolved");
      expect(shell).toContain("resolvedOrders");
    }
    for (const panel of ["client", "admin"]) {
      const loginPage = fs.readFileSync(path.join(__dirname, `../../${panel}/src/app/login/page.tsx`), "utf8");
      expect(loginPage).toContain("requiresFace");
      expect(loginPage).toContain('mode="forgot"');
    }
  });
});

describe("operator new-device login alert + password control", () => {
  const UA_PHONE = "Mozilla/5.0 (Linux; Android 14; SM-A155F Build/UP1A) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36";
  const UA_PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0";
  it("different device emails admin + operator with model/IP/OS/browser/location/time; same device no repeat", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const created = await request(app).post("/api/admin/operators").set(auth(admin))
      .send({ name: "Device Op", email: "device-op@firoza.shop", password: "Operator123", phone: "01777777771" });
    expect([200, 201]).toContain(created.status);
    // First device = baseline, no alert.
    const first = await request(app).post("/api/auth/login").set("User-Agent", UA_PHONE)
      .send({ email: "device-op@firoza.shop", password: "Operator123" });
    expect(first.status).toBe(200);
    expect(await EmailLog.countDocuments({ type: "operator-new-device-login" })).toBe(0);
    // Same device again: still no alert.
    await request(app).post("/api/auth/login").set("User-Agent", UA_PHONE)
      .send({ email: "device-op@firoza.shop", password: "Operator123" });
    expect(await EmailLog.countDocuments({ type: "operator-new-device-login" })).toBe(0);
    // Different device: email to admin + operator, bell for both.
    const mails: any[] = [];
    process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "shop@example.com";
    vi.stubGlobal("fetch", vi.fn(async (_u: string, opts: any) => {
      mails.push(JSON.parse(opts.body)); return { ok: true, text: async () => "" };
    }));
    const second = await request(app).post("/api/auth/login").set("User-Agent", UA_PC)
      .set("cf-ipcity", "Chattogram").set("cf-ipcountry", "BD")
      .send({ email: "device-op@firoza.shop", password: "Operator123" });
    expect(second.status).toBe(200);
    vi.unstubAllGlobals(); delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
    const alertMail = mails.find(m => String(m.subject).includes("Operator new device login"));
    expect(alertMail).toBeTruthy();
    for (const field of ["Operator name: Device Op", "Operator email: device-op@firoza.shop",
      "Device name/model:", "OS: Windows", "Browser: Microsoft Edge",
      "IP address:", "Approximate location: Chattogram, BD", "Time:"])
      expect(alertMail.textContent).toContain(field);
    const logs: any[] = await EmailLog.find({ type: "operator-new-device-login" });
    const recipients = logs.map(l => l.to);
    expect(recipients).toContain("device-op@firoza.shop");
    expect(recipients.some(r => r !== "device-op@firoza.shop")).toBe(true); // admin copy
    expect(logs[0].subject).toContain("Operator new device login");
    for (const t of [admin, second.body.token]) {
      const f = (await request(app).get("/api/notifications").set(auth(t))).body;
      const n = f.data.find((x: any) => x.type === "operator-new-device");
      expect(n).toBeTruthy();
      expect(n.message).toContain("Device Op");
      expect(n.message).toContain("Microsoft Edge");
      expect(n.message).toContain("Chattogram");
    }
    // Repeat on that now-known device: deduped, no second email.
    await request(app).post("/api/auth/login").set("User-Agent", UA_PC)
      .send({ email: "device-op@firoza.shop", password: "Operator123" });
    expect(await EmailLog.countDocuments({ type: "operator-new-device-login" })).toBe(logs.length);
  });

  it("operator cannot change own password anywhere; admin change revokes sessions", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const opLogin = await request(app).post("/api/auth/login").set("User-Agent", UA_PHONE)
      .send({ email: "device-op@firoza.shop", password: "Operator123" });
    const opToken = opLogin.body.token, opRefresh = opLogin.body.refreshToken;
    expect(opToken).toBeTruthy();
    // Profile route
    const self = await request(app).patch("/api/auth/profile").set(auth(opToken))
      .send({ currentPassword: "Operator123", newPassword: "Hacked123" });
    expect(self.status).toBe(403);
    // Security password-change route
    const sec = await request(app).post("/api/auth/security/password-change").set(auth(opToken))
      .send({ currentPassword: "Operator123", newPassword: "Hacked12345" });
    expect(sec.status).toBe(403);
    // Forgot/reset: no OTP, reset refused
    const forgot = await request(app).post("/api/auth/forgot-password")
      .send({ email: "device-op@firoza.shop" });
    expect(forgot.body.devOtp).toBeUndefined();
    expect(forgot.body.requiresFace).toBeUndefined(); // face OFF: no face step (King 2026-12-24)
    const reset = await request(app).post("/api/auth/reset-password")
      .send({ email: "device-op@firoza.shop", code: "123456", newPassword: "Hacked123" });
    expect(reset.status).toBe(400);
    // Password unchanged
    expect(await login("device-op@firoza.shop", "Operator123")).toBeTruthy();
    // Admin changes it: old password + old sessions die, new password works.
    const opUser: any = await User.findOne({ email: "device-op@firoza.shop" });
    const changed = await request(app).patch(`/api/admin/operators/${opUser._id}`)
      .set(auth(admin)).send({ password: "AdminSet123" });
    expect(changed.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(opToken))).status).toBe(401);
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken: opRefresh })).status).toBe(401);
    expect((await request(app).post("/api/auth/login")
      .send({ email: "device-op@firoza.shop", password: "Operator123" })).status).toBe(401);
    expect(await login("device-op@firoza.shop", "AdminSet123")).toBeTruthy();
    // Operator UI: no password-change entry, disabled row + login note.
    const shell = fs.readFileSync(path.join(__dirname, "../../operator/src/components/Shell.tsx"), "utf8");
    expect(shell).toContain("Password (admin only)");
    const loginPage = fs.readFileSync(path.join(__dirname, "../../operator/src/app/login/page.tsx"), "utf8");
    expect(loginPage).toContain("operators cannot change it themselves");
    expect(loginPage).not.toContain("forgot-password");
  });
});
