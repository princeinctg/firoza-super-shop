import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { join } from "path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order, Notification } from "../src/models";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
let mongo: MongoMemoryServer, app: any, tokenA = "", tokenB = "", userA: any, product: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const IMG = "data:image/png;base64,iVBORw0KGgo=";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  for (const [email, phone] of [["acc-a@example.com", "01711111113"], ["acc-b@example.com", "01722222224"]]) {
    await request(app).post("/api/auth/register").send({ name: "Acc", email, phone, password: "secret123", updateConsent: true });
  }
  tokenA = (await request(app).post("/api/auth/login").send({ email: "acc-a@example.com", password: "secret123" })).body.token;
  tokenB = (await request(app).post("/api/auth/login").send({ email: "acc-b@example.com", password: "secret123" })).body.token;
  userA = await User.findOne({ email: "acc-a@example.com" });
  expect(tokenA && tokenB).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: app access must — notification/camera/location/call", () => {
  it("mandatory gate in all panels, access list, no Not Now when strict", () => {
    for (const panel of ["client", "guest", "admin", "operator"]) {
      const s = read(`${panel}/src/components/NotificationPermissionBanner.tsx`);
      expect(s).toContain("Notification access must be allowed to use this app");
      expect(s).toContain("App access");
      expect(s).toContain("Camera / Photos");
      expect(s).toContain("no background tracking");
      expect(s).toContain("open your dialer");
      expect(s).toContain("Open Settings");
    }
    // staff strict even in browser; customer/guest strict in installed app
    expect(read("admin/src/components/NotificationPermissionBanner.tsx")).toContain("true || isStandaloneApp()");
    expect(read("client/src/components/NotificationPermissionBanner.tsx")).toContain("false || isStandaloneApp()");
  });

  it("native APK: mandatory dialog, showNotification bridge, POST_NOTIFICATIONS, tel dialer", () => {
    const javas = [
      "mobile/native/src/com/firoza/supershop/MainActivity.java",
      "admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java",
      "operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java",
    ];
    for (const j of javas) {
      const s = read(j);
      expect(s).toContain("requireNotificationAccess");
      expect(s).toContain("setCancelable(false)");
      expect(s).toContain("showNativeNotification");
      expect(s).toContain('"tel".equals(scheme)');
    }
    for (const m of ["mobile", "admin-mobile", "operator-mobile"])
      expect(read(`${m}/native/AndroidManifest.xml`)).toContain("POST_NOTIFICATIONS");
    // operator delivery location; admin has no location permission
    expect(read("operator-mobile/native/AndroidManifest.xml")).toContain("ACCESS_COARSE_LOCATION");
    expect(read("admin-mobile/native/AndroidManifest.xml")).not.toContain("ACCESS_FINE_LOCATION");
    // dialer intent needs no CALL_PHONE permission
    for (const m of ["mobile", "admin-mobile", "operator-mobile"])
      expect(read(`${m}/native/AndroidManifest.xml`)).not.toContain("CALL_PHONE");
  });

  it("review camera/gallery choice, denied guidance, visual search + checkout location on tap", () => {
    const rev = read("client/src/components/ProductReviews.tsx");
    expect(rev).toContain('capture="environment"');
    expect(rev).toContain("Add from gallery");
    expect(rev).toContain("still submit the review without a photo");
    expect(rev).toContain("requestCameraPermission");
    const vs = read("client/src/components/VisualSearch.tsx");
    expect(vs).toContain("requestCameraPermission");
    expect(vs).toContain("Open Settings");
    for (const panel of ["client", "guest"]) {
      const co = read(`${panel}/src/app/checkout/page.tsx`);
      expect(co).toContain("Use my location");
      expect(co).toContain("never in the background");
      expect(co).toContain("write your address manually");
    }
  });

  it("test notification goes to own devices/bell only", async () => {
    expect((await request(app).post("/api/notifications/push/test")).status).toBe(401);
    const r = await request(app).post("/api/notifications/push/test").set(auth(tokenA));
    expect(r.status).toBe(200);
    expect(r.body.data.fcmConfigured).toBe(false); // honest: no owner Firebase yet
    const feedA = await request(app).get("/api/notifications").set(auth(tokenA));
    expect(feedA.body.data.some((n: any) => /Test notification/.test(n.title))).toBe(true);
    const feedB = await request(app).get("/api/notifications").set(auth(tokenB));
    expect(feedB.body.data.some((n: any) => /Test notification/.test(n.title))).toBe(false);
    const status = await request(app).get("/api/notifications/push/status").set(auth(tokenA));
    expect(status.body.data.fcmConfigured).toBe(false);
  });

  it("review photo uploads to MongoDB and shows; text-only review also works", async () => {
    const mk = (n: string) => Order.create({
      orderNumber: n, user: userA._id,
      items: [{ product: product._id, name: product.name, price: product.price, quantity: 1 }],
      subtotal: product.price, total: product.price, deliveryCharge: 0,
      address: { fullName: "T", phone: "01712345678", area: "Halishahar", details: "House 1" },
      paymentStatus: "Paid", status: "Delivered", paymentMethod: "COD",
    });
    const o1: any = await mk("ACC-REV-1");
    const r = await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 5, comment: "pic review", images: [IMG], orderId: String(o1._id), orderItemId: String(o1.items[0]._id) });
    expect(r.status).toBe(201);
    expect(r.body.data.images[0]).toMatch(/\/api\/images\/[a-f0-9]{24}$/);
    const img = await request(app).get(r.body.data.images[0].replace(/^.*(\/api\/images\/)/, "/api/images/"));
    expect(img.status).toBe(200);
    const o2: any = await mk("ACC-REV-2");
    const r2 = await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 4, comment: "no pic", orderId: String(o2._id), orderItemId: String(o2.items[0]._id) });
    expect(r2.status).toBe(201);
    expect(await Notification.countDocuments({ type: "review-new" })).toBeGreaterThan(0);
  });
});
