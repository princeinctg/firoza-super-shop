import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Category, Product, Notification, Reminder } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", customerToken = "";
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const guestAddr = { fullName: "Guest Rahim", phone: "01712345678", area: "Dhanmondi", details: "House 1, Road 2" };

async function makeProduct(name: string, physicalStock: number, lowStockThreshold = 5) {
  const cat: any = await Category.findOne();
  return Product.create({
    name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Date.now() + Math.floor(Math.random() * 1e6),
    category: cat._id, price: 100, physicalStock, lowStockThreshold, isActive: true,
  });
}
const adminNotifs = (title: string) => Notification.find({ audience: "admin", title });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  customerToken = (await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
  expect(adminToken).toBeTruthy(); expect(customerToken).toBeTruthy();
}, 120000);
afterAll(async () => { vi.unstubAllGlobals(); await mongoose.disconnect(); await mongo.stop(); });

describe("Admin image upload", () => {
  it("falls back to base64 when Cloudinary fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    const r = await request(app).post("/api/admin/upload/image")
      .set("Authorization", `Bearer ${adminToken}`).send({ dataUrl: PNG_1PX });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, url: PNG_1PX, provider: "base64" });
    vi.unstubAllGlobals();
  });

  it("returns Cloudinary url on unsigned upload success", async () => {
    const fetchMock = vi.fn(async (url: string, opts: any) => {
      expect(url).toContain("api.cloudinary.com/v1_1/vaaejjvb/image/upload");
      expect(opts.body.get("upload_preset")).toBe("EcoCollect");
      expect(opts.body.get("file")).toBe(PNG_1PX);
      return { ok: true, status: 200, json: async () => ({ secure_url: "https://res.cloudinary.com/x/image.png" }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await request(app).post("/api/admin/upload/image")
      .set("Authorization", `Bearer ${adminToken}`).send({ dataUrl: PNG_1PX });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, url: "https://res.cloudinary.com/x/image.png", provider: "cloudinary" });
    vi.unstubAllGlobals();
  });

  it("signed upload when Cloudinary env keys are set; template secret never used", async () => {
    const crypto = await import("crypto");
    process.env.CLOUDINARY_CLOUD_NAME = "testcloud";
    process.env.CLOUDINARY_API_KEY = "123456789012345";
    process.env.CLOUDINARY_API_SECRET = "test-secret-value-123";
    try {
      const fetchMock = vi.fn(async (url: string, opts: any) => {
        expect(url).toContain("api.cloudinary.com/v1_1/testcloud/image/upload");
        expect(opts.body.get("api_key")).toBe("123456789012345");
        expect(opts.body.get("folder")).toBe("firoza-super-shop");
        const ts = opts.body.get("timestamp");
        const expected = crypto.createHash("sha1")
          .update(`folder=firoza-super-shop&timestamp=${ts}test-secret-value-123`).digest("hex");
        expect(opts.body.get("signature")).toBe(expected);
        return { ok: true, status: 200, json: async () => ({ secure_url: "https://res.cloudinary.com/testcloud/image.png" }) };
      });
      vi.stubGlobal("fetch", fetchMock);
      const r = await request(app).post("/api/admin/upload/image")
        .set("Authorization", `Bearer ${adminToken}`).send({ dataUrl: PNG_1PX });
      expect(r.body).toEqual({ success: true, url: "https://res.cloudinary.com/testcloud/image.png", provider: "cloudinary" });
      vi.unstubAllGlobals();
      // A pasted template line as the secret must fall back, never sign with it.
      process.env.CLOUDINARY_API_SECRET = "CLOUDINARY_URL=cloudinary://<your_api_key>:<your_api_secret>@testcloud";
      const fallbackMock = vi.fn(async (url: string, opts: any) => {
        expect(url).toContain("api.cloudinary.com/v1_1/vaaejjvb/image/upload");
        expect(opts.body.get("upload_preset")).toBe("EcoCollect");
        return { ok: true, status: 200, json: async () => ({ secure_url: "https://res.cloudinary.com/x/fallback.png" }) };
      });
      vi.stubGlobal("fetch", fallbackMock);
      const r2 = await request(app).post("/api/admin/upload/image")
        .set("Authorization", `Bearer ${adminToken}`).send({ dataUrl: PNG_1PX });
      expect(r2.body.provider).toBe("cloudinary");
      vi.unstubAllGlobals();
    } finally {
      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;
      vi.unstubAllGlobals();
    }
  });

  it("rejects non-image, mismatched magic bytes, oversize; admin only", async () => {
    const svg = await request(app).post("/api/admin/upload/image")
      .set("Authorization", `Bearer ${adminToken}`).send({ dataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" });
    expect(svg.status).toBe(400);
    const fake = await request(app).post("/api/admin/upload/image")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ dataUrl: "data:image/png;base64," + Buffer.from("not a png at all").toString("base64") });
    expect(fake.status).toBe(400);
    const big = Buffer.alloc(4 * 1024 * 1024 + 1);
    big.set([0x89, 0x50, 0x4e, 0x47], 0);
    const tooBig = await request(app).post("/api/admin/upload/image")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ dataUrl: "data:image/png;base64," + big.toString("base64") });
    expect(tooBig.status).toBe(413);
    const noAuth = await request(app).post("/api/admin/upload/image").send({ dataUrl: PNG_1PX });
    expect(noAuth.status).toBe(401);
    const customer = await request(app).post("/api/admin/upload/image")
      .set("Authorization", `Bearer ${customerToken}`).send({ dataUrl: PNG_1PX });
    expect(customer.status).toBe(403);
  });
});

describe("Admin reminders", () => {
  it("CRUD + fire creates admin notification and advances nextAt", async () => {
    const denied = await request(app).get("/api/admin/reminders").set("Authorization", `Bearer ${customerToken}`);
    expect(denied.status).toBe(403);

    const created = await request(app).post("/api/admin/reminders")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Stock check করুন", message: "Low stock list দেখুন", intervalMinutes: 60 });
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    expect(created.body.data.isActive).toBe(true);
    expect(created.body.data.lastFiredAt).toBeNull();
    const nextMs = new Date(created.body.data.nextAt).getTime() - Date.now();
    expect(nextMs).toBeGreaterThan(59 * 60_000); expect(nextMs).toBeLessThanOrEqual(60 * 60_000 + 5000);

    const bad = await request(app).post("/api/admin/reminders")
      .set("Authorization", `Bearer ${adminToken}`).send({ title: "", intervalMinutes: 0 });
    expect(bad.status).toBe(400);

    const list = await request(app).get("/api/admin/reminders").set("Authorization", `Bearer ${adminToken}`);
    expect(list.body.data.some((r: any) => r._id === id)).toBe(true);

    const patched = await request(app).patch(`/api/admin/reminders/${id}`)
      .set("Authorization", `Bearer ${adminToken}`).send({ intervalMinutes: 30, isActive: false });
    expect(patched.status).toBe(200);
    expect(patched.body.data.intervalMinutes).toBe(30);
    expect(patched.body.data.isActive).toBe(false);
    expect(patched.body.data.title).toBe("Stock check করুন"); // untouched fields preserved

    const before = Date.now();
    const fired = await request(app).post(`/api/admin/reminders/${id}/fire`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(fired.status).toBe(200);
    expect(fired.body.notification.audience).toBe("admin");
    expect(fired.body.notification.type).toBe("reminder");
    expect(fired.body.notification.title).toBe("Stock check করুন");
    expect(new Date(fired.body.data.lastFiredAt).getTime()).toBeGreaterThanOrEqual(before);
    const advanced = new Date(fired.body.data.nextAt).getTime() - new Date(fired.body.data.lastFiredAt).getTime();
    expect(advanced).toBe(30 * 60_000);

    const del = await request(app).delete(`/api/admin/reminders/${id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(del.status).toBe(200);
    expect(await Reminder.findById(id)).toBeNull();
    const fireGone = await request(app).post(`/api/admin/reminders/${id}/fire`).set("Authorization", `Bearer ${adminToken}`);
    expect(fireGone.status).toBe(404);
  });
});

describe("Stock notifications", () => {
  it("guest order to zero creates stock-out alert; new-order alert kept", async () => {
    const p: any = await makeProduct("Stockout Test Tea", 2);
    const r = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, marketingConsent: true, address: guestAddr, paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 2 }] });
    expect(r.status).toBe(201);
    const alerts = await adminNotifs("🔴 Stock শেষ: Stockout Test Tea");
    expect(alerts.length).toBe(1);
    expect(alerts[0].type).toBe("stock-out");
    expect(alerts[0].isRead).toBe(false);
    const newOrder = await Notification.find({ audience: "admin", title: "নতুন অর্ডার / New order" });
    expect(newOrder.length).toBeGreaterThanOrEqual(1);
  });

  it("low stock alert on order, deduped within 1h via stock endpoint", async () => {
    const p: any = await makeProduct("Lowstock Test Rice", 6);
    const r = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, marketingConsent: true, address: { ...guestAddr, phone: "01812345678" }, paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 3 }] });
    expect(r.status).toBe(201); // available 3 <= threshold 5
    expect((await adminNotifs("🟠 Low stock: Lowstock Test Rice (3 বাকি)")).length).toBe(1);

    // StockIn -> available 4 (new title), StockOut -> back to 3 (same title, unread, <1h: no dupe)
    await request(app).post(`/api/admin/products/${p._id}/stock`)
      .set("Authorization", `Bearer ${adminToken}`).send({ type: "StockIn", quantity: 1 });
    expect((await adminNotifs("🟠 Low stock: Lowstock Test Rice (4 বাকি)")).length).toBe(1);
    await request(app).post(`/api/admin/products/${p._id}/stock`)
      .set("Authorization", `Bearer ${adminToken}`).send({ type: "StockOut", quantity: 1 });
    expect((await adminNotifs("🟠 Low stock: Lowstock Test Rice (3 বাকি)")).length).toBe(1);
  });

  it("Delivered re-alerts after previous alert was read; read endpoints scoped", async () => {
    const p: any = await makeProduct("Delivered Test Oil", 1);
    const order = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, marketingConsent: true, address: { ...guestAddr, phone: "01912345678" }, paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }] });
    expect(order.status).toBe(201);
    const title = "🔴 Stock শেষ: Delivered Test Oil";
    const first = await adminNotifs(title);
    expect(first.length).toBe(1);

    // Customer cannot read an admin notification
    const custTry = await request(app).patch(`/api/notifications/${first[0]._id}/read`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(custTry.status).toBe(404);

    const read = await request(app).patch(`/api/notifications/${first[0]._id}/read`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(read.status).toBe(200); expect(read.body.data.isRead).toBe(true);

    const list = await request(app).get("/api/admin/orders").set("Authorization", `Bearer ${adminToken}`);
    const found = list.body.data.find((o: any) => o.orderNumber === order.body.data.orderNumber);
    const delivered = await request(app).patch(`/api/admin/orders/${found._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`).send({ status: "Delivered" });
    expect(delivered.status).toBe(200);
    const alerts = await adminNotifs(title);
    expect(alerts.length).toBe(2); // read one + fresh unread one from Delivered
    expect(alerts.filter((a: any) => !a.isRead).length).toBe(1);

    const readAll = await request(app).post("/api/notifications/read-all")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(readAll.status).toBe(200);
    expect(readAll.body.modifiedCount).toBeGreaterThanOrEqual(1);
    expect(await Notification.countDocuments({ audience: "admin", isRead: false })).toBe(0);

    const missing = await request(app).patch(`/api/notifications/${new mongoose.Types.ObjectId()}/read`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
  });
});

describe("CORS guest origin", () => {
  it("guest origin allowed by default and even when CLIENT_URL overrides", async () => {
    const guest = "https://firoza-super-shop-guest.onrender.com";
    const r1 = await request(app).get("/api/health").set("Origin", guest);
    expect(r1.headers["access-control-allow-origin"]).toBe(guest);
    for (const origin of ["https://firoza-super-shop.onrender.com", "https://firoza-super-shop-admin.onrender.com", "https://firoza-super-shop-operator.onrender.com"]) {
      const r = await request(app).get("/api/health").set("Origin", origin);
      expect(r.headers["access-control-allow-origin"]).toBe(origin);
    }

    const prev = process.env.CLIENT_URL;
    process.env.CLIENT_URL = "https://example.com";
    try {
      const app2 = createApp();
      const r2 = await request(app2).get("/api/health").set("Origin", guest);
      expect(r2.headers["access-control-allow-origin"]).toBe(guest);
      const r3 = await request(app2).get("/api/health").set("Origin", "https://example.com");
      expect(r3.headers["access-control-allow-origin"]).toBe("https://example.com");
      const r4 = await request(app2).get("/api/health").set("Origin", "https://evil.example.net");
      expect(r4.headers["access-control-allow-origin"]).toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.CLIENT_URL; else process.env.CLIENT_URL = prev;
    }
  });
});

describe("Customer broadcast notifications (new product / offer / public poll)", () => {
  const publicTitles = async (qs = `?since=${encodeURIComponent(new Date(0).toISOString())}`) => {
    const r = await request(app).get(`/api/notifications/public${qs}`); // no auth
    expect(r.status).toBe(200);
    return r.body.data as any[];
  };

  it("admin product CREATE broadcasts new-product with price; since filter works", async () => {
    const cat: any = await Category.findOne();
    const since = new Date(Date.now() - 1000).toISOString();
    const created = await request(app).post("/api/admin/products")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Broadcast Test Honey", category: String(cat._id), price: 500, physicalStock: 10 });
    expect(created.status).toBe(201);

    const all = await publicTitles();
    const n = all.find((x: any) => x.title === "🆕 নতুন প্রোডাক্ট: Broadcast Test Honey / 🆕 New product: Broadcast Test Honey");
    expect(n).toBeTruthy();
    expect(n.audience).toBe("customer");
    expect(n.type).toBe("new-product");
    expect(n.message).toContain("৳500");
    expect(n.user == null).toBe(true);

    const fresh = await publicTitles(`?since=${encodeURIComponent(since)}`);
    expect(fresh.some((x: any) => x.title === n.title)).toBe(true);
    const future = await publicTitles(`?since=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`);
    expect(future.some((x: any) => x.title === n.title)).toBe(false);
    const noSince = await request(app).get("/api/notifications/public");
    expect(noSince.body.data.some((x: any) => x.title === n.title)).toBe(false); // not an active campaign
    const bad = await request(app).get("/api/notifications/public?since=not-a-date");
    expect(bad.status).toBe(400);
    (globalThis as any).__broadcastProductId = created.body.data._id;
  });

  it("PATCH discount newly set / lowered broadcasts offer; raising does not", async () => {
    const id = (globalThis as any).__broadcastProductId;
    const patch = (body: any) => request(app).patch(`/api/admin/products/${id}`)
      .set("Authorization", `Bearer ${adminToken}`).send(body);

    expect((await patch({ discountPrice: 399 })).status).toBe(200);
    let titles = (await publicTitles()).map((x: any) => x.title);
    expect(titles).toContain("🔥 অফার: Broadcast Test Honey এখন ৳399 (আগে ৳500) / 🔥 Offer: Broadcast Test Honey now ৳399 (was ৳500)");

    expect((await patch({ discountPrice: 450 })).status).toBe(200); // raised: no new offer
    titles = (await publicTitles()).map((x: any) => x.title);
    expect(titles.filter((t: string) => t.startsWith("🔥 অফার: Broadcast Test Honey")).length).toBe(1);

    expect((await patch({ discountPrice: 350 })).status).toBe(200); // lowered again
    titles = (await publicTitles()).map((x: any) => x.title);
    expect(titles).toContain("🔥 অফার: Broadcast Test Honey এখন ৳350 (আগে ৳500) / 🔥 Offer: Broadcast Test Honey now ৳350 (was ৳500)");
  });

  it("PATCH price lowered (no discount) broadcasts offer; price raised does not", async () => {
    const cat: any = await Category.findOne();
    const created = await request(app).post("/api/admin/products")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Price Drop Test Dates", category: String(cat._id), price: 800, physicalStock: 5 });
    const id = created.body.data._id;
    const patch = (body: any) => request(app).patch(`/api/admin/products/${id}`)
      .set("Authorization", `Bearer ${adminToken}`).send(body);

    expect((await patch({ price: 900 })).status).toBe(200);
    let titles = (await publicTitles()).map((x: any) => x.title);
    expect(titles.some((t: string) => t.startsWith("🔥 অফার: Price Drop Test Dates"))).toBe(false);

    expect((await patch({ price: 650 })).status).toBe(200);
    titles = (await publicTitles()).map((x: any) => x.title);
    expect(titles).toContain("🔥 অফার: Price Drop Test Dates এখন ৳650 (আগে ৳900) / 🔥 Offer: Price Drop Test Dates now ৳650 (was ৳900)");
  });

  it("public feed never leaks user-specific or admin notifications; limit 50", async () => {
    await Notification.create({
      user: new mongoose.Types.ObjectId(), audience: "customer",
      title: "Order placed SECRET-USER-ONLY", message: "private", type: "order",
    });
    await Notification.create({ audience: "admin", title: "New order SECRET-ADMIN-ONLY", message: "private", type: "order" });
    let data = await publicTitles();
    expect(data.some((x: any) => x.title.includes("SECRET"))).toBe(false);
    expect(data.every((x: any) => x.audience === "customer" && x.user == null)).toBe(true);

    await Notification.create(Array.from({ length: 55 }, (_, i) => ({
      audience: "customer", title: `Bulk broadcast ${i}`, message: "m", type: "new-product",
    })));
    data = await publicTitles();
    expect(data.length).toBe(50);
  });
});
