import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { join } from "path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User } from "../src/models";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  const bcrypt = (await import("bcryptjs")).default;
  await User.create({ name: "Op Device", email: "op-device@example.com",
    passwordHash: await bcrypt.hash("secret123", 10), role: "operator", emailVerified: true });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King 2026-12-28: bar-bar logout fix", () => {
  it("rotation by native does not 401 the web access token", async () => {
    const o = await login("op-device@example.com", "secret123");
    expect(o.status).toBe(200);
    const rotated = await request(app).post("/api/auth/refresh")
      .send({ refreshToken: o.body.refreshToken });
    expect(rotated.status).toBe(200);
    // Old access token (session row revoked BY ROTATION) still works
    // inside its 1h life — this was the web/app ping-pong logout.
    expect((await request(app).get("/api/auth/me").set(auth(o.body.token))).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(rotated.body.token))).status).toBe(200);
    // Explicit logout still kills immediately.
    await request(app).post("/api/auth/logout").set(auth(rotated.body.token))
      .send({ refreshToken: rotated.body.refreshToken });
    expect((await request(app).get("/api/auth/me").set(auth(rotated.body.token))).status).toBe(401);
  });

  it("client never overwrites newer native session; proactive refresh exists", () => {
    for (const p of ["admin/src/lib/api.ts", "operator/src/lib/api.ts"]) {
      const s = read(p);
      expect(s).toContain("adoptNativeStaffSession()) return true");
      expect(s).toContain("ensureStaffSessionFresh");
    }
    for (const p of ["admin/src/components/Shell.tsx", "operator/src/components/Shell.tsx"])
      expect(read(p)).toContain("ensureStaffSessionFresh");
  });
});

describe("King: device login history + logout device/all", () => {
  it("admin sees staff devices, operator only own; logout family works", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const op1 = await login("op-device@example.com", "secret123");
    const op2 = await login("op-device@example.com", "secret123");
    const adminView = await request(app).get("/api/auth/devices").set(auth(admin.body.token));
    expect(adminView.status).toBe(200);
    const opRows = adminView.body.data.filter((r: any) => r.email === "op-device@example.com");
    expect(opRows.length).toBeGreaterThanOrEqual(2);
    expect(opRows[0]).toHaveProperty("loginAt");
    expect(opRows[0]).toHaveProperty("lastActiveAt");
    expect(JSON.stringify(adminView.body)).not.toContain("refreshHash");
    const opView = await request(app).get("/api/auth/devices").set(auth(op1.body.token));
    expect(opView.body.data.every((r: any) => r.email === "op-device@example.com")).toBe(true);
    expect(opView.body.data.some((r: any) => r.current)).toBe(true);
    // Admin logs out one operator device family.
    const target = opRows.find((r: any) => r.active);
    const del = await request(app).delete(`/api/auth/devices/${target.familyId}`)
      .set(auth(admin.body.token));
    expect(del.status).toBe(200);
    // Operator cannot logout-all another user.
    const adminUser: any = await User.findOne({ email: "admin@firoza.shop" });
    const opFresh = await login("op-device@example.com", "secret123");
    const forbidden = await request(app).post("/api/auth/devices/logout-all")
      .set(auth(opFresh.body.token)).send({ userId: String(adminUser._id) });
    expect(forbidden.status).toBe(403);
    // Admin force-logout-all operator: both op tokens die.
    const opUser: any = await User.findOne({ email: "op-device@example.com" });
    const all = await request(app).post("/api/auth/devices/logout-all")
      .set(auth(admin.body.token)).send({ userId: String(opUser._id) });
    expect(all.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(op1.body.token))).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(auth(op2.body.token))).status).toBe(401);
    expect((await request(app).post("/api/auth/refresh")
      .send({ refreshToken: op1.body.refreshToken })).status).toBe(401);
  });
});

describe("King: password change = logout all incl current; emergency controls", () => {
  it("admin resets operator password: current + other sessions die", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const op: any = await User.findOne({ email: "op-device@example.com" });
    const a = await login("op-device@example.com", "secret123");
    const b = await login("op-device@example.com", "secret123");
    const changed = await request(app).patch(`/api/admin/operators/${op._id}`)
      .set(auth(admin.body.token)).send({ password: "opnewpass789" });
    expect(changed.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(a.body.token))).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(auth(b.body.token))).status).toBe(401);
    expect((await login("op-device@example.com", "secret123")).status).toBe(401);
    expect((await login("op-device@example.com", "opnewpass789")).status).toBe(200);
    // Trusted-direct + profile paths: tokenVersion bump, no reissue.
    const src = read("server/src/app.ts");
    expect(src).toContain("password change = logout EVERY device");
    expect(src).toContain("no fresh session is issued");
  });

  it("admin emergency: block instantly, reset password, re-enable", async () => {
    const admin = await login("admin@firoza.shop", "Admin123");
    const op: any = await User.findOne({ email: "op-device@example.com" });
    const live = await login("op-device@example.com", "opnewpass789");
    const blocked = await request(app).post(`/api/admin/operators/${op._id}/emergency`)
      .set(auth(admin.body.token)).send({ action: "block" });
    expect(blocked.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(live.body.token))).status).toBe(401);
    expect((await login("op-device@example.com", "opnewpass789")).status).toBe(403);
    const unblocked = await request(app).post(`/api/admin/operators/${op._id}/emergency`)
      .set(auth(admin.body.token)).send({ action: "unblock" });
    expect(unblocked.status).toBe(200);
    const live2 = await login("op-device@example.com", "opnewpass789");
    expect(live2.status).toBe(200);
    const reset = await request(app).post(`/api/admin/operators/${op._id}/emergency`)
      .set(auth(admin.body.token)).send({ action: "reset-password" });
    expect(reset.status, JSON.stringify(reset.body)).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(live2.body.token))).status).toBe(401);
    expect((await login("op-device@example.com", "opnewpass789")).status).toBe(401);
    // Operator cannot call emergency on self/others.
    const bcrypt = (await import("bcryptjs")).default;
    await User.updateOne({ _id: op._id }, { $set: { passwordHash: await bcrypt.hash("back12345", 10) } });
    const live3 = await login("op-device@example.com", "back12345");
    const denied = await request(app).post(`/api/admin/operators/${op._id}/emergency`)
      .set(auth(live3.body.token)).send({ action: "logout-all" });
    expect(denied.status).toBe(403);
  });

  it("UI surfaces exist: devices pages + emergency controls + confirm", () => {
    expect(read("admin/src/app/security/devices/page.tsx")).toContain("DeviceHistory");
    expect(read("operator/src/app/devices/page.tsx")).toContain("DeviceHistory");
    expect(read("admin/src/components/DeviceHistory.tsx")).toContain("Logout all devices");
    const oc = read("admin/src/components/OperatorControl.tsx");
    expect(oc).toContain("emergency");
    expect(oc).toContain("Force logout all");
    expect(oc).toContain("confirm(");
  });
});
