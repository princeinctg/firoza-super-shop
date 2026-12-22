import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any;
const addr = { fullName: "Share Rahim", phone: "01712345678", area: "Halishahar", details: "House 1, Road 2" };
beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: customer must give name, number, area, address", () => {
  it.each([
    ["name", { ...addr, fullName: "" }, /নাম|full name/i],
    ["phone", { ...addr, phone: "123" }, /মোবাইল|mobile/i],
    ["area", { ...addr, area: "" }, /এলাকা|area/i],
    ["details", { ...addr, details: "x" }, /ঠিকানা|full address/i],
  ])("guest order without %s rejected, no order created", async (_k, address, re) => {
    const before = await Order.countDocuments();
    const r = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, address, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(400); expect(r.body.message).toMatch(re as RegExp);
    expect(await Order.countDocuments()).toBe(before);
  });
  it("complete address order succeeds", async () => {
    const r = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(r.status).toBe(201);
  });
  it("signup needs no area/address; checkout still must", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      name: "No Address Signup", email: "no-addr-signup@example.com", phone: "01898765432",
      password: "secret123", confirmPassword: "secret123", updateConsent: true,
    });
    expect(reg.status).toBe(201);
    const register = readFileSync("../client/src/app/register/page.tsx", "utf8");
    expect(register).not.toMatch(/f\.area|f\.address|বাসার ঠিকানা \(বাসা\/রোড\)/);
    expect(register).not.toMatch(/ঠিকানা সাইন আপে লাগবে না|No address needed at sign up/);
  });
  it("share button + OG metadata wired in client and guest", () => {
    for (const appDir of ["client", "guest"]) {
      const share = readFileSync(`../${appDir}/src/components/ShareButton.tsx`, "utf8");
      expect(share).toMatch(/navigator.*share/); expect(share).toMatch(/wa\.me/);
      expect(share).toMatch(/facebook\.com\/sharer/); expect(share).toMatch(/clipboard/);
      const og = readFileSync(`../${appDir}/src/app/product/[id]/layout.tsx`, "utf8");
      expect(og).toMatch(/generateMetadata/); expect(og).toMatch(/openGraph/);
      expect(og).toMatch(/summary_large_image/); expect(og).toMatch(/ক্যাশ অন ডেলিভারি/);
      const checkout = readFileSync(`../${appDir}/src/app/checkout/page.tsx`, "utf8");
      expect(checkout).toMatch(/<AreaChips value=\{form\.area\}/); // area chips (King), server still requires area
    }
  });
});
