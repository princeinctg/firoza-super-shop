import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Otp } from "../src/models";

let mongo: MongoMemoryServer, app: any;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); vi.restoreAllMocks(); });

describe("Forgot password OTP reset", () => {
  it("end-to-end: OTP -> wrong code rejected -> reset -> old password fails, new works, OTP single-use", async () => {
    const forgot = await request(app).post("/api/auth/forgot-password").send({ email: "Customer@Firoza.Shop", skipFace: true });
    expect(forgot.status).toBe(200);
    const code = forgot.body.devOtp; // dev only; production delivers via Brevo
    expect(code).toMatch(/^\d{6}$/);
    const wrong = await request(app).post("/api/auth/reset-password")
      .send({ email: "customer@firoza.shop", code: code === "000000" ? "111111" : "000000", newPassword: "NewPass123" });
    expect(wrong.status).toBe(400);
    const reset = await request(app).post("/api/auth/reset-password")
      .send({ email: "customer@firoza.shop", code, newPassword: "NewPass123" });
    expect(reset.status).toBe(200);
    const reuse = await request(app).post("/api/auth/reset-password")
      .send({ email: "customer@firoza.shop", code, newPassword: "Other123" });
    expect(reuse.status).toBe(400);
    const oldLogin = await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "NewPass123" });
    expect(newLogin.status).toBe(200); expect(newLogin.body.token).toBeTruthy();
    expect(newLogin.body.user.emailVerified).toBe(true);
  });
  it("operator cannot reset own password (admin controls it): no OTP issued", async () => {
    await User.create({ name: "Op", email: "op@firoza.shop", phone: "01711111111", passwordHash: "x", role: "operator" });
    const r = await request(app).post("/api/auth/forgot-password").send({ email: "op@firoza.shop" });
    expect(r.status).toBe(200); expect(r.body.devOtp).toBeUndefined();
  });
  it("unknown email gets generic success (no account enumeration), missing email 400", async () => {
    const r = await request(app).post("/api/auth/forgot-password").send({ email: "nobody@example.com" });
    expect(r.status).toBe(200); expect(r.body.devOtp).toBeUndefined();
    expect((await request(app).post("/api/auth/forgot-password").send({})).status).toBe(400);
  });
  it("production without Brevo: honest 503, no fake OTP success", async () => {
    const prevEnv = process.env.NODE_ENV, prevKey = process.env.BREVO_API_KEY, prevFrom = process.env.EMAIL_FROM;
    process.env.NODE_ENV = "production"; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
    try {
      const r = await request(app).post("/api/auth/forgot-password").send({ email: "admin@firoza.shop", skipFace: true });
      expect(r.status).toBe(503);
      expect(r.body.success).toBe(false);
      expect(r.body.message).toContain("not configured");
      expect(r.body.devOtp).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevKey) process.env.BREVO_API_KEY = prevKey;
      if (prevFrom) process.env.EMAIL_FROM = prevFrom;
    }
  });
  it("production with Brevo configured: sends via Brevo API, no dev code leaked", async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "Firoza <shop@example.com>";
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const r = await request(app).post("/api/auth/forgot-password").send({ email: "admin@firoza.shop", skipFace: true });
      expect(r.status).toBe(200); expect(r.body.devOtp).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, opts]: any[] = fetchMock.mock.calls[0] as any;
      expect(url).toContain("api.brevo.com");
      expect(JSON.parse(opts.body).to[0].email).toBe("admin@firoza.shop");
      expect(JSON.parse(opts.body).subject).toMatch(/\d{6}/);
      // King: OTP expiry is 1 minute and the mail must say so beautifully.
      const mail = JSON.parse(opts.body);
      expect(mail.htmlContent).toContain("মাত্র ১ মিনিট");
      expect(mail.htmlContent).toContain("linear-gradient");
      expect(mail.htmlContent).not.toContain("৫ মিনিট");
      expect(mail.textContent).toContain("১ মিনিট");
      const otp: any = await Otp.findOne({ target: "admin@firoza.shop", purpose: "reset" }).sort({ createdAt: -1 });
      const ttl = new Date(otp.expiresAt).getTime() - new Date(otp.createdAt).getTime();
      expect(ttl).toBeGreaterThan(55_000); expect(ttl).toBeLessThanOrEqual(60_500);
    } finally {
      vi.unstubAllGlobals();
      process.env.NODE_ENV = prevEnv; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
    }
  });
});
