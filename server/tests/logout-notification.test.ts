import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Notification, User } from "../src/models";
import { hashPassword } from "../src/passwords";

let mongo: MongoMemoryServer, app: any;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Logout notification (King)", () => {
  it("customer logout creates own bell notification", async () => {
    const login = await request(app).post("/api/auth/login")
      .send({ email: "customer@firoza.shop", password: "Customer123" });
    const r = await request(app).post("/api/auth/logout")
      .set("Authorization", `Bearer ${login.body.token}`)
      .send({ refreshToken: login.body.refreshToken || "" });
    expect(r.status).toBe(200);
    const n: any = await Notification.findOne({ type: "logout", audience: "customer" }).lean();
    expect(n).toBeTruthy();
    expect(n.title).toContain("Logout");
  });

  it("operator logout alerts admin bell", async () => {
    await User.create({ name: "Logout Operator", email: "logout-op@test.shop",
      phone: "01799999999", role: "operator",
      passwordHash: await hashPassword("Operator123") });
    const login = await request(app).post("/api/auth/login")
      .send({ email: "logout-op@test.shop", password: "Operator123" });
    expect(login.body.token).toBeTruthy();
    const r = await request(app).post("/api/auth/logout")
      .set("Authorization", `Bearer ${login.body.token}`)
      .send({ refreshToken: login.body.refreshToken || "" });
    expect(r.status).toBe(200);
    const n: any = await Notification.findOne({ type: "logout", audience: "admin" }).lean();
    expect(n).toBeTruthy();
    expect(n.message).toContain("Logout Operator");
    expect(n.recipientRoles).toContain("admin");
  });
});
