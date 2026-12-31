import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { join } from "path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { AuthSession, DeviceToken, User } from "../src/models";
import { buildFcmMessage, channelForCategory, fcmConfigured, parseServiceAccount } from "../src/fcm";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: persistent login, refresh rotation, multi-device", () => {
  it("admin + operator login returns refresh; second device does not kick first", async () => {
    const a1 = await login("admin@firoza.shop", "Admin123");
    expect(a1.status).toBe(200);
    expect(a1.body.token).toBeTruthy(); expect(a1.body.refreshToken).toContain(".");
    // Create operator directly, then two device logins.
    const bcrypt = (await import("bcryptjs")).default;
    await User.create({ name: "Op Test", email: "op-session@example.com",
      passwordHash: await bcrypt.hash("secret123", 10), role: "operator", emailVerified: true });
    const o1 = await login("op-session@example.com", "secret123");
    const o2 = await login("op-session@example.com", "secret123");
    expect(o1.body.refreshToken).toBeTruthy(); expect(o2.body.refreshToken).toBeTruthy();
    expect(o1.body.refreshToken).not.toBe(o2.body.refreshToken);
    // First device still valid after second login (multi-device).
    expect((await request(app).get("/api/auth/me").set(auth(o1.body.token))).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(o2.body.token))).status).toBe(200);
    const sessions = await request(app).get("/api/auth/sessions").set(auth(o1.body.token));
    expect(sessions.body.data.length).toBeGreaterThanOrEqual(2);
    // Refresh rotation: old refresh dies, new pair works.
    const rotated = await request(app).post("/api/auth/refresh").send({ refreshToken: o1.body.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.refreshToken).not.toBe(o1.body.refreshToken);
    expect((await request(app).get("/api/auth/me").set(auth(rotated.body.token))).status).toBe(200);
    // King 2026-12-24: lost rotation response (PWA reload/network) —
    // replaying the just-rotated token within 24h mints a fresh
    // pair instead of logging staff out; it never revokes the family.
    const replay = await request(app).post("/api/auth/refresh").send({ refreshToken: o1.body.refreshToken });
    expect(replay.status).toBe(200); expect(replay.body.refreshToken).toBeTruthy();
    const rotated2 = await request(app).post("/api/auth/refresh").send({ refreshToken: rotated.body.refreshToken });
    expect(rotated2.status).toBe(200);
    // Replay long after rotation: rejected as SESSION_ROTATED, but the
    // current family token still works (no mass logout).
    await AuthSession.updateMany({ familyId: { $exists: true }, replacedBy: { $exists: true } },
      { $set: { revokedAt: new Date(Date.now() - 25 * 3600_000) } });
    const oldReplay = await request(app).post("/api/auth/refresh").send({ refreshToken: o1.body.refreshToken });
    expect(oldReplay.status).toBe(401); expect(oldReplay.body.code).toBe("SESSION_ROTATED");
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken: rotated2.body.refreshToken })).status).toBe(200);
    // Other device family untouched.
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken: o2.body.refreshToken })).status).toBe(200);
    // Stored refresh is hashed, never the raw secret.
    const stored: any[] = await AuthSession.find({}).lean();
    expect(stored.every(x => !String(o2.body.refreshToken).includes(x.refreshHash))).toBe(true);
  });

  it("manual logout revokes only this device; admin can revoke a session", async () => {
    const d1 = await login("op-session@example.com", "secret123");
    const d2 = await login("op-session@example.com", "secret123");
    expect((await request(app).post("/api/auth/logout").set(auth(d1.body.token))
      .send({ refreshToken: d1.body.refreshToken })).status).toBe(200);
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken: d1.body.refreshToken })).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(auth(d1.body.token))).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(auth(d2.body.token))).status).toBe(200);
    const admin = await login("admin@firoza.shop", "Admin123");
    const op: any = await User.findOne({ email: "op-session@example.com" });
    const list = await request(app).get(`/api/admin/users/${op._id}/sessions`).set(auth(admin.body.token));
    expect(list.status).toBe(200); expect(list.body.data.length).toBeGreaterThan(0);
    const target = list.body.data[0].id;
    expect((await request(app).delete(`/api/auth/sessions/${target}`).set(auth(admin.body.token))).status).toBe(200);
    // Customer cannot revoke someone else's session.
    await request(app).post("/api/auth/register").send({ name: "Cust Sess", email: "cust-sess@example.com",
      phone: "01744444441", password: "secret123", updateConsent: true });
    const cust = await login("cust-sess@example.com", "secret123");
    const list2 = await request(app).get(`/api/admin/users/${op._id}/sessions`).set(auth(admin.body.token));
    if (list2.body.data[0])
      expect((await request(app).delete(`/api/auth/sessions/${list2.body.data[0].id}`).set(auth(cust.body.token))).status).toBe(404);
  });

  it("no idle logout / single-session code remains; clients rotate refresh", () => {
    const shell = read("operator/src/components/Shell.tsx");
    expect(shell).not.toContain("idleLogout");
    expect(shell).not.toContain("NEXT_PUBLIC_OPERATOR_IDLE_MINUTES");
    expect(shell).toMatch(/\/api\/auth\/logout|logoutCurrentDevice/);
    for (const p of ["admin/src/lib/api.ts", "operator/src/lib/api.ts"]) {
      const s = read(p);
      expect(s).toContain("firoza-admin-refresh-token");
      expect(s).toContain("/api/auth/refresh");
      expect(s).toContain("/login?expired=1");
      // Transient refresh failure must never clear the session.
      expect(s).toContain("refreshStaffSessionDetailed");
      expect(s).toContain('"transient"');
      expect(s).toContain("firoza-staff-refresh");
    }
    expect(read("client/src/lib/api.ts")).toContain("firoza-refresh-token");
    expect(read("server/src/app.ts")).not.toContain("Operator single-session");
  });
});

describe("King: notification devices + FCM preparation", () => {
  it("device registration is role-bound, categories filtered, status honest", async () => {
    const cust = await login("cust-sess@example.com", "secret123");
    const token = "fcm-test-token-" + "x".repeat(40);
    const reg = await request(app).post("/api/notifications/devices").set(auth(cust.body.token))
      .send({ token, platform: "android", app: "customer", categories: ["orders", "delivery", "hack"] });
    expect(reg.status).toBe(200);
    expect(reg.body.data.fcmConfigured).toBe(false); // no owner Firebase yet
    const stored: any = await DeviceToken.findOne({ token });
    expect(stored.role).toBe("customer");
    expect(stored.categories).toEqual(["orders", "delivery"]);
    const status = await request(app).get("/api/notifications/push/status").set(auth(cust.body.token));
    expect(status.body.data).toMatchObject({ fcmConfigured: false, role: "customer", devices: 1 });
    expect((await request(app).post("/api/notifications/devices").send({ token })).status).toBe(401);
    // Another account logging in on same device moves the token.
    const admin = await login("admin@firoza.shop", "Admin123");
    const moved = await request(app).post("/api/notifications/devices").set(auth(admin.body.token))
      .send({ token, platform: "android", app: "admin" });
    expect(moved.body.data.moved).toBe(true);
    expect((await DeviceToken.findOne({ token }))?.role).toBe("admin");
    // Customer web-push subscription endpoint exists for all roles.
    expect((await request(app).get("/api/notifications/push/public-key").set(auth(cust.body.token))).status).toBe(200);
  });

  it("FCM payload: high priority, category channel, deep link; unconfigured sends nothing", () => {
    expect(fcmConfigured()).toBe(false);
    expect(parseServiceAccount("")).toBeNull();
    expect(parseServiceAccount("not-json")).toBeNull();
    expect(channelForCategory("mega")).toBe("firoza_info_v4");
    expect(channelForCategory("bogus")).toBe("firoza_info_v4");
    const m: any = buildFcmMessage("tok", { title: "New order", body: "FS-1", url: "/orders",
      category: "orders", type: "new-order", orderNumber: "FS-1", tag: "firoza-order" });
    expect(m.message.android.priority).toBe("HIGH");
    expect(m.message.data.channel).toBe("firoza_order_v6");
    expect(m.message.data).toMatchObject({ url: "/orders", orderNumber: "FS-1", category: "orders" });
  });

  it("native shells: mandatory notification gate, channels, bridge, deep link", () => {
    for (const p of [
      "mobile/native/src/com/firoza/supershop/MainActivity.java",
      "admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java",
      "operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java",
    ]) {
      const s = read(p);
      expect(s).toContain("FirozaNative");
      // King 2026-12-24 "access must deta hbe": not ask-once — a
      // non-cancelable gate on every open until granted, re-shown on deny.
      expect(s).toContain("requireNotificationAccess");
      expect(s).toContain("notifGateShowing");
      expect(s).toContain(".setCancelable(false)");
      expect(s).toContain("denied -> gate again");
      expect(s).not.toContain("notif_permission_asked");
      expect(s + read(p.replace("MainActivity.java","FirozaMessagingService.java"))).toContain("firoza_order_v6");
      expect(s).toContain("deepLinkUrl");
      expect(s).toContain("openNotificationSettings");
      expect(s).toContain("requestMicrophonePermission"); // mic bridge, tap-only
    }
    // Daraz permission set: location for CUSTOMER (checkout address) and
    // OPERATOR (delivery, on user tap only — manifest comment, no
    // background tracking); ADMIN keeps notifications/camera/photos only.
    for (const m of ["mobile/native/AndroidManifest.xml","admin-mobile/native/AndroidManifest.xml","operator-mobile/native/AndroidManifest.xml"]) {
      const manifest = read(m);
      // King 2026-12-29 mic APKs: RECORD_AUDIO present in all three apps
      // (voice order); asked on user tap only, never at launch.
      for (const ok of ["POST_NOTIFICATIONS","CAMERA","RECORD_AUDIO","READ_MEDIA_VISUAL_USER_SELECTED"])
        expect(manifest).toContain(ok);
      expect(manifest).not.toContain("ACCESS_BACKGROUND_LOCATION");
      if (m.startsWith("admin-mobile/")) {
        expect(manifest).not.toContain("ACCESS_COARSE_LOCATION");
        expect(manifest).not.toContain("ACCESS_FINE_LOCATION");
      } else {
        expect(manifest).toContain("ACCESS_COARSE_LOCATION");
        expect(manifest).toContain("ACCESS_FINE_LOCATION");
      }
      for (const no of ["READ_CALENDAR","READ_CONTACTS","READ_PHONE_STATE","NEARBY_WIFI_DEVICES","READ_MEDIA_AUDIO","BLUETOOTH"])
        expect(manifest).not.toContain(no);
    }
    expect(read("mobile/native/src/com/firoza/supershop/MainActivity.java")).toContain("requestLocationPermission");
    expect(read("client/public/sw.js")).toContain('addEventListener("push"');
    expect(read("FIREBASE-SETUP.md")).toContain("com.firoza.supershop.operator");
  });
});
