import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import fs from "node:fs";
import path from "node:path";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Brand, Category, Coupon, Notification } from "../src/models";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
let mongo: MongoMemoryServer, app: any, token = "";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  const cat: any = await Category.findOne();
  const brand = await Brand.create({ name: "Zebrabrand", slug: "zebrabrand-audit" });
  // Name does NOT contain the brand: brand search must still find it.
  await Product.create({ name: "Plain Widget 100g", slug: "plain-widget-audit",
    category: cat._id, brand: brand._id, price: 1000, discountPrice: 400,
    physicalStock: 5, sku: "AUDIT-SKU-1", tags: ["widgettag"] });
  await Product.create({ name: "Cheap Regular", slug: "cheap-regular-audit",
    category: cat._id, price: 500, physicalStock: 5 });
  const login = await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" });
  token = login.body.token;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("audit 2026-12-23: server fixes", () => {
  it("product search matches brand, sku and tags (not only name)", async () => {
    for (const term of ["zebrabrand", "AUDIT-SKU-1", "widgettag"]) {
      const r = await request(app).get(`/api/products?search=${encodeURIComponent(term)}`);
      expect(r.status, term).toBe(200);
      expect(r.body.data.map((p: any) => p.slug), term).toContain("plain-widget-audit");
    }
    const q = await request(app).get("/api/products?q=zebrabrand");
    expect(q.body.data.map((p: any) => p.slug)).toContain("plain-widget-audit");
  });

  it("priceAsc sorts by effective (discounted) price", async () => {
    const r = await request(app).get("/api/products?sort=priceAsc&limit=60");
    const slugs = r.body.data.map((p: any) => p.slug);
    // ৳400 effective (was ৳1000) must come before the ৳500 regular product
    expect(slugs.indexOf("plain-widget-audit")).toBeLessThan(slugs.indexOf("cheap-regular-audit"));
    const eff = r.body.data.map((p: any) => p.effectivePrice);
    expect([...eff].sort((a: number, b: number) => a - b)).toEqual(eff);
  });

  it("register with blank email + phone works (form sends empty strings)", async () => {
    const r = await request(app).post("/api/auth/register").send({
      name: "Blank Email", email: "", phone: "01712345670",
      password: "secret123", confirmPassword: "secret123", updateConsent: true,
    });
    expect(r.status).toBe(201);
    expect(r.body.user.phone).toBe("01712345670");
  });

  it("expired visible coupon is not listed at checkout", async () => {
    await Coupon.create({ code: "EXPIREDVISIBLE", discountType: "percent", discountValue: 10,
      isActive: true, isVisible: true, expiresAt: new Date(Date.now() - 86400_000) });
    const r = await request(app).get("/api/coupons/visible");
    expect(r.body.data.map((c: any) => c.code)).not.toContain("EXPIREDVISIBLE");
  });

  it("campaign linked to another product does not banner this product", async () => {
    await Notification.create({ audience: "customer", isCampaign: true, category: "mega",
      title: "Other product mega", message: "x", link: "/product/some-other-slug",
      publishAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 86400_000) });
    const r = await request(app).get("/api/products/plain-widget-audit");
    expect(r.status).toBe(200);
    expect(r.body.campaign?.title).not.toBe("Other product mega");
  });

  it("invalid order id is 404", async () => {
    const r = await request(app).get("/api/orders/not-an-id")
      .set("Authorization", `Bearer ${token}`);
    expect(r.status).toBe(404);
  });
});

describe("audit 2026-12-23: client + guest UI fixes", () => {
  for (const panel of ["client", "guest"]) {
    it(`${panel}: product search, sticky tabs, camera portal, safe links`, () => {
      const product = read(`${panel}/src/app/product/[id]/page.tsx`);
      expect(product).toContain("?search=${encodeURIComponent(q.trim())}");
      expect(product).not.toContain("?q=${encodeURIComponent");
      expect(product).toContain("top-[112px] sm:top-[112px] md:top-[161px]"); // clears current sticky header
      const vs = read(`${panel}/src/components/VisualSearch.tsx`);
      expect(vs).toContain("createPortal");
      expect(vs).toContain("z-[110]");
      const bell = read(`${panel}/src/components/NotificationBell.tsx`);
      expect(bell).toContain("Only same-site paths");
      const ui = read(`${panel}/src/components/ui.tsx`);
      expect(ui).toContain("readLocalCart");
      expect(ui).not.toContain("alert(t(\"subscribed\"))");
      const chat = read(`${panel}/src/components/ChatWidget.tsx`);
      expect(chat).toContain("onProduct");
      // default English + light preserved
      expect(read(`${panel}/src/lib/i18n.tsx`)).toContain('useState<Lang>("en")');
      expect(read(`${panel}/src/app/layout.tsx`)).toContain('<html lang="en"');
    });
  }
});
