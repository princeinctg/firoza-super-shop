import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any, guestOrder: any;
const addr = { fullName: "Guest Rahim", phone: "01712345678", district: "Dhaka", area: "Dhanmondi", details: "House 1, Road 2, Flat 3" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

// King: guest checkout is disabled in production. The legacy guest-order
// flow below runs only under the ALLOW_GUEST_CHECKOUT=1 opt-in (set by
// tests/setup-env.ts) because pre-existing guest orders still need
// tracking/cancel/masking coverage.
describe("Guest checkout disabled by default; legacy flow env-gated", () => {
  it("guest order is 403 by default, creates no order and reserves no stock", async () => {
    const saved = process.env.ALLOW_GUEST_CHECKOUT;
    delete process.env.ALLOW_GUEST_CHECKOUT;
    try {
      const before: any = await Product.findById(product._id);
      const ordersBefore = await Order.countDocuments({ guestPhone: addr.phone });
      const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD",
        items: [{ productId: String(product._id), quantity: 1 }],
      });
      expect(r.status).toBe(403);
      expect(r.body.success).toBe(false);
      expect(r.body.message).toMatch(/guest checkout is disabled/i);
      expect(await Order.countDocuments({ guestPhone: addr.phone })).toBe(ordersBefore);
      const after: any = await Product.findById(product._id);
      expect(after.reservedStock).toBe(before.reservedStock);
    } finally {
      if (saved === undefined) delete process.env.ALLOW_GUEST_CHECKOUT;
      else process.env.ALLOW_GUEST_CHECKOUT = saved;
    }
  });

  it("guest order succeeds without auth, price+stock from DB, client price ignored", async () => {
    const before: any = await Product.findById(product._id);
    const unit = before.discountPrice && before.discountPrice < before.price ? before.discountPrice : before.price;
    const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD",
      items: [{ productId: String(product._id), quantity: 2, price: 1 }], // fake client price must be ignored
    });
    expect(r.status).toBe(201);
    guestOrder = r.body.data;
    expect(guestOrder.isGuest).toBe(true);
    expect(guestOrder.user).toBeUndefined();
    expect(guestOrder.items[0].price).toBe(unit);
    expect(guestOrder.items[0].purchasePrice).toBeUndefined();
    expect(guestOrder.subtotal).toBe(unit * 2);
    expect(guestOrder.deliveryCharge).toBe(guestOrder.subtotal >= 1500 ? 0 : 60);
    expect(guestOrder.total).toBe(guestOrder.subtotal - guestOrder.discount + guestOrder.deliveryCharge);
    expect(guestOrder.paymentStatus).toBe("Unpaid"); // COD: pay on delivery
    expect(guestOrder.status).toBe("Pending");
    const after: any = await Product.findById(product._id);
    expect(after.reservedStock).toBe(before.reservedStock + 2);
    // Same Order collection the admin panel reads
    const inDb: any = await Order.findOne({ orderNumber: guestOrder.orderNumber });
    expect(inDb).toBeTruthy(); expect(inDb.user).toBeNull(); expect(inDb.guestPhone).toBe("01712345678");
  });

  it("online payment stays Pending, never fake Paid", async () => {
    const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { ...addr, phone: "+8801812345678" }, paymentMethod: "BanglaQR",
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.paymentStatus).toBe("Pending");
    expect(r.body.data.guestPhone).toBe("01812345678"); // +880 normalized
  });

  it("rejects invalid phone, empty items, bad quantity, short address", async () => {
    const badPhone = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { ...addr, phone: "12345" }, items: [{ productId: String(product._id), quantity: 1 }] });
    expect(badPhone.status).toBe(400); expect(badPhone.body.message).toMatch(/mobile number/i);
    const empty = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, items: [] });
    expect(empty.status).toBe(400);
    const badQty = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, items: [{ productId: String(product._id), quantity: 0 }] });
    expect(badQty.status).toBe(400);
    const badAddr = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { ...addr, details: "x" }, items: [{ productId: String(product._id), quantity: 1 }] });
    expect(badAddr.status).toBe(400);
    const low: any = await Product.create({ name: "Guest Test Low Stock", slug: "guest-test-low-stock", category: product.category, price: 500, physicalStock: 3 });
    const oversell = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, items: [{ productId: String(low._id), quantity: 4 }] });
    expect(oversell.status).toBe(400);
    const lowAfter: any = await Product.findById(low._id);
    expect(lowAfter.reservedStock).toBe(0); // failed order reserves nothing
  });

  it("guest coupon validates from DB subtotal and applies once per phone", async () => {
    const big: any = await Product.create({ name: "Guest Coupon Full Price", slug: "guest-coupon-full-price", category: product.category, price: 2000, physicalStock: 10 }); // non-discounted: coupon eligible
    expect(big).toBeTruthy();
    const v = await request(app).post("/api/guest/coupons/validate").send({ code: "FIROZA200", phone: "01912345678", items: [{ productId: String(big._id), quantity: 1 }] });
    expect(v.status).toBe(200); expect(v.body.discount).toBe(200);
    const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { ...addr, phone: "01912345678" }, paymentMethod: "COD", couponCode: "FIROZA200",
      items: [{ productId: String(big._id), quantity: 1 }],
    });
    expect(r.status).toBe(201); expect(r.body.data.discount).toBe(200);
    const again = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { ...addr, phone: "01912345678" }, paymentMethod: "COD", couponCode: "FIROZA200",
      items: [{ productId: String(big._id), quantity: 1 }],
    });
    expect(again.status).toBe(400); expect(again.body.message).toMatch(/already used/i);
  });

  it("guest tracking: order number + phone match returns only that order", async () => {
    const ok = await request(app).post("/api/guest/orders/track").send({ orderNumber: guestOrder.orderNumber, phone: "01712345678", reason: "test cancel" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.orderNumber).toBe(guestOrder.orderNumber);
    expect(ok.body.data.items[0].purchasePrice).toBeUndefined();
    const okIntl = await request(app).post("/api/guest/orders/track").send({ orderNumber: guestOrder.orderNumber.toLowerCase(), phone: "+8801712345678" });
    expect(okIntl.status).toBe(200);
  });

  it("guest tracking: wrong phone / wrong order number leaks nothing", async () => {
    const wrongPhone = await request(app).post("/api/guest/orders/track").send({ orderNumber: guestOrder.orderNumber, phone: "01612345678" });
    expect(wrongPhone.status).toBe(404); expect(wrongPhone.body.data).toBeUndefined();
    const wrongOrder = await request(app).post("/api/guest/orders/track").send({ orderNumber: "FSS-NOPE123", phone: "01712345678" });
    expect(wrongOrder.status).toBe(404);
    expect(wrongOrder.body.message).toBe(wrongPhone.body.message); // same generic message
  });

  it("admin sees guest orders in same list; status update works without user", async () => {
    const admin = await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" });
    const list = await request(app).get("/api/admin/orders").set("Authorization", `Bearer ${admin.body.token}`);
    expect(list.status).toBe(200);
    const found = list.body.data.find((o: any) => o.orderNumber === guestOrder.orderNumber);
    expect(found).toBeTruthy(); expect(found.isGuest).toBe(true); expect(found.guestName).toBe("Guest Rahim");
    const upd = await request(app).patch(`/api/admin/orders/${found._id}/status`).set("Authorization", `Bearer ${admin.body.token}`).send({ status: "Confirmed" });
    expect(upd.status).toBe(200); expect(upd.body.data.status).toBe("Confirmed");
    const tracked = await request(app).post("/api/guest/orders/track").send({ orderNumber: guestOrder.orderNumber, phone: "01712345678", reason: "test cancel" });
    expect(tracked.body.data.status).toBe("Confirmed");
  });

  it("guest cancel: wrong phone 404, correct phone cancels + stock released, re-cancel 400", async () => {
    const before: any = await Product.findById(product._id);
    const wrong = await request(app).post("/api/guest/orders/cancel").send({ orderNumber: guestOrder.orderNumber, phone: "01612345678" });
    expect(wrong.status).toBe(404);
    const ok = await request(app).post("/api/guest/orders/cancel").send({ orderNumber: guestOrder.orderNumber, phone: "01712345678", reason: "test cancel" });
    expect(ok.status).toBe(200); expect(ok.body.data.status).toBe("Cancelled");
    const after: any = await Product.findById(product._id);
    expect(after.reservedStock).toBe(before.reservedStock - 2); // reservation released
    const again = await request(app).post("/api/guest/orders/cancel").send({ orderNumber: guestOrder.orderNumber, phone: "01712345678", reason: "test cancel" });
    expect(again.status).toBe(400);
  });

  it("authenticated order flow still works unchanged", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" });
    const r = await request(app).post("/api/orders").set("Authorization", `Bearer ${login.body.token}`)
      .send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(201); expect(r.body.data.isGuest).toBe(false); expect(r.body.data.user).toBeTruthy();
  });
});
