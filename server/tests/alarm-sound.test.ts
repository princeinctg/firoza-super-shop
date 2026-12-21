import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";

let mongo: MongoMemoryServer, app: any, adminToken = "", customerToken = "";
// Minimal valid WAV header (RIFF/WAVE) base64.
const WAV = "data:audio/wav;base64," + Buffer.concat([
  Buffer.from("RIFF"), Buffer.from([36, 0, 0, 0]), Buffer.from("WAVEfmt "),
  Buffer.alloc(32),
]).toString("base64");
const auth = () => ({ Authorization: `Bearer ${adminToken}` });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  customerToken = (await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
  expect(adminToken).toBeTruthy();
}, 120000);
afterAll(async () => { vi.unstubAllGlobals(); await mongoose.disconnect(); await mongo.stop(); });

describe("custom admin alarm sound (default always fallback)", () => {
  it("starts on default, admin only", async () => {
    const noAuth = await request(app).get("/api/admin/settings/alarm-sound");
    expect(noAuth.status).toBe(401);
    const customer = await request(app).get("/api/admin/settings/alarm-sound")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(customer.status).toBe(403);
    const r = await request(app).get("/api/admin/settings/alarm-sound").set(auth());
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ mode: "default", hasCustom: false, customUrl: "" });
  });

  it("cannot select custom before uploading", async () => {
    const r = await request(app).post("/api/admin/settings/alarm-sound").set(auth()).send({ mode: "custom" });
    expect(r.status).toBe(400);
  });

  it("rejects fake audio", async () => {
    const fake = "data:audio/mpeg;base64," + Buffer.from("not audio at all").toString("base64");
    const r = await request(app).post("/api/admin/settings/alarm-sound").set(auth()).send({ dataUrl: fake, name: "x.mp3" });
    expect(r.status).toBe(400);
  });

  it("admin uploads custom sound -> custom active, persists", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ secure_url: "https://res.cloudinary.com/vaaejjvb/video/upload/alarm.wav" }),
    })));
    const r = await request(app).post("/api/admin/settings/alarm-sound").set(auth())
      .send({ dataUrl: WAV, name: "my-alarm.wav" });
    expect(r.status).toBe(200);
    expect(r.body.provider).toBe("cloudinary");
    expect(r.body.data).toMatchObject({ mode: "custom", hasCustom: true, customName: "my-alarm.wav" });
    vi.unstubAllGlobals();
    const got = await request(app).get("/api/admin/settings/alarm-sound").set(auth());
    expect(got.body.data.mode).toBe("custom");
    expect(got.body.data.customUrl).toContain("cloudinary");
  });

  it("can switch back to default and re-select custom (file kept)", async () => {
    const d = await request(app).post("/api/admin/settings/alarm-sound").set(auth()).send({ mode: "default" });
    expect(d.body.data).toMatchObject({ mode: "default", hasCustom: true });
    const c = await request(app).post("/api/admin/settings/alarm-sound").set(auth()).send({ mode: "custom" });
    expect(c.body.data.mode).toBe("custom");
  });

  it("delete removes custom, back to default", async () => {
    const r = await request(app).delete("/api/admin/settings/alarm-sound").set(auth());
    expect(r.body.data).toMatchObject({ mode: "default", hasCustom: false, customUrl: "" });
  });
});
