import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp, alertUnknownStaffLogin, claimUnknownStaffLoginAlert } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Notification, EmailLog, ActivityLog } from "../src/models";
import { hashPassword } from "../src/passwords";

// King (2026-12-24): "Admin & operator unknown mail e dukte gele mail
// ashbe" — unknown Gmail on Admin/Operator (Google or password) alerts
// admin by email + bell, deduped 15 min, correct Gmail stays quiet.
let mongo: MongoMemoryServer, app: any;
const waitFor = async (fn: () => Promise<boolean>, ms = 8000) => {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 150)); }
  return false;
};

beforeAll(async () => {
  delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  await User.create({ name: "Test Operator", email: "operator@test.shop",
    passwordHash: await hashPassword("Operator123"), role: "operator", emailVerified: true });
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("unknown staff login alert", () => {
  it("dedupe claim: second attempt inside 15 min is suppressed", () => {
    const now = Date.now();
    expect(claimUnknownStaffLoginAlert("admin:dedupe@test.com", now)).toBe(true);
    expect(claimUnknownStaffLoginAlert("admin:dedupe@test.com", now + 60_000)).toBe(false);
    expect(claimUnknownStaffLoginAlert("operator:dedupe@test.com", now + 60_000)).toBe(true);
    expect(claimUnknownStaffLoginAlert("admin:dedupe@test.com", now + 16 * 60_000)).toBe(true);
  });

  it("Google unknown Gmail on Admin -> bell + email log + audit, deduped", async () => {
    const fakeReq: any = { headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile" }, ip: "103.0.0.1", body: {} };
    const r1 = await alertUnknownStaffLogin(fakeReq,
      { panel: "admin", attemptedEmail: "stranger@gmail.com", method: "Google" });
    expect(r1.alerted).toBe(true);
    const bell: any = await Notification.findOne({ type: "unknown-staff-login" });
    expect(bell).toBeTruthy();
    expect(bell.title).toContain("Unknown Gmail tried Admin login");
    expect(bell.message).toContain("stranger@gmail.com");
    expect(bell.recipientRoles).toContain("admin");
    expect(bell.recipientRoles).not.toContain("operator");
    const mail: any = await EmailLog.findOne({ type: "unknown-staff-login-alert", to: "firozasuparshop@gmail.com" });
    expect(mail).toBeTruthy();
    expect(mail.subject).toContain("Unknown Gmail tried Admin login");
    expect(mail.status).toBe("not-configured"); // no Brevo in test — never faked as sent
    expect(await ActivityLog.countDocuments({ action: "unknown-staff-login-attempt", actorEmail: "stranger@gmail.com" })).toBe(1);
    const r2 = await alertUnknownStaffLogin(fakeReq,
      { panel: "admin", attemptedEmail: "stranger@gmail.com", method: "Google" });
    expect(r2.alerted).toBe(false);
    expect(r2.deduped).toBe(true);
    // Audit still records the repeat; bell/email do not duplicate.
    expect(await ActivityLog.countDocuments({ action: "unknown-staff-login-attempt", actorEmail: "stranger@gmail.com" })).toBe(2);
    expect(await Notification.countDocuments({ type: "unknown-staff-login" })).toBe(1);
  });

  it("password unknown email on Operator panel -> admin alert, generic reply", async () => {
    const r = await request(app).post("/api/auth/login")
      .send({ email: "nobody@gmail.com", password: "whatever123", panel: "operator" });
    expect(r.status).toBe(401);
    expect(r.body.message).toBe("Invalid credentials");
    const ok = await waitFor(async () =>
      !!(await Notification.findOne({ type: "unknown-staff-login", message: /nobody@gmail\.com/ })));
    expect(ok).toBe(true);
    const mailOk = await waitFor(async () =>
      !!(await EmailLog.findOne({ type: "unknown-staff-login-alert", subject: /Operator login/ })));
    expect(mailOk).toBe(true);
  });

  it("password unknown email on Admin panel -> admin alert", async () => {
    const r = await request(app).post("/api/auth/login")
      .send({ email: "attacker@gmail.com", password: "whatever123", panel: "admin" });
    expect(r.status).toBe(401);
    const ok = await waitFor(async () =>
      !!(await Notification.findOne({ type: "unknown-staff-login", message: /attacker@gmail\.com/ })));
    expect(ok).toBe(true);
  });

  it("correct admin Gmail login -> no unknown alert", async () => {
    const before = await Notification.countDocuments({ type: "unknown-staff-login" });
    const r = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123", panel: "admin" });
    expect(r.status).toBe(200);
    await new Promise(res => setTimeout(res, 400));
    expect(await Notification.countDocuments({ type: "unknown-staff-login" })).toBe(before);
  });

  it("correct operator Gmail on Operator panel -> no unknown alert; customer panel attempt stays quiet", async () => {
    const before = await Notification.countDocuments({ type: "unknown-staff-login" });
    const r = await request(app).post("/api/auth/login")
      .send({ email: "operator@test.shop", password: "Operator123", panel: "operator" });
    expect(r.status).toBe(200);
    const c = await request(app).post("/api/auth/login")
      .send({ email: "ghost@gmail.com", password: "whatever123" });
    expect(c.status).toBe(401);
    await new Promise(res => setTimeout(res, 400));
    expect(await Notification.countDocuments({ type: "unknown-staff-login" })).toBe(before);
  });
});
