import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", customerToken = "", product: any;
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const addr = { fullName: "Guest Rahim", phone: "01712345678", area: "Dhanmondi", details: "House 1, Road 2" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  customerToken = (await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  expect(adminToken).toBeTruthy();
}, 120000);
afterAll(async () => { vi.unstubAllGlobals(); await mongoose.disconnect(); await mongo.stop(); });

describe("Bangla QR payment setting", () => {
  it("public placeholder before admin uploads QR", async () => {
    const r = await request(app).get("/api/settings/payment-qr");
    expect(r.status).toBe(200);
    expect(r.body.data.configured).toBe(false);
    expect(r.body.data.imageUrl).toBe("");
  });

  it("only admin can set QR", async () => {
    const noAuth = await request(app).post("/api/admin/settings/payment-qr").send({ dataUrl: PNG_1PX });
    expect(noAuth.status).toBe(401);
    const customer = await request(app).post("/api/admin/settings/payment-qr")
      .set("Authorization", `Bearer ${customerToken}`).send({ dataUrl: PNG_1PX });
    expect(customer.status).toBe(403);
  });

  it("admin uploads QR (Cloudinary mocked) and public checkout can read it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ secure_url: "https://res.cloudinary.com/vaaejjvb/image/upload/qr.png" }),
    })));
    const r = await request(app).post("/api/admin/settings/payment-qr")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ dataUrl: PNG_1PX, instructions: "Scan kore total taka pathan", accountName: "Firoza Super Shop" });
    expect(r.status).toBe(200);
    expect(r.body.provider).toBe("mongo");
    expect(r.body.data.configured).toBe(true);
    vi.unstubAllGlobals();
    const pub = await request(app).get("/api/settings/payment-qr");
    expect(pub.body.data.imageUrl).toContain("/api/images/");
    expect(pub.body.data.instructions).toContain("Scan");
    expect(pub.body.data.accountName).toBe("Firoza Super Shop");
  });

  it("rejects fake image, keeps previous QR", async () => {
    const fake = await request(app).post("/api/admin/settings/payment-qr")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ dataUrl: "data:image/png;base64," + Buffer.from("not a png").toString("base64") });
    expect(fake.status).toBe(400);
    const pub = await request(app).get("/api/settings/payment-qr");
    expect(pub.body.data.configured).toBe(true);
  });

  it("BanglaQR guest order stays Pending/Unpaid, never auto Paid", async () => {
    const r = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "BanglaQR",
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.data.paymentMethod).toBe("BanglaQR");
    expect(r.body.data.paymentStatus).toBe("Pending");
    expect(r.body.data.paidAmount).toBe(0);
    expect(r.body.data.dueAmount).toBe(r.body.data.total);
    expect(r.body.data.status).toBe("Pending");
  });

  it("admin can remove QR, public back to placeholder", async () => {
    const r = await request(app).delete("/api/admin/settings/payment-qr")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(r.status).toBe(200);
    expect(r.body.data.configured).toBe(false);
    const pub = await request(app).get("/api/settings/payment-qr");
    expect(pub.body.data.configured).toBe(false);
  });

  it("SureCash removed from checkout (King), historical paidMethod kept", async () => {
    const fs = await import("fs"); const path = await import("path");
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), "..", p), "utf8");
    for (const f of ["client/src/app/checkout/page.tsx", "guest/src/app/checkout/page.tsx"])
      expect(read(f), f).not.toContain("SureCash");
    // Historical display/enum untouched: old SureCash orders still render.
    expect(read("server/src/models.ts")).toContain('"SureCash"');
    expect(read("admin/src/components/PaymentLogo.tsx")).toContain("SureCash");
    const view = await request(app).get("/api/settings/payment-methods");
    expect(view.body.data).not.toHaveProperty("SureCash");
    const guest = await request(app).post("/api/guest/orders").send({ updateConsent: true, address: addr,
      paymentMethod: "SureCash", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(guest.status).toBe(400);
    const cust = await request(app).post("/api/orders").set("Authorization", `Bearer ${customerToken}`)
      .send({ updateConsent: true, address: addr, paymentMethod: "SureCash",
        items: [{ productId: String(product._id), quantity: 1 }] });
    expect(cust.status).toBe(400);
  });

  it("payment method toggles: admin off hides + server rejects, on restores", async () => {
    const all = await request(app).get("/api/settings/payment-methods");
    // King rule: default COD + Bangla QR only.
    expect(all.body.data).toMatchObject({ COD: true, bKash: false, BanglaQR: true, Nagad: false, Rocket: false, Upay: false, Bank: false });
    const off = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: true, bKash: false, BanglaQR: true, Nagad: false, Rocket: true, Upay: true, Bank: true } });
    expect(off.status).toBe(200);
    expect(off.body.data.bKash).toBe(false); expect(off.body.data.Nagad).toBe(false);
    const pub = await request(app).get("/api/settings/payment-methods");
    expect(pub.body.data.bKash).toBe(false);
    const rejected = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "bKash",
      items: [{ productId: String(product._id), quantity: 1 }],
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.message).toMatch(/unavailable/i);
    const noAuth = await request(app).post("/api/admin/settings/payment-methods").send({ methods: { COD: false } });
    expect(noAuth.status).toBe(401);
    const allOff = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: false, bKash: false, BanglaQR: false, Nagad: false, Rocket: false, Upay: false, Bank: false, Visa: false, Mastercard: false, OKWallet: false } });
    expect(allOff.status).toBe(400);
    const back = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: true, bKash: true, BanglaQR: true, Nagad: true, Rocket: true, Upay: true, Bank: true, Visa: true, Mastercard: true, OKWallet: true } });
    expect(back.body.data.bKash).toBe(true);
    // Audit fix: partial update must not turn omitted methods back ON.
    const partial = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { bKash: false } });
    expect(partial.body.data.bKash).toBe(false);
    expect(partial.body.data.Nagad).toBe(true);
    const partial2 = await request(app).post("/api/admin/settings/payment-methods")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ methods: { COD: false } });
    expect(partial2.body.data.bKash).toBe(false); // still off, not revived
    expect(partial2.body.data.COD).toBe(false);
  });
});
