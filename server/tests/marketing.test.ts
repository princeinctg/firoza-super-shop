import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import crypto from "crypto";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { User, Product } from "../src/models";
import { sendCapiEvent, sha256 } from "../src/marketing";

let mongod: any, app: any, adminToken = "";
beforeAll(async () => {
  delete process.env.META_PIXEL_ID; delete process.env.META_CAPI_ACCESS_TOKEN;
  delete process.env.WHATSAPP_TOKEN; delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri());
  await seedAll(); app = createApp();
  const login = await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" });
  adminToken = login.body.token;
});
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });

describe("marketing (Meta Pixel / FB page / consent export)", () => {
  it("public marketing is honest when unconfigured, no tokens leaked", async () => {
    const r = await request(app).get("/api/settings/marketing");
    expect(r.status).toBe(200);
    expect(r.body.data.pixelConfigured).toBe(false);
    expect(JSON.stringify(r.body)).not.toMatch(/token/i);
  });

  it("admin saves pixel + FB page; public sees pixel/chat, admin sees honest statuses", async () => {
    const save = await request(app).post("/api/admin/settings/marketing")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ pixelId: "123456789012345", facebookPageUrl: "https://www.facebook.com/firozasupershop",
        messengerUsername: "firozasupershop", chatEnabled: true, consentBanner: true });
    expect(save.status).toBe(200);
    expect(save.body.data.capiConfigured).toBe(false); // no CAPI token env
    expect(save.body.data.whatsappConfigured).toBe(false); // auto WA needs Meta token
    expect(save.body.data.facebookNote).toMatch(/সম্মতি/);
    const pub = await request(app).get("/api/settings/marketing");
    expect(pub.body.data.pixelId).toBe("123456789012345");
    expect(pub.body.data.chatUrl).toBe("https://m.me/firozasupershop");
    const bad = await request(app).post("/api/admin/settings/marketing")
      .set("Authorization", `Bearer ${adminToken}`).send({ facebookPageUrl: "https://evil.example/x" });
    expect(bad.status).toBe(400);
    const noAuth = await request(app).get("/api/admin/settings/marketing");
    expect(noAuth.status).toBe(401);
  });

  it("CAPI never sends without consent or configuration", async () => {
    expect(await sendCapiEvent({ eventName: "Purchase", value: 100, consented: false }))
      .toEqual({ sent: false, reason: "no-consent" });
    expect(await sendCapiEvent({ eventName: "Purchase", value: 100, consented: true }))
      .toEqual({ sent: false, reason: "not-configured" });
  });

  it("export is hashed and consent-only (registered + guest)", async () => {
    await User.create({ name: "Consented Customer", email: "yes@example.com",
      phone: "01711111111", role: "customer", updateConsent: true, marketingConsent: true });
    await User.create({ name: "No Consent", email: "no@example.com",
      phone: "01722222222", role: "customer", marketingConsent: false });
    const p: any = await Product.findOne({ physicalStock: { $gt: 2 } }).lean();
    const guest = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "Guest Buyer", phone: "01733333333", area: "Halishahar",
        details: "House 1, Road 2", email: "guest@example.com" },
      items: [{ productId: String(p._id), quantity: 1 }],
      paymentMethod: "COD",
    });
    expect(guest.status).toBe(201);

    const aud = await request(app).get("/api/admin/marketing/audience")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(aud.body.data.consentedCount).toBe(2);

    const csv = await request(app).get("/api/admin/marketing/export.csv")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(csv.status).toBe(200);
    expect(csv.text.split("\n")[0]).toBe("email,phone,fn,ln,country");
    expect(csv.text).toContain(sha256("yes@example.com"));
    expect(csv.text).toContain(sha256("8801711111111"));
    expect(csv.text).toContain(sha256("guest@example.com"));
    // No raw PII, and the non-consented customer is absent entirely.
    expect(csv.text).not.toContain("yes@example.com");
    expect(csv.text).not.toContain("01711111111");
    expect(csv.text).not.toContain(sha256("no@example.com"));
    expect(csv.text).not.toContain(crypto.createHash("sha256").update("8801722222222").digest("hex"));
  });

  it("register stores marketing consent", async () => {
    const r = await request(app).post("/api/auth/register").send({
      name: "New Buyer", email: "newbuyer@example.com", password: "secret123",
      updateConsent: true, marketingConsent: true });
    expect(r.status).toBe(201);
    const u: any = await User.findOne({ email: "newbuyer@example.com" }).lean();
    expect(u.marketingConsent).toBe(true);
  });
});
