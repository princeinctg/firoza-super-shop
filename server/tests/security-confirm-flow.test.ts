import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, EmailLog } from "../src/models";

// King 2026-12-23: turning a security setting OFF needs password first,
// then the emailed code, then confirm. Viewing recovery codes again
// needs the same email-code confirm and shows a fresh set (hashes only
// are stored, so the same codes can never be re-shown).
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("password + email code to turn settings off / view recovery codes", () => {
  let token = "";
  it("wrong password sends no code; right password emails an action-bound code", async () => {
    token = (await request(app).post("/api/auth/login")
      .send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
    const on = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ email2faEnabled: true, loginAlertsEnabled: true, currentPassword: "Customer123" });
    expect(on.status).toBe(200);
    expect(on.body.recoveryCodes).toHaveLength(10); // setup shows recovery codes
    const mailsBefore = await EmailLog.countDocuments({ type: "security-confirm-code" });
    const wrong = await request(app).post("/api/auth/security/confirm-code").set(auth(token))
      .send({ action: "disable-login-alerts", currentPassword: "WrongPass123" });
    expect(wrong.status).toBe(400); expect(wrong.body.devCode).toBeUndefined();
    expect(await EmailLog.countDocuments({ type: "security-confirm-code" })).toBe(mailsBefore);
    const sent = await request(app).post("/api/auth/security/confirm-code").set(auth(token))
      .send({ action: "disable-login-alerts", currentPassword: "Customer123" });
    expect(sent.status).toBe(200); expect(sent.body.confirmationToken).toBeTruthy();
    // Code is bound to its action: cannot turn off a different setting.
    const cross = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ email2faEnabled: false, confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(cross.status).toBe(400);
    const still = await request(app).get("/api/auth/security").set(auth(token));
    expect(still.body.data.email2faEnabled).toBe(true);
    expect(still.body.data.loginAlertsEnabled).toBe(true);
    const off = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ loginAlertsEnabled: false, confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(off.status).toBe(200); expect(off.body.data.loginAlertsEnabled).toBe(false);
    // Replay of the same code fails.
    await request(app).patch("/api/auth/security").set(auth(token)).send({ loginAlertsEnabled: true });
    const replay = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ loginAlertsEnabled: false, confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(replay.status).toBe(400);
  });

  it("new-device alerts off and recovery-code view need the same confirm; fresh codes shown", async () => {
    const sent = await request(app).post("/api/auth/security/confirm-code").set(auth(token))
      .send({ action: "disable-new-device-alerts", currentPassword: "Customer123" });
    expect(sent.status).toBe(200);
    const off = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ newDeviceAlertsEnabled: false, confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(off.status).toBe(200); expect(off.body.data.newDeviceAlertsEnabled).toBe(false);

    const noConfirm = await request(app).post("/api/auth/security/recovery/regenerate")
      .set(auth(token)).send({ currentPassword: "Customer123" });
    expect(noConfirm.status).toBe(400);
    const view = await request(app).post("/api/auth/security/confirm-code").set(auth(token))
      .send({ action: "recovery-codes", currentPassword: "Customer123" });
    expect(view.status).toBe(200);
    const shown = await request(app).post("/api/auth/security/recovery/regenerate")
      .set(auth(token)).send({ confirmationToken: view.body.confirmationToken, confirmCode: view.body.devCode });
    expect(shown.status).toBe(200); expect(shown.body.recoveryCodes).toHaveLength(10);
    const stored: any = await User.findOne({ email: "customer@firoza.shop" });
    expect(stored.security.recoveryCodeHashes.join()).not.toContain(shown.body.recoveryCodes[0].replace("-", ""));
  });

  it("admin: enabling email 2FA shows recovery codes; off needs password + email code", async () => {
    const admin = (await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
    const on = await request(app).patch("/api/auth/security").set(auth(admin))
      .send({ email2faEnabled: true, currentPassword: "Admin123" });
    expect(on.status).toBe(200); expect(on.body.recoveryCodes).toHaveLength(10);
    // King: admin must keep >=1 high security — TOTP on before email 2FA off.
    await User.updateOne({ email: "admin@firoza.shop" }, { $set: { "security.totpEnabled": true } });
    const sent = await request(app).post("/api/auth/security/confirm-code").set(auth(admin))
      .send({ action: "disable-email-2fa", currentPassword: "Admin123" });
    expect(sent.status).toBe(200);
    const off = await request(app).patch("/api/auth/security").set(auth(admin))
      .send({ email2faEnabled: false, confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(off.status).toBe(200); expect(off.body.data.email2faEnabled).toBe(false);
    await User.updateOne({ email: "admin@firoza.shop" }, { $set: { "security.totpEnabled": false } });
  });

  it("phone-only account (no email) confirms with password, never locked out", async () => {
    await User.create({ name: "Phone Only", phone: "01733333333",
      passwordHash: await bcrypt.hash("Phone12345", 10), role: "customer" });
    const t = (await request(app).post("/api/auth/login")
      .send({ phone: "01733333333", password: "Phone12345" })).body.token;
    expect(t).toBeTruthy();
    await request(app).patch("/api/auth/security").set(auth(t)).send({ loginAlertsEnabled: true });
    const off = await request(app).patch("/api/auth/security").set(auth(t))
      .send({ loginAlertsEnabled: false, currentPassword: "Phone12345" });
    expect(off.status).toBe(200); expect(off.body.data.loginAlertsEnabled).toBe(false);
  });
});
