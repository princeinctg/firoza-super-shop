import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Notification, OperatorInvite, EmailLog } from "../src/models";

// King (2026-12-24): operator email/password set -> operator Gmail-e
// invite jabe, plain password na, one-time set-password link.
let mongo: MongoMemoryServer, app: any, adminToken = "";
const mails: any[] = [];
const inviteMail = (to: string, from = 0) => mails.slice(from).find(m =>
  m.to?.[0]?.email === to && String(m.subject).includes("operator account ready"));
const tokenOf = (mail: any) =>
  decodeURIComponent(String(mail.textContent).match(/operator-invite\?token=([^\s]+)/)![1]);

beforeAll(async () => {
  process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "firozasuparshop@gmail.com";
  vi.stubGlobal("fetch", async (url: any, init: any) => {
    if (String(url).includes("api.brevo.com")) {
      mails.push(JSON.parse(init.body));
      return { ok: true, status: 201, text: async () => "{}", json: async () => ({}) };
    }
    throw new Error("unexpected fetch " + url);
  });
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  const r = await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123", panel: "admin" });
  adminToken = r.body.token;
}, 120000);
afterAll(async () => {
  vi.unstubAllGlobals(); delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  await mongoose.disconnect(); await mongo.stop();
});
const auth = () => ({ Authorization: `Bearer ${adminToken}` });

describe("operator invite email", () => {
  let opId = "";
  it("create operator -> invite to operator Gmail, no plain password, admin bell", async () => {
    const from = mails.length;
    const r = await request(app).post("/api/admin/operators").set(auth())
      .send({ name: "Invite Op", email: "invite-op@test.shop", password: "SecretOp123", phones: [] });
    expect(r.status).toBe(201);
    expect(r.body.invite.sent).toBe(true);
    opId = r.body.data.id;
    const mail = inviteMail("invite-op@test.shop", from);
    expect(mail).toBeTruthy();
    expect(mail.textContent).toContain("Login email: invite-op@test.shop");
    expect(mail.textContent).toContain("firoza-super-shop-operator.onrender.com/login");
    expect(mail.textContent).toContain("firoza-super-shop-1j8x.vercel.app/login");
    expect(mail.textContent).toContain("Continue with Google");
    expect(mail.textContent).not.toContain("SecretOp123");
    expect(mail.htmlContent).not.toContain("SecretOp123");
    const logs: any[] = await EmailLog.find({ type: "operator-invite" }).lean();
    expect(JSON.stringify(logs)).not.toContain("SecretOp123");
    expect(await Notification.findOne({ type: "operator-invite" })).toBeTruthy();
  });

  it("set-password link works once; operator logs in with own password", async () => {
    const token = tokenOf(inviteMail("invite-op@test.shop"));
    const page = await request(app).get("/api/auth/operator-invite").query({ token });
    expect(page.status).toBe(200);
    expect(page.text).toContain("invite-op@test.shop");
    const post = await request(app).post("/api/auth/operator-invite")
      .send({ token, newPassword: "MyOwnPass456", confirmPassword: "MyOwnPass456" });
    expect(post.status).toBe(200);
    const reuse = await request(app).post("/api/auth/operator-invite")
      .send({ token, newPassword: "OtherPass789", confirmPassword: "OtherPass789" });
    expect(reuse.status).toBe(400);
    const login = await request(app).post("/api/auth/login")
      .send({ email: "invite-op@test.shop", password: "MyOwnPass456", panel: "operator" });
    expect(login.status).toBe(200);
  });

  it("email change -> invite to NEW gmail; expired token rejected; resend works", async () => {
    const from = mails.length;
    const r = await request(app).patch(`/api/admin/operators/${opId}`).set(auth())
      .send({ email: "invite-op2@test.shop" });
    expect(r.status).toBe(200);
    expect(r.body.invite.sent).toBe(true);
    const mail = inviteMail("invite-op2@test.shop", from);
    expect(mail).toBeTruthy();
    const token = tokenOf(mail);
    await OperatorInvite.updateMany({ status: "pending" },
      { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app).post("/api/auth/operator-invite")
      .send({ token, newPassword: "ExpiredPass123", confirmPassword: "ExpiredPass123" });
    expect(expired.status).toBe(400);
    const from2 = mails.length;
    const resend = await request(app).post(`/api/admin/operators/${opId}/invite`).set(auth()).send({});
    expect(resend.status).toBe(200);
    expect(resend.body.invite.sent).toBe(true);
    expect(inviteMail("invite-op2@test.shop", from2)).toBeTruthy();
  });
});
