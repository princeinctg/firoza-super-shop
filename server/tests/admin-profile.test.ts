import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";

let mongo: MongoMemoryServer, app: any, adminToken = "", opToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  expect(adminToken).toBeTruthy();
  await request(app).post("/api/admin/operators").set(auth(adminToken))
    .send({ name: "Op Profile", email: "op-profile@test.shop", password: "Operator123", phones: "01711111111" });
  opToken = (await request(app).post("/api/auth/login")
    .send({ email: "op-profile@test.shop", password: "Operator123" })).body.token;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: admin custom profile system", () => {
  it("admin saves name/title/bio/phone/whatsapp/address + custom fields, me returns them", async () => {
    const r = await request(app).patch("/api/auth/profile").set(auth(adminToken)).send({
      name: "Zakaria Islam Farhan", title: "মালিক / Owner", bio: "Firoza Super Shop",
      phone: "01712345678", whatsapp: "+8801712345678", profileAddress: "Halishahar L Block",
      customFields: [{ label: "দোকানের সময়", value: "সকাল ৯টা – রাত ১০টা" }, { label: "", value: "" }],
    });
    expect(r.status).toBe(200);
    expect(r.body.user.title).toContain("Owner");
    expect(r.body.user.whatsapp).toBe("01712345678");
    expect(r.body.user.customFields).toHaveLength(1);
    const me = await request(app).get("/api/auth/me").set(auth(adminToken));
    expect(me.body.user.name).toBe("Zakaria Islam Farhan");
    expect(me.body.user.customFields[0].label).toBe("দোকানের সময়");
  });

  it("rejects bad whatsapp, incomplete custom field, too many fields", async () => {
    for (const body of [{ whatsapp: "123" }, { customFields: [{ label: "x", value: "" }] },
      { customFields: Array.from({ length: 11 }, (_, i) => ({ label: "l" + i, value: "v" })) }]) {
      const r = await request(app).patch("/api/auth/profile").set(auth(adminToken)).send(body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("operator cannot use custom profile fields (King rule)", async () => {
    for (const body of [{ title: "Boss" }, { bio: "x" }, { whatsapp: "01712345678" },
      { profileAddress: "x" }, { customFields: [{ label: "a", value: "b" }] }]) {
      const r = await request(app).patch("/api/auth/profile").set(auth(opToken)).send(body);
      expect(r.status, JSON.stringify(body)).toBe(403);
    }
  });

  it("login email change needs current password + emailed code; old session revoked, new email logs in", async () => {
    const noPass = await request(app).patch("/api/auth/profile").set(auth(adminToken))
      .send({ email: "owner@firoza.shop" });
    expect(noPass.status).toBe(400);
    const noCode = await request(app).patch("/api/auth/profile").set(auth(adminToken))
      .send({ email: "owner@firoza.shop", currentPassword: "Admin123" });
    expect(noCode.status).toBe(400); // audit: password alone is not enough
    const code = await request(app).post("/api/auth/security/confirm-code")
      .set(auth(adminToken)).send({ action: "change-email", currentPassword: "Admin123", newEmail: "owner@firoza.shop" });
    expect(code.status).toBe(200);
    expect(code.body.devCode).toMatch(/^\d{6}$/); // old email code
    expect(code.body.devNewCode).toMatch(/^\d{6}$/); // new email code
    const ok = await request(app).patch("/api/auth/profile").set(auth(adminToken))
      .send({ email: "owner@firoza.shop", currentPassword: "Admin123",
        confirmationToken: code.body.confirmationToken, confirmCode: code.body.devCode,
        newEmailToken: code.body.newEmailToken, newEmailCode: code.body.devNewCode });
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe("owner@firoza.shop");
    expect(ok.body.token).toBeTruthy();
    const oldSession = await request(app).get("/api/auth/me").set(auth(adminToken));
    expect(oldSession.status).toBe(401);
    const login = await request(app).post("/api/auth/login")
      .send({ email: "owner@firoza.shop", password: "Admin123" });
    expect(login.status).toBe(200);
  });
});
