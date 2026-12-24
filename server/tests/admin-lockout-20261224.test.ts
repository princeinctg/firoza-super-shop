import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User } from "../src/models";
import { hashRecoveryCode } from "../src/security";

// King 2026-12-24: admin locked out — Brevo email code could not be
// delivered and login dead-ended. Email failure must offer the other
// enabled methods (recovery/TOTP/Face); only email-only accounts 503.
let mongo: MongoMemoryServer, app: any;
const RECOVERY = "ABCDE-12345";
const realFetch = global.fetch;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "firozasuparshop@gmail.com";
  // Brevo hard-fails (e.g. unauthorized IP / bad key): 401, no retry storm.
  global.fetch = vi.fn(async () => new Response(JSON.stringify({ code: "unauthorized" }),
    { status: 401, headers: { "Content-Type": "application/json" } })) as any;
}, 120000);
afterAll(async () => {
  global.fetch = realFetch;
  delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  await mongoose.disconnect(); await mongo.stop();
});

describe("King: email down must not lock admin out", () => {
  it("email fail + recovery code enabled -> challenge offered, recovery login works", async () => {
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.email2faEnabled": true,
        "security.recoveryCodeHashes": [hashRecoveryCode(RECOVERY)] } });
    const login = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123" });
    expect(login.status).toBe(200);
    expect(login.body.requires2fa).toBe(true);
    expect(login.body.emailDelivered).toBe(false);
    expect(login.body.methods).toContain("recovery");
    const verify = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login.body.challengeToken, code: RECOVERY });
    expect(verify.status).toBe(200);
    expect(verify.body.token).toBeTruthy();
    expect(verify.body.refreshToken).toContain(".");
  });

  it("face enabled is listed as a login method when email fails", async () => {
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.faceEnabled": true, "security.faceProvider": "open-source-face-api",
        "security.recoveryCodeHashes": [hashRecoveryCode(RECOVERY)] } });
    const login = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123" });
    expect(login.status).toBe(200);
    expect(login.body.methods).toContain("face");
    const faceCh = await request(app).post("/api/auth/2fa/face/challenge")
      .send({ challengeToken: login.body.challengeToken });
    expect(faceCh.status).toBe(200);
    expect(faceCh.body.data.challengeToken).toBeTruthy();
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.faceEnabled": false, "security.faceProvider": "" } });
  });

  it("email-only account still fails honestly (503, no bypass)", async () => {
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.recoveryCodeHashes": [], "security.faceEnabled": false,
        "security.faceProvider": "", "security.totpEnabled": false } });
    const login = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123" });
    expect(login.status).toBe(503);
    expect(login.body.token).toBeFalsy();
  });
});
