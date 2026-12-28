import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Notification, LoginConfirmRequest } from "../src/models";
import { hashPassword } from "../src/passwords";
import { parseUserAgent, requestContext, deviceInfoLines } from "../src/security";

// King (2026-12-24): Admin/Operator login -> email "Ami login korsi /
// Ami kori nai" + full device info. No = revoke all + password change.
let mongo: MongoMemoryServer, app: any;
const mails: any[] = [];
const UA_ANDROID = "Mozilla/5.0 (Linux; Android 14; POCO X2 Build/UKQ1.231003.002) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.43 Mobile Safari/537.36 Edg/120.0.2210.91";
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 10000) => {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 150)); }
  return false;
};
const loginMail = (panel: string, from = 0) =>
  mails.slice(from).find(m => String(m.subject).includes(`${panel} login hoyeche — apni korsen`));
const tokenOf = (mail: any, decision: string) => {
  const m = String(mail.textContent).match(new RegExp(`login-confirm\\?token=([^&\\s]+)&decision=${decision}`));
  return m ? decodeURIComponent(m[1]) : "";
};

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
  await User.create({ name: "Confirm Operator", email: "confirm-op@test.shop",
    passwordHash: await hashPassword("Operator123"), role: "operator", emailVerified: true });
  app = createApp();
}, 120000);
afterAll(async () => {
  vi.unstubAllGlobals(); delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  await mongoose.disconnect(); await mongo.stop();
});

describe("device info parsing (King: sob info)", () => {
  it("Android UA: model, OS+browser version", () => {
    const p = parseUserAgent(UA_ANDROID);
    expect(p.model).toBe("POCO X2");
    expect(p.os).toBe("Android"); expect(p.osVersion).toBe("14");
    expect(p.browser).toBe("Microsoft Edge"); expect(p.browserVersion).toContain("120");
    expect(p.device).toBe("Mobile phone");
  });
  it("Windows UA + client hints + panel deviceInfo", () => {
    const ctx = requestContext({ headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
      "sec-ch-ua-model": '"SM-A155F"', "sec-ch-ua-platform": '"Android"',
      "sec-ch-ua-platform-version": '"14.0.0"', "cf-ipcity": "Chattogram", "cf-ipcountry": "BD",
      "accept-language": "bn-BD,bn;q=0.9",
    }, ip: "103.1.2.3", body: { deviceInfo: { timezone: "Asia/Dhaka", language: "bn-BD", screen: "412x915" } } } as any);
    expect(ctx.deviceModel).toBe("SM-A155F");
    expect(ctx.timezone).toBe("Asia/Dhaka");
    expect(ctx.screen).toBe("412x915");
    const lines = deviceInfoLines(ctx).join("\n");
    for (const f of ["Device type:", "Device name/model: SM-A155F", "OS:", "Browser: Chrome 131",
      "IP address: 103.1.2.3", "Approximate location: Chattogram, BD",
      "Timezone: Asia/Dhaka", "Language: bn-BD", "Screen size: 412x915"])
      expect(lines).toContain(f);
  });
});

describe("admin login confirm flow", () => {
  it("admin login -> alert email+bell with device info; GET changes nothing; Yes confirms once", async () => {
    const from = mails.length;
    const r = await request(app).post("/api/auth/login").set("User-Agent", UA_ANDROID)
      .send({ email: "admin@firoza.shop", password: "Admin123", panel: "admin",
        deviceInfo: { timezone: "Asia/Dhaka", language: "en-US", screen: "412x915" } });
    expect(r.status).toBe(200);
    expect(await waitFor(() => !!loginMail("Admin", from))).toBe(true);
    const mail = loginMail("Admin", from);
    expect(mail.to[0].email).toBeTruthy();
    expect(mail.headers["X-Mailin-Track-Clicks"]).toBe("false");
    expect(mail.headers["X-Mailin-Track-Opens"]).toBe("false");
    for (const f of ["Yes, it was me", "No, it wasn't me", "POCO X2", "Android 14",
      "Microsoft Edge", "Timezone: Asia/Dhaka", "Screen size: 412x915", "Panel: Admin"])
      expect(mail.textContent).toContain(f);
    expect(await waitFor(async () =>
      !!(await Notification.findOne({ type: "login-confirm", title: /Admin login/ })))).toBe(true);
    const yes = tokenOf(mail, "yes");
    expect(yes).toBeTruthy();
    const page = await request(app).get("/api/auth/login-confirm").query({ token: yes, decision: "yes" });
    expect(page.status).toBe(200);
    expect(page.text).toContain("Yes, it was me");
    // GET alone changed nothing.
    expect(await LoginConfirmRequest.countDocuments({ status: "pending", panel: "admin" })).toBeGreaterThan(0);
    const post = await request(app).post("/api/auth/login-confirm").send({ token: yes, decision: "yes" });
    expect(post.status).toBe(200);
    const reuse = await request(app).post("/api/auth/login-confirm").send({ token: yes, decision: "yes" });
    expect(reuse.status).toBe(400);
  });

  it("No -> sessions revoked, password change works, old fails, new works", async () => {
    const from = mails.length;
    const login = await request(app).post("/api/auth/login").set("User-Agent", UA_ANDROID)
      .send({ email: "admin@firoza.shop", password: "Admin123", panel: "admin" });
    expect(login.status).toBe(200);
    const oldToken = login.body.token;
    expect(await waitFor(() => !!loginMail("Admin", from))).toBe(true);
    const no = tokenOf(loginMail("Admin", from), "no");
    const post = await request(app).post("/api/auth/login-confirm").send({ token: no, decision: "no" });
    expect(post.status).toBe(200);
    expect(post.body.changeToken).toBeTruthy();
    // Old session dead.
    const me = await request(app).get("/api/notifications").set("Authorization", `Bearer ${oldToken}`);
    expect(me.status).toBe(401);
    const change = await request(app).post("/api/auth/login-confirm/password")
      .send({ token: post.body.changeToken, newPassword: "NewAdmin456", confirmPassword: "NewAdmin456" });
    expect(change.status).toBe(200);
    const reuse = await request(app).post("/api/auth/login-confirm/password")
      .send({ token: post.body.changeToken, newPassword: "OtherPass789", confirmPassword: "OtherPass789" });
    expect(reuse.status).toBe(400);
    const oldLogin = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123", panel: "admin" });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "NewAdmin456", panel: "admin" });
    expect(newLogin.status).toBe(200);
    expect(await Notification.findOne({ type: "password-changed" })).toBeTruthy();
  });

  it("expired token rejected", async () => {
    const from = mails.length;
    const login = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "NewAdmin456", panel: "admin" });
    expect(login.status).toBe(200);
    expect(await waitFor(() => !!loginMail("Admin", from))).toBe(true);
    const yes = tokenOf(loginMail("Admin", from), "yes");
    await LoginConfirmRequest.updateMany({ status: "pending", panel: "admin" },
      { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const post = await request(app).post("/api/auth/login-confirm").send({ token: yes, decision: "yes" });
    expect(post.status).toBe(400);
  });

  it("operator login -> alert to admin; No revokes operator sessions", async () => {
    const from = mails.length;
    const login = await request(app).post("/api/auth/login").set("User-Agent", UA_ANDROID)
      .send({ email: "confirm-op@test.shop", password: "Operator123", panel: "operator" });
    expect(login.status).toBe(200);
    expect(await waitFor(() => !!loginMail("Operator", from))).toBe(true);
    const mail = loginMail("Operator", from);
    expect(mail.textContent).toContain("Panel: Operator");
    const no = tokenOf(mail, "no");
    const post = await request(app).post("/api/auth/login-confirm").send({ token: no, decision: "no" });
    expect(post.status).toBe(200);
    expect(post.body.message).toContain("Operator sessions revoked");
    const me = await request(app).get("/api/notifications")
      .set("Authorization", `Bearer ${login.body.token}`);
    expect(me.status).toBe(401);
  });
});
