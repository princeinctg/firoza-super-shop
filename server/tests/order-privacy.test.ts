import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { join } from "path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

// King bug: customer A orders, signs out, customer B signs up on same
// phone -> A's order was visible. Root cause was the unscoped
// firoza-last-order device ref auto-tracked on the Orders page, plus
// guest history returning registered orders with the same phone.
let mongo: MongoMemoryServer, app: any, product: any;
let tokenA = "", tokenB = "", orderA: any, guestOrder: any;
const phone = "01712345678";
const addr = (name: string) => ({ fullName: name, phone, area: "Halishahar", details: "House 1" });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  const reg = async (email: string, name: string, regPhone: string) => {
    const r = await request(app).post("/api/auth/register")
      .send({ name, email, phone: regPhone, password: "secret123", confirmPassword: "secret123", updateConsent: true });
    const v = await request(app).post("/api/auth/verify-otp").send({ email, code: r.body.devOtp });
    return v.body.token;
  };
  tokenA = await reg("privacy-a@example.com", "Privacy A", "01711111111");
  tokenB = await reg("privacy-b@example.com", "Privacy B", "01722222222");
  const buy = (token: string, name: string) => request(app).post("/api/orders")
    .set("Authorization", `Bearer ${token}`)
    .send({ updateConsent: true, address: addr(name), paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
  orderA = (await buy(tokenA, "Privacy A")).body.data;
  const g = await request(app).post("/api/guest/orders")
    .send({ updateConsent: true, address: addr("Guest G"), paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
  guestOrder = g.body.data;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("order privacy between customers (King bug)", () => {
  it("customer B history/list never contains customer A order", async () => {
    const hist = await request(app).get("/api/orders/history").set("Authorization", `Bearer ${tokenB}`);
    expect(hist.status).toBe(200);
    expect(hist.body.data.orders.map((o: any) => o.orderNumber)).not.toContain(orderA.orderNumber);
    const list = await request(app).get("/api/orders").set("Authorization", `Bearer ${tokenB}`);
    expect(list.body.data.map((o: any) => o.orderNumber)).not.toContain(orderA.orderNumber);
    const one = await request(app).get(`/api/orders/${orderA._id}`).set("Authorization", `Bearer ${tokenB}`);
    expect(one.status).toBe(404);
    const slip = await request(app).get(`/api/orders/${orderA._id}/slip`).set("Authorization", `Bearer ${tokenB}`);
    expect(slip.status).toBe(404);
  });

  it("guest history returns guest orders only, never registered same-phone orders", async () => {
    const r = await request(app).post("/api/guest/orders/history")
      .send({ phone, orderNumber: guestOrder.orderNumber });
    expect(r.status).toBe(200);
    const nums = r.body.data.orders.map((o: any) => o.orderNumber);
    expect(nums).toContain(guestOrder.orderNumber);
    expect(nums).not.toContain(orderA.orderNumber);
    // Registered order cannot be used as guest-history proof.
    const proof = await request(app).post("/api/guest/orders/history")
      .send({ phone, orderNumber: orderA.orderNumber });
    expect(proof.status).toBe(404);
  });

  it("client clears user data on logout/account change and scopes last-order", () => {
    const root = join(__dirname, "..", "..");
    const session = readFileSync(join(root, "client/src/lib/session.ts"), "utf8");
    for (const k of ["firoza-cart", "firoza-wishlist", "firoza-buynow", "firoza-last-order", "firoza-pending-coupon"])
      expect(session).toContain(k);
    expect(session).toContain("prevId !== nextId");
    expect(session).toContain("saved.userId");
    const orders = readFileSync(join(root, "client/src/app/orders/page.tsx"), "utf8");
    expect(orders).toContain("readOwnLastOrder()");
    expect(orders).not.toContain('localStorage.getItem("firoza-last-order")');
    for (const f of ["client/src/app/login/page.tsx", "client/src/app/register/page.tsx",
                     "client/src/app/auth/google/callback/page.tsx"])
      expect(readFileSync(join(root, f), "utf8")).toContain("setSession(");
    for (const f of ["client/src/app/profile/page.tsx", "client/src/components/ui.tsx"])
      expect(readFileSync(join(root, f), "utf8")).toContain("clearSession()");
  });
});
