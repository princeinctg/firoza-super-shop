import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Notification, Product, User, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", oldToken = "", newToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const register = async (email: string, phone: string) => {
  await request(app).post("/api/auth/register").send({
    name: "Notif User", email, phone, password: "secret123", updateConsent: true });
  return (await request(app).post("/api/auth/login").send({ email, password: "secret123" })).body.token;
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  oldToken = await register("notif-old@example.com", "01733333331");
  expect(adminToken && oldToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: Daraz-style notifications, new signup gets no old ones", () => {
  it("broadcast after old signup, before new signup: only old sees it; active campaign both see", async () => {
    const cat: any = await mongoose.connection.collection("categories").findOne({});
    const p = await request(app).post("/api/admin/products").set(auth(adminToken)).send({
      name: "Notif Test Product", price: 500, discountPrice: 400, category: String(cat._id),
      physicalStock: 5, images: ["https://example.com/p.jpg"] });
    expect(p.status).toBe(201);

    const oldFeed = await request(app).get("/api/notifications").set(auth(oldToken));
    const prod = oldFeed.body.data.find((n: any) => n.category === "products" && /Notif Test Product/.test(n.title));
    expect(prod).toBeTruthy();
    expect(prod.link).toMatch(/^\/product\//);
    expect(prod.price).toBe(400); expect(prod.discountPercent).toBe(20);
    expect(oldFeed.body.unreadCount).toBeGreaterThan(0);

    // Active mega campaign published now, explicitly for all eligible.
    const camp = await request(app).post("/api/admin/notification-campaigns").set(auth(adminToken)).send({
      title: "💥 ধামাকা অফার / Dhamaka", message: "Mega sale", category: "mega",
      discountPercent: 50, link: "/shop", activeCampaign: true,
      expiresAt: new Date(Date.now() + 86400_000).toISOString() });
    expect(camp.status).toBe(201);

    // Scheduled + expired campaigns rejected/hidden.
    const sched = await request(app).post("/api/admin/notification-campaigns").set(auth(adminToken)).send({
      title: "Scheduled offer", category: "offers",
      publishAt: new Date(Date.now() + 3600_000).toISOString(),
      expiresAt: new Date(Date.now() + 86400_000).toISOString() });
    expect(sched.status).toBe(201);
    expect((await request(app).post("/api/admin/notification-campaigns").set(auth(adminToken)).send({
      title: "Expired", category: "offers",
      expiresAt: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);

    // NEW customer signs up AFTER product + campaign.
    newToken = await register("notif-new@example.com", "01733333332");
    const newFeed = await request(app).get("/api/notifications").set(auth(newToken));
    const titles = newFeed.body.data.map((n: any) => n.title).join(" | ");
    expect(titles).not.toMatch(/Notif Test Product/); // old product: NO
    expect(titles).toMatch(/ধামাকা/); // active campaign: YES
    expect(titles).not.toMatch(/Scheduled offer/); // not yet published

    // Category filter + customer cannot use admin campaign controls.
    const mega = await request(app).get("/api/notifications?category=mega").set(auth(newToken));
    expect(mega.body.data.every((n: any) => n.category === "mega")).toBe(true);
    expect((await request(app).post("/api/admin/notification-campaigns").set(auth(newToken))
      .send({ title: "Hack", category: "mega" })).status).toBe(403);
    expect((await request(app).get("/api/notifications")).status).toBe(401);

    // Public guest feed: active campaign only, no history dump.
    const pub = await request(app).get("/api/notifications/public");
    expect(pub.body.data.map((n: any) => n.title).join(" ")).not.toMatch(/Notif Test Product/);
    expect(pub.body.data.map((n: any) => n.title).join(" ")).toMatch(/ধামাকা/);
  });

  it("read/unread/delete are per-customer; mark-all works", async () => {
    const feed = await request(app).get("/api/notifications").set(auth(newToken));
    const mega = feed.body.data.find((n: any) => n.category === "mega");
    expect(mega.isRead).toBe(false);
    const read = await request(app).patch(`/api/notifications/${mega._id}/read`)
      .set(auth(newToken)).send({ isRead: true });
    expect(read.body.data.isRead).toBe(true);
    // Old customer still unread on the same broadcast.
    const oldFeed = await request(app).get("/api/notifications").set(auth(oldToken));
    expect(oldFeed.body.data.find((n: any) => n._id === mega._id).isRead).toBe(false);
    // Mark unread again, then delete for new customer only.
    expect((await request(app).patch(`/api/notifications/${mega._id}/read`)
      .set(auth(newToken)).send({ isRead: false })).body.data.isRead).toBe(false);
    expect((await request(app).delete(`/api/notifications/${mega._id}`).set(auth(newToken))).status).toBe(200);
    const after = await request(app).get("/api/notifications").set(auth(newToken));
    expect(after.body.data.find((n: any) => n._id === mega._id)).toBeUndefined();
    const oldAfter = await request(app).get("/api/notifications").set(auth(oldToken));
    expect(oldAfter.body.data.find((n: any) => n._id === mega._id)).toBeTruthy();
    const all = await request(app).post("/api/notifications/read-all").set(auth(oldToken));
    expect(all.body.unreadCount).toBe(0);
    const oldFinal = await request(app).get("/api/notifications").set(auth(oldToken));
    expect(oldFinal.body.unreadCount).toBe(0);
  });

  it("order status notifications only to owner, deduped", async () => {
    const product: any = await Product.findOne({ name: "Notif Test Product" });
    const order = await request(app).post("/api/orders").set(auth(oldToken)).send({
      updateConsent: true,
      address: { fullName: "Notif User", phone: "01733333331", area: "Halishahar L Block", details: "House 1" },
      items: [{ productId: String(product._id), quantity: 1 }], paymentMethod: "COD" });
    expect(order.status).toBe(201);
    const oid = order.body.data._id || order.body.order?._id || order.body.data?.id;
    const dbOrder: any = await Order.findById(oid);
    expect(dbOrder).toBeTruthy();
    for (const status of ["Confirmed", "Processing", "Shipped", "Delivered"]) {
      const r = await request(app).patch(`/api/admin/orders/${oid}/status`)
        .set(auth(adminToken)).send({ status });
      expect(r.status).toBe(200);
    }
    const feed = await request(app).get("/api/notifications?category=delivery").set(auth(oldToken));
    expect(feed.body.data.map((n: any) => n.title).join(" ")).toMatch(/ডেলিভারি সম্পন্ন/);
    const orders = await request(app).get("/api/notifications?category=orders").set(auth(oldToken));
    expect(orders.body.data.map((n: any) => n.title).join(" ")).toMatch(/অর্ডার নিশ্চিত/);
    // Other customer: none of these private order notifications.
    const other = await request(app).get("/api/notifications").set(auth(newToken));
    expect(other.body.data.map((n: any) => n.message || "").join(" "))
      .not.toContain(dbOrder.orderNumber);
    // Dedupe: exactly one record per order+status.
    expect(await Notification.countDocuments({ dedupeKey: `order:${oid}:Delivered` })).toBe(1);
    const owner: any = await User.findOne({ email: "notif-old@example.com" });
    expect(String(dbOrder.user)).toBe(String(owner._id));
  });
});
