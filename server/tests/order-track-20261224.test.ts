import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Order, User } from "../src/models";

// King 2026-12-24: "Oder code deya track kora jai na" + "Statues dekhai na".
let mongo: MongoMemoryServer, app: any, customer: any, token: string;
const item = { name: "Test Biscuit", price: 100, quantity: 2 };
const addr = (phone: string) => ({ fullName: "Track Tester", phone, area: "Halishahar", district: "Chattogram", details: "House 9, Road 9, Flat 9", email: "secret@example.com" });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  customer = await User.findOne({ email: "customer@firoza.shop" });
  const login = await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" });
  token = login.body.token;
  await Order.create([
    { orderNumber: "FSS-TRACKREG1", user: customer._id, items: [item], subtotal: 200, deliveryCharge: 40, total: 240,
      paymentMethod: "COD", paymentStatus: "Due", paidAmount: 100, status: "Packed", address: addr("01711111111"),
      statusHistory: [{ status: "Pending", at: new Date("2026-12-24T04:00:00Z") }, { status: "Confirmed", at: new Date("2026-12-24T04:10:00Z") }, { status: "Packed", at: new Date("2026-12-24T04:30:00Z") }] },
    { orderNumber: "FSS-TRACKGUEST1", user: null, guestName: "Guest", guestPhone: "01822222222", items: [item], subtotal: 200, deliveryCharge: 0, total: 200,
      paymentMethod: "COD", paymentStatus: "Unpaid", status: "Shipped", address: addr("01822222222"), statusHistory: [] },
    { orderNumber: "FSS-TRACKCANCEL1", user: null, guestPhone: "01933333333", items: [item], subtotal: 200, deliveryCharge: 60, total: 260,
      paymentMethod: "BanglaQR", paymentStatus: "Refunded", status: "Cancelled", address: addr("01933333333"),
      statusHistory: [{ status: "Pending", at: new Date("2026-12-24T03:00:00Z") }, { status: "Cancelled", at: new Date("2026-12-24T03:20:00Z") }] },
  ]);
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Order code tracking (King 2026-12-24)", () => {
  it("registered order: code + mobile tracks, status + timeline times show, private data masked", async () => {
    const r = await request(app).post("/api/orders/track").send({ orderNumber: "fss-trackreg1", phone: "+8801711111111" });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe("Packed");
    expect(r.body.data.orderName).toBe("Track Tester");
    expect(r.body.data.paymentStatus).toBe("Due");
    expect(r.body.data.deliveryCharge).toBe(40);
    const steps = r.body.data.timeline;
    expect(steps.map((s: any) => s.status)).toEqual(["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered"]);
    expect(steps.find((s: any) => s.status === "Packed").current).toBe(true);
    expect(steps.find((s: any) => s.status === "Confirmed").at).toBeTruthy();
    expect(r.body.data.address.details).toBeUndefined();
    expect(r.body.data.address.email).toBeUndefined();
    expect(r.body.data.guestPhone).toBeUndefined();
    expect(r.body.data.maskedPhone).toContain("****");
    expect(JSON.stringify(r.body.data)).not.toContain("House 9");
    expect(JSON.stringify(r.body.data)).not.toContain("secret@example.com");
  });

  it("wrong mobile / code alone leaks nothing (generic 404)", async () => {
    const wrong = await request(app).post("/api/orders/track").send({ orderNumber: "FSS-TRACKREG1", phone: "01699999999" });
    expect(wrong.status).toBe(404); expect(wrong.body.data).toBeUndefined();
    const noPhone = await request(app).post("/api/orders/track").send({ orderNumber: "FSS-TRACKREG1" });
    expect(noPhone.status).toBe(400);
  });

  it("guest order tracks; old order without statusHistory still shows status timeline", async () => {
    const r = await request(app).post("/api/guest/orders/track").send({ orderCode: "FSS-TRACKGUEST1", mobile: "01822222222" });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe("Shipped");
    expect(r.body.data.isGuest).toBe(true);
    const steps = r.body.data.timeline;
    expect(steps.find((s: any) => s.status === "Pending").at).toBeTruthy();
    expect(steps.find((s: any) => s.status === "Shipped").current).toBe(true);
    expect(steps.find((s: any) => s.status === "Delivered").done).toBe(false);
  });

  it("cancelled + refunded status shows correctly", async () => {
    const r = await request(app).post("/api/orders/track").send({ orderNumber: "FSS-TRACKCANCEL1", phone: "01933333333" });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe("Cancelled");
    expect(r.body.data.paymentStatus).toBe("Refunded");
    const last = r.body.data.timeline[r.body.data.timeline.length - 1];
    expect(last.status).toBe("Cancelled"); expect(last.current).toBe(true); expect(last.at).toBeTruthy();
  });

  it("logged-in customer tracks own order by code alone; other order blocked", async () => {
    const own = await request(app).get("/api/orders/track/FSS-TRACKREG1").set("Authorization", `Bearer ${token}`);
    expect(own.status).toBe(200); expect(own.body.data.status).toBe("Packed");
    const guest = await request(app).get("/api/orders/track/FSS-TRACKGUEST1").set("Authorization", `Bearer ${token}`);
    expect(guest.status).toBe(404);
    const anon = await request(app).get("/api/orders/track/FSS-TRACKREG1");
    expect(anon.status).toBe(401);
  });
});
