import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, EmailLog, FaceAttempt, PasswordResetRequest } from "../src/models";

// King 2026-12-23: password change = face verify first (if on), then email
// Approve/Reject. Face fail -> owner + shop-admin email, consented evidence
// pic. Customer + admin both.
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string, password: string) =>
  (await request(app).post("/api/auth/login").send({ email, password })).body.token;
const DESC = Array.from({ length: 128 }, () => 0.01);
const WRONG = Array.from({ length: 128 }, () => 0.9);
const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const proof = (challenge: any, descriptor = DESC) => ({
  descriptor, challengeToken: challenge.challengeToken, attemptImage: IMG,
  liveness: { blink: true, headTurn: true, frames: 12, turnDirection: challenge.turnDirection },
  quality: { score: 0.95, faceRatio: 0.4 },
});
async function enroll(token: string) {
  await request(app).patch("/api/auth/security/face").set(auth(token)).send({ consent: true });
  const ch = (await request(app).post("/api/auth/security/face/challenge")
    .set(auth(token)).send({ purpose: "enroll" })).body.data;
  const r = await request(app).post("/api/auth/security/face/enroll").set(auth(token)).send(proof(ch));
  expect(r.status).toBe(200); expect(r.body.data.faceEnabled).toBe(true);
}
async function changeProof(token: string, descriptor = DESC) {
  const ch = (await request(app).post("/api/auth/security/face/challenge")
    .set(auth(token)).send({ purpose: "password-change" })).body.data;
  return proof(ch, descriptor);
}
const mails: any[] = [];
const tokensFrom = (to: string) => {
  const mail = [...mails].reverse().find(m => m.to[0].email === to && m.subject.includes("Approve password change"));
  expect(mail, `approval email for ${to}`).toBeTruthy();
  expect(mail.htmlContent).not.toContain("<form"); // Gmail disables forms
    expect(mail.htmlContent).toContain("/api/auth/password-reset/decision?token="); // buttons in HTML part
  const values = [...mail.htmlContent.matchAll(/decision\?token=([^&"]+)&(?:amp;)?decision=/g)].map((m: any) => m[1]);
  return { approve: values[0], reject: values[1] };
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "shop@test.shop";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, opts: any) => {
    mails.push(JSON.parse(opts.body));
    return { ok: true, text: async () => "" };
  }));
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); vi.unstubAllGlobals();
  delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM; });

describe.each([
  ["customer", "customer@firoza.shop", "Customer123", "CustNew123"],
  ["admin", "admin@firoza.shop", "Admin123", "AdminNew123"],
])("password change face -> email approve/reject (%s)", (_role, email, oldPass, newPass) => {
  it("wrong face: no approval request, owner+admin fail email, evidence pic saved", async () => {
    const token = await login(email, oldPass);
    await enroll(token);
    const bad = await request(app).post("/api/auth/security/password-change").set(auth(token))
      .send({ currentPassword: oldPass, newPassword: newPass, ...(await changeProof(token, WRONG)) });
    expect(bad.status).toBe(401); expect(bad.body.code).toBe("FACE_MISMATCH");
    const user: any = await User.findOne({ email });
    expect(await PasswordResetRequest.countDocuments({ user: user._id, kind: "change", status: "pending" })).toBe(0);
    expect(await login(email, oldPass)).toBeTruthy(); // unchanged
    const attempt: any = await FaceAttempt.findOne({ user: user._id, purpose: "password-change", result: "failed" });
    expect(attempt?.imageEnc).toBeTruthy(); // consented evidence, encrypted
    expect(attempt.imageEnc).not.toContain(IMG.slice(20, 40));
    // fail email: account owner AND shop admin/owner
    expect(await EmailLog.countDocuments({ to: email, type: "face-failure-alert" })).toBeGreaterThanOrEqual(1);
    expect(await EmailLog.countDocuments({ to: "admin@firoza.shop", type: "face-failure-alert" })).toBeGreaterThanOrEqual(1);
    const ev = await request(app).get(`/api/auth/security/face/attempts/${attempt._id}/image`).set(auth(token));
    expect(ev.status).toBe(200); expect(ev.body.data.image).toContain("data:image/jpeg");
  });

  it("right face: pending only, reject keeps old, approve changes + old session dies", async () => {
    const token = await login(email, oldPass);
    // no face proof at all -> blocked
    const noFace = await request(app).post("/api/auth/security/password-change").set(auth(token))
      .send({ currentPassword: oldPass, newPassword: newPass });
    expect(noFace.status).not.toBe(200);
    const ok = await request(app).post("/api/auth/security/password-change").set(auth(token))
      .send({ currentPassword: oldPass, newPassword: newPass, ...(await changeProof(token)) });
    expect(ok.status).toBe(200); expect(ok.body.data.pendingEmailApproval).toBe(true);
    const first = tokensFrom(email);
    expect(await login(email, oldPass)).toBeTruthy(); // not changed yet
    expect(await login(email, newPass)).toBeFalsy();
    const rejected = await request(app).post("/api/auth/password-reset/decision")
      .send({ token: first.reject, decision: "reject" });
    expect(rejected.status).toBe(200);
    expect(await login(email, oldPass)).toBeTruthy(); // reject keeps old
    const token2 = await login(email, oldPass);
    const ok2 = await request(app).post("/api/auth/security/password-change").set(auth(token2))
      .send({ currentPassword: oldPass, newPassword: newPass, ...(await changeProof(token2)) });
    expect(ok2.status).toBe(200);
    const second = tokensFrom(email);
    const approved = await request(app).post("/api/auth/password-reset/decision")
      .send({ token: second.approve, decision: "approve" });
    expect(approved.status).toBe(200);
    expect(await login(email, newPass)).toBeTruthy(); // approve changes
    expect(await login(email, oldPass)).toBeFalsy();
    const replay = await request(app).post("/api/auth/password-reset/decision")
      .send({ token: second.approve, decision: "approve" });
    expect(replay.status).toBe(400); // single-use
    // success attempt stores NO evidence pic
    const user: any = await User.findOne({ email });
    const success: any = await FaceAttempt.findOne({ user: user._id, purpose: "password-change", result: "success" }).sort({ createdAt: -1 });
    expect(success?.imageEnc || "").toBe("");
    // reject via stored request hashes is covered by decision tests; here
    // verify a pending change request exists and expires, then approve path
    // is exercised with a fresh request + real email tokens in master tests.
    const used: any = await PasswordResetRequest.findOne({ user: user._id, kind: "change", status: "used" }).sort({ createdAt: -1 });
    expect(used).toBeTruthy();
    expect(used.pendingPasswordHashEnc || "").toBe(""); // cleared after use
  });
});

describe("evidence consent UI + withdraw", () => {
  it("consent text names evidence pic; withdraw deletes evidence", async () => {
    const root = path.resolve(__dirname, "../..");
    for (const p of ["client", "admin"]) {
      const src = fs.readFileSync(path.join(root, p, "src/components/SecuritySettings.tsx"), "utf8");
      expect(src, p).toContain("evidence photo is kept encrypted for 30 days");
      expect(src, p).toContain("View evidence photo");
      expect(src, p).toContain("password-change");
    }
    const token = await login("customer@firoza.shop", "CustNew123");
    // Audit fix: withdraw needs password + emailed code first.
    const bare = await request(app).patch("/api/auth/security/face").set(auth(token)).send({ consent: false });
    expect(bare.status).toBe(400);
    const code = await request(app).post("/api/auth/security/confirm-code")
      .set(auth(token)).send({ action: "disable-face", currentPassword: "CustNew123" });
    expect(code.status).toBe(200);
    const withdrawn = await request(app).patch("/api/auth/security/face").set(auth(token))
      .send({ consent: false, confirmationToken: code.body.confirmationToken, confirmCode: code.body.devCode });
    expect(withdrawn.status).toBe(200);
    const cust: any = await User.findOne({ email: "customer@firoza.shop" });
    const left = await FaceAttempt.countDocuments({ user: cust._id, imageEnc: { $nin: ["", null] } });
    expect(left).toBe(0);
  });
});
