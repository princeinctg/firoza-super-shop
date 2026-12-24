import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, SecurityEvent, PasswordResetRequest, EmailLog } from "../src/models";
import {
  totpCode, verifyTotp, encryptSecret, decryptSecret, safeInternalPath,
  parseUserAgent, faceStatus, generateTotpSecret,
} from "../src/security";

// Master security: customer + admin only. Email/TOTP 2FA (default off),
// new-device + login alerts, reset approve/reject single-use POST tokens,
// admin dashboard, CSRF/CSP, face provider blocker (never faked).
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const UA1 = "Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36";
const UA2 = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0";
const waitFor = async (fn: () => Promise<boolean>, ms = 3000) => {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 50)); }
  return false;
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); vi.restoreAllMocks(); });

describe("security primitives", () => {
  it("TOTP matches RFC 6238 test vector and verifies with drift window", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
    expect(totpCode(secret, 59_000, 8)).toBe("94287082");
    expect(verifyTotp(secret, totpCode(secret, 59_000)!, 59_000)).toBe(true);
    expect(verifyTotp(secret, "000000", 59_000)).toBe(false);
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });
  it("secret encryption round-trips and tampering fails closed", () => {
    const enc = encryptSecret("JBSWY3DPEHPK3PXP");
    expect(enc).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(enc)).toBe("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(enc.slice(0, -2) + "xx")).toBeNull();
    expect(decryptSecret("garbage")).toBeNull();
  });
  it("redirect safety + UA parsing + face blocker are honest", () => {
    expect(safeInternalPath("/orders")).toBe("/orders");
    expect(safeInternalPath("//evil.example")).toBe("/orders");
    expect(safeInternalPath("https://evil.example")).toBe("/orders");
    expect(safeInternalPath("/\\evil.example")).toBe("/orders");
    expect(safeInternalPath("%2f%2fevil.example")).toBe("/orders");
    expect(parseUserAgent(UA2)).toEqual({ device: "Computer", browser: "Microsoft Edge", os: "Windows", model: "", osVersion: "NT 10.0", browserVersion: "120.0" });
    expect(parseUserAgent(UA1).model).toBe("SM-A155F");
    expect(faceStatus().configured).toBe(true); expect(faceStatus().provider).toBe("open-source-face-api"); expect(faceStatus().awsConfigured).toBe(false);
    expect(faceStatus().blocker).toBeNull(); expect(faceStatus().env).toEqual(["AWS_ACCESS_KEY_ID","AWS_SECRET_ACCESS_KEY","AWS_REGION"]);
  });
});

describe("new device detection + login alerts", () => {
  it("first device is baseline; a different device alerts (event + email log)", async () => {
    const first = await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(first.status).toBe(200); expect(first.body.token).toBeTruthy();
    expect(first.body.user.security).toEqual({ email2faEnabled: false, totpEnabled: false, faceEnabled: false, highSecurityRequired: false, highSecurityMet: false });
    const second = await request(app).post("/api/auth/login").set("User-Agent", UA2)
      .set("cf-ipcity", "Chattogram").set("cf-ipcountry", "BD")
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(second.status).toBe(200);
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const ev: any = await SecurityEvent.findOne({ user: cust._id, type: "new-device-login" });
    expect(ev).toBeTruthy(); expect(ev.browser).toBe("Microsoft Edge");
    expect(ev.location).toContain("Chattogram");
    expect(await waitFor(async () =>
      (await EmailLog.countDocuments({ to: "customer@firoza.shop", type: "security-alert" })) >= 1)).toBe(true);
    // Same device again: no second new-device event.
    await request(app).post("/api/auth/login").set("User-Agent", UA2)
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(await SecurityEvent.countDocuments({ user: cust._id, type: "new-device-login" })).toBe(1);
  });
});

describe("email 2FA + recovery codes (default off, opt-in)", () => {
  let token = "", recovery: string[] = [];
  it("enabling email 2FA mints recovery codes; login then needs the code", async () => {
    token = (await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
    const before = await request(app).get("/api/auth/security").set(auth(token));
    expect(before.body.data.email2faEnabled).toBe(false);
    expect(before.body.data.faceEnabled).toBe(false);
    const on = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ email2faEnabled: true, currentPassword: "Customer123" });
    expect(on.status).toBe(200); expect(on.body.data.email2faEnabled).toBe(true);
    recovery = on.body.recoveryCodes;
    expect(recovery).toHaveLength(10);
    const stored: any = await User.findOne({ email: "customer@firoza.shop" });
    expect(stored.security.recoveryCodeHashes.join()).not.toContain(recovery[0].replace("-", ""));

    const login = await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(login.status).toBe(200); expect(login.body.requires2fa).toBe(true);
    expect(login.body.token).toBeUndefined(); expect(login.body.methods).toContain("email");
    const wrong = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login.body.challengeToken, code: "000000" === login.body.devCode ? "111111" : "000000" });
    expect(wrong.status).toBe(401);
    const ok = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login.body.challengeToken, code: login.body.devCode });
    expect(ok.status).toBe(200); expect(ok.body.token).toBeTruthy();
    const replay = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login.body.challengeToken, code: login.body.devCode });
    expect(replay.status).toBe(401); // single-use
    token = ok.body.token;
  });
  it("recovery code works once; disabling 2FA needs confirmation", async () => {
    const login = await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    const ok = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login.body.challengeToken, code: recovery[0] });
    expect(ok.status).toBe(200); token = ok.body.token;
    const login2 = await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    const reuse = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login2.body.challengeToken, code: recovery[0] });
    expect(reuse.status).toBe(401);
    const noConfirm = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ email2faEnabled: false });
    expect(noConfirm.status).toBe(400);
    const passwordOnly = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ email2faEnabled: false, currentPassword: "Customer123" });
    expect(passwordOnly.status).toBe(400); // password alone no longer turns it off
    const sent = await request(app).post("/api/auth/security/confirm-code").set(auth(token))
      .send({ action: "disable-email-2fa", currentPassword: "Customer123" });
    expect(sent.status).toBe(200); expect(sent.body.devCode).toMatch(/^\d{6}$/);
    const off = await request(app).patch("/api/auth/security").set(auth(token))
      .send({ email2faEnabled: false, confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(off.status).toBe(200); expect(off.body.data.email2faEnabled).toBe(false);
  });
});

describe("TOTP authenticator 2FA", () => {
  it("setup returns QR + secret once; enable verifies; login accepts TOTP", async () => {
    const token = (await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
    expect(token).toBeTruthy();
    const setup = await request(app).post("/api/auth/security/totp/setup").set(auth(token)).send({ currentPassword: "Admin123" });
    expect(setup.status).toBe(200);
    expect(setup.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(setup.body.data.otpauthUrl).toContain("otpauth://totp/");
    const secret = setup.body.data.secret;
    const stored: any = await User.findOne({ email: "admin@firoza.shop" });
    expect(stored.security.totpPendingSecretEnc).not.toContain(secret); // encrypted at rest
    const bad = await request(app).post("/api/auth/security/totp/enable").set(auth(token))
      .send({ code: "000000" === totpCode(secret) ? "111111" : "000000", currentPassword: "Admin123" });
    expect(bad.status).toBe(400);
    const on = await request(app).post("/api/auth/security/totp/enable").set(auth(token))
      .send({ code: totpCode(secret), currentPassword: "Admin123" });
    expect(on.status).toBe(200); expect(on.body.data.totpEnabled).toBe(true);
    expect(on.body.recoveryCodes).toHaveLength(10);
    const login = await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "admin@firoza.shop", password: "Admin123" });
    expect(login.body.requires2fa).toBe(true); expect(login.body.methods).toContain("totp");
    const ok = await request(app).post("/api/auth/2fa/verify")
      .send({ challengeToken: login.body.challengeToken, code: totpCode(secret) });
    expect(ok.status).toBe(200); expect(ok.body.user.role).toBe("admin");
    const passwordOnly = await request(app).post("/api/auth/security/totp/disable").set(auth(ok.body.token))
      .send({ currentPassword: "Admin123" });
    expect(passwordOnly.status).toBe(400);
    // King: admin must keep >=1 high security — second method on first.
    await User.updateOne({ email: "admin@firoza.shop" }, { $set: { "security.email2faEnabled": true } });
    const sent = await request(app).post("/api/auth/security/confirm-code").set(auth(ok.body.token))
      .send({ action: "disable-totp", currentPassword: "Admin123" });
    expect(sent.status).toBe(200);
    const off = await request(app).post("/api/auth/security/totp/disable").set(auth(ok.body.token))
      .send({ confirmationToken: sent.body.confirmationToken, confirmCode: sent.body.devCode });
    expect(off.status).toBe(200); expect(off.body.data.totpEnabled).toBe(false);
    await User.updateOne({ email: "admin@firoza.shop" }, { $set: { "security.email2faEnabled": false } });
  });
});

describe("operator/manager exclusion + admin dashboard", () => {
  it("operator gets 403 on security settings and dashboard; admin sees risk data", async () => {
    await User.create({ name: "Sec Op", email: "sec-op@test.shop", phone: "01722222222",
      passwordHash: await bcrypt.hash("Operator123", 10), role: "operator" });
    const opToken = (await request(app).post("/api/auth/login")
      .send({ email: "sec-op@test.shop", password: "Operator123" })).body.token;
    expect(opToken).toBeTruthy(); // existing operator login untouched
    expect((await request(app).get("/api/auth/security").set(auth(opToken))).status).toBe(403);
    expect((await request(app).patch("/api/auth/security").set(auth(opToken))
      .send({ email2faEnabled: true })).status).toBe(403);
    expect((await request(app).get("/api/admin/security/dashboard").set(auth(opToken))).status).toBe(403);

    const adminToken = (await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
    const dash = await request(app).get("/api/admin/security/dashboard").set(auth(adminToken));
    expect(dash.status).toBe(200);
    expect(dash.body.data.events7d).toBeGreaterThan(0);
    expect(Array.isArray(dash.body.data.recent)).toBe(true);
    expect(Array.isArray(dash.body.data.alerts)).toBe(true);
    expect(dash.body.data.face.configured).toBe(true);
    const alert = dash.body.data.alerts[0];
    if (alert) {
      const ack = await request(app).post(`/api/admin/security/events/${alert._id}/ack`)
        .set(auth(adminToken)).send({});
      expect(ack.status).toBe(200);
    }
  });
});

describe("password reset approve/reject email (single-use POST tokens)", () => {
  const mails: any[] = [];
  beforeAll(() => {
    process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "shop@test.shop";
    vi.stubGlobal("fetch", vi.fn(async (_url: string, opts: any) => {
      mails.push(JSON.parse(opts.body));
      return { ok: true, text: async () => "" };
    }));
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  });
  const tokensFrom = (mail: any) => {
    const values = [...mail.htmlContent.matchAll(/decision\?token=([^&"]+)&(?:amp;)?decision=/g)].map(m => m[1]);
    return { approve: values[0], reject: values[1] };
  };

  it("reject cancels the OTP, GET does nothing, replay fails, cooldown applies", async () => {
    await User.create({ name: "Reset Reject", email: "reject@test.shop",
      passwordHash: await bcrypt.hash("Secret123", 10), role: "customer", emailVerified: true });
    const forgot = await request(app).post("/api/auth/forgot-password").set("User-Agent", UA2)
      .set("cf-ipcity", "Dhaka").set("cf-ipcountry", "BD")
      .send({ email: "reject@test.shop", skipFace: true });
    expect(forgot.status).toBe(200);
    const mail = mails.find(m => m.to[0].email === "reject@test.shop");
    expect(mail).toBeTruthy();
    expect(mail.htmlContent).toContain("Was this you?");
    expect(mail.htmlContent).toContain("Microsoft Edge");
    expect(mail.htmlContent).toContain("Dhaka");
    expect(mail.htmlContent).not.toContain("<form"); // Gmail disables forms
    expect(mail.htmlContent).toContain("/api/auth/password-reset/decision?token=");
    const code = mail.subject.match(/\d{6}/)[0];
    const { reject } = tokensFrom(mail);
    expect(reject).toBeTruthy();
    // Mail-scanner style GET must not decide.
    const get = await request(app).get("/api/auth/password-reset/decision");
    expect(get.status).toBe(400);
    // Email link landing: GET shows confirm page, consumes nothing.
    const landing = await request(app).get(`/api/auth/password-reset/decision?token=${reject}&decision=reject`);
    expect(landing.status).toBe(200);
    expect(landing.text).toContain('method="POST"');
    expect((await PasswordResetRequest.findOne({ target: "reject@test.shop" }) as any).status).toBe("pending");
    const decided = await request(app).post("/api/auth/password-reset/decision")
      .type("form").send({ token: reject, decision: "reject" });
    expect(decided.status).toBe(200);
    expect(decided.text).toContain("Reset rejected");
    const reset = await request(app).post("/api/auth/reset-password")
      .send({ email: "reject@test.shop", code, newPassword: "NewSecret123" });
    expect(reset.status).toBe(400); // OTP cancelled by reject
    const replay = await request(app).post("/api/auth/password-reset/decision")
      .type("form").send({ token: reject, decision: "reject" });
    expect(replay.status).toBe(400); // single-use
    const again = await request(app).post("/api/auth/forgot-password")
      .send({ email: "reject@test.shop", skipFace: true });
    expect(again.status).toBe(200); expect(again.body.devOtp).toBeUndefined(); // 15-min pause, generic
    const login = await request(app).post("/api/auth/login")
      .send({ email: "reject@test.shop", password: "Secret123" });
    expect(login.status).toBe(200); // password unchanged
  });

  it("approve confirms; OTP still required and reset then works", async () => {
    await User.create({ name: "Reset Approve", email: "approve@test.shop",
      passwordHash: await bcrypt.hash("Secret123", 10), role: "customer", emailVerified: true });
    await request(app).post("/api/auth/forgot-password").set("User-Agent", UA1)
      .send({ email: "approve@test.shop", skipFace: true });
    const mail = mails.find(m => m.to[0].email === "approve@test.shop");
    const code = mail.subject.match(/\d{6}/)[0];
    const { approve } = tokensFrom(mail);
    const decided = await request(app).post("/api/auth/password-reset/decision")
      .send({ token: approve, decision: "approve" });
    expect(decided.status).toBe(200);
    const reset = await request(app).post("/api/auth/reset-password")
      .send({ email: "approve@test.shop", code, newPassword: "NewSecret123" });
    expect(reset.status).toBe(200);
    const replay = await request(app).post("/api/auth/password-reset/decision")
      .send({ token: approve, decision: "approve" });
    expect(replay.status).toBe(400);
  });
});

describe("face verification (consented, default off, open-source)", () => {
  it("enrolls encrypted descriptor with liveness, verifies match, rejects mismatch, withdraw deletes", async () => {
    const token = (await request(app).post("/api/auth/login").set("User-Agent", UA1)
      .send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
    const descriptor = Array.from({ length: 128 }, (_, i) => Math.sin(i) / 10);
    const quality = { score: 0.9, faceRatio: 0.3 };
    const challenge = async (purpose: string) => (await request(app)
      .post("/api/auth/security/face/challenge").set(auth(token)).send({ purpose })).body.data;
    const live = async (purpose: string) => { const c = await challenge(purpose);
      return { challengeToken: c.challengeToken, quality,
        liveness: { blink: true, headTurn: true, frames: 12, turnDirection: c.turnDirection } }; };
    const noConsent = await request(app).post("/api/auth/security/face/enroll").set(auth(token))
      .send({ descriptor, currentPassword: "Customer123", ...(await live("enroll")) });
    expect(noConsent.status).toBe(400);
    const consent = await request(app).patch("/api/auth/security/face").set(auth(token))
      .send({ consent: true });
    expect(consent.status).toBe(200); expect(consent.body.data.faceEnabled).toBe(false);
    const noLiveness = await request(app).post("/api/auth/security/face/enroll").set(auth(token))
      .send({ descriptor, currentPassword: "Customer123" });
    expect(noLiveness.status).toBe(400); expect(noLiveness.body.code).toBe("FACE_LIVENESS_REQUIRED");
    const enrollBody = { descriptor, currentPassword: "Customer123", ...(await live("enroll")) };
    const enroll = await request(app).post("/api/auth/security/face/enroll").set(auth(token))
      .send(enrollBody);
    const replay = await request(app).post("/api/auth/security/face/enroll").set(auth(token))
      .send(enrollBody);
    expect(replay.status).toBe(400); // single-use challenge, replay fails
    expect(enroll.status).toBe(200); expect(enroll.body.data.faceEnabled).toBe(true);
    expect(enroll.body.data.faceEnrolled).toBe(true);
    const stored: any = await User.findOne({ email: "customer@firoza.shop" });
    expect(stored.security.faceDescriptorEnc || "").toBe("");
    const { FaceTemplate } = await import("../src/models");
    const template: any = await FaceTemplate.findOne({ user: stored._id });
    expect(template.descriptorEnc).toBeTruthy();
    expect(template.descriptorEnc).not.toContain(JSON.stringify(descriptor).slice(0, 30));
    const ok = await request(app).post("/api/auth/security/face/verify").set(auth(token))
      .send({ descriptor: descriptor.map(n => n + 0.01), ...(await live("verify")) });
    expect(ok.status).toBe(200); expect(ok.body.data.verified).toBe(true);
    const bad = await request(app).post("/api/auth/security/face/verify").set(auth(token))
      .send({ descriptor: descriptor.map(n => n + 0.5), attemptImage: "data:image/jpeg;base64,/9j/4AAQSkZJRg==", ...(await live("verify")) });
    expect(bad.status).toBe(401); expect(bad.body.code).toBe("FACE_MISMATCH");
    const attempts = await request(app).get("/api/auth/security/face/attempts").set(auth(token));
    expect(attempts.status).toBe(200);
    expect(attempts.body.data.some((a: any) => a.result === "failed" && a.hasEvidence && a.alertStatus === "sent")).toBe(true);
    const failedId = attempts.body.data.find((a: any) => a.result === "failed").id;
    const evidence = await request(app).get(`/api/auth/security/face/attempts/${failedId}/image`).set(auth(token));
    expect(evidence.status).toBe(200); expect(evidence.body.data.image).toContain("data:image/jpeg");
    const bareWithdraw = await request(app).patch("/api/auth/security/face").set(auth(token))
      .send({ consent: false });
    expect(bareWithdraw.status).toBe(400); // password + email code required
    const wcode = await request(app).post("/api/auth/security/confirm-code").set(auth(token))
      .send({ action: "disable-face", currentPassword: "Customer123" });
    const withdraw = await request(app).patch("/api/auth/security/face").set(auth(token))
      .send({ consent: false, confirmationToken: wcode.body.confirmationToken, confirmCode: wcode.body.devCode });
    expect(withdraw.body.data.faceConsentAt).toBeNull();
    const after: any = await User.findOne({ email: "customer@firoza.shop" });
    expect(after.security.faceDescriptorEnc || "").toBe("");
    expect(await FaceTemplate.findOne({ user: after._id })).toBeNull();
    expect(after.security.faceEnabled).toBe(false);
  });
});

describe("CSRF / CSP / headers", () => {
  it("API sends deny-by-default CSP; cross-site cookie POST and form POST blocked", async () => {
    const health = await request(app).get("/api/health");
    expect(health.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(health.headers["x-frame-options"]).toBe("DENY");
    const csrf = await request(app).post("/api/auth/login")
      .set("Origin", "https://evil.example").set("Cookie", "firoza_oauth_state=x")
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(csrf.status).toBe(403);
    const form = await request(app).post("/api/auth/login").type("form")
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    expect(form.status).toBe(415);
  });
});
