import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Brand, Category, Product } from "../src/models";

// King (2026-12-24): brand logo "dekha jai na" + "brand pic upload system
// thakle vlo hbe" — admin/operator can upload/change/remove a brand logo
// picture (MongoDB image), public brand API returns it, shop shows it first.
let mongo: MongoMemoryServer, app: any, adminToken = "";
const auth = () => ({ Authorization: `Bearer ${adminToken}` });
// 1x1 transparent PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  expect(adminToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Brand logo picture upload", () => {
  it("upload -> save on brand -> public API returns it -> remove restores fallback", async () => {
    const brand: any = await Brand.findOne();
    expect(brand).toBeTruthy();

    const up = await request(app).post("/api/admin/upload/image").set(auth()).send({ dataUrl: PNG });
    expect(up.status).toBe(200);
    expect(up.body.url).toMatch(/\/api\/images\/[a-f0-9]{24}$/);

    const save = await request(app).patch(`/api/admin/brands/${brand._id}`).set(auth())
      .send({ logo: up.body.url });
    expect(save.status).toBe(200);
    expect(save.body.data.logo).toBe(up.body.url);

    const pub = await request(app).get("/api/brands");
    expect(pub.status).toBe(200);
    const aci = pub.body.data.find((b: any) => b.slug === brand.slug);
    expect(aci.logo).toBe(up.body.url);

    // The stored picture itself serves.
    const imgPath = new URL(up.body.url).pathname;
    const img = await request(app).get(imgPath);
    expect(img.status).toBe(200);

    const remove = await request(app).patch(`/api/admin/brands/${brand._id}`).set(auth())
      .send({ logo: "" });
    expect(remove.status).toBe(200);
    expect(remove.body.data.logo || "").toBe("");
    // Brand and its products survive logo removal.
    expect(await Brand.findById(brand._id)).toBeTruthy();
  });

  it("invalid logo values are rejected; unauthenticated cannot change a logo", async () => {
    const brand: any = await Brand.findOne();
    for (const logo of ["data:image/png;base64,AAAA", "javascript:alert(1)", "not a url", "//evil.example/x.png"]) {
      const r = await request(app).patch(`/api/admin/brands/${brand._id}`).set(auth()).send({ logo });
      expect(r.status, logo).toBe(400);
    }
    const noAuth = await request(app).patch(`/api/admin/brands/${brand._id}`)
      .send({ logo: "https://example.com/logo.png" });
    expect([401, 403]).toContain(noAuth.status);
    const https = await request(app).patch(`/api/admin/brands/${brand._id}`).set(auth())
      .send({ logo: "https://example.com/logo.png" });
    expect(https.status).toBe(200);
    await request(app).patch(`/api/admin/brands/${brand._id}`).set(auth()).send({ logo: "" });
  });


  it("Sensodyne-style inactive brand: bin delete blocked with products, works without; toggle reactivates", async () => {
    const cat: any = await Category.findOne();
    const sensodyne: any = await Brand.create({ name: "Sensodyne Probe", slug: "sensodyne-probe", isActive: false });
    const prod: any = await Product.create({
      name: "Sensodyne Probe Paste", slug: "sensodyne-probe-paste", category: cat._id,
      brand: sensodyne._id, price: 100, physicalStock: 5, images: ["https://example.com/p.jpg"], isActive: true,
    });
    // Inactive + linked product: permanent delete blocked, nothing orphaned.
    const blocked = await request(app).delete(`/api/admin/brands/${sensodyne._id}`).set(auth());
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/1.*product|প্রোডাক্ট/);
    expect(await Brand.findById(sensodyne._id)).toBeTruthy();
    expect(String((await Product.findById(prod._id) as any).brand)).toBe(String(sensodyne._id));

    // Status toggle still works on the inactive row (reactivate + deactivate).
    const on = await request(app).patch(`/api/admin/brands/${sensodyne._id}`).set(auth()).send({ isActive: true });
    expect(on.status).toBe(200); expect(on.body.data.isActive).toBe(true);
    const off = await request(app).delete(`/api/admin/brands/${sensodyne._id}`).set(auth());
    expect(off.status).toBe(200); // active bin = deactivate
    expect((await Brand.findById(sensodyne._id) as any).isActive).toBe(false);

    // Unlink product, then inactive bin permanently deletes the test brand.
    await Product.findByIdAndUpdate(prod._id, { brand: null });
    const gone = await request(app).delete(`/api/admin/brands/${sensodyne._id}`).set(auth());
    expect(gone.status).toBe(200);
    expect(await Brand.findById(sensodyne._id)).toBeNull();
    expect(await Product.findById(prod._id)).toBeTruthy();
  });

  it("admin + operator categories pages have logo upload with preview; shop logo has cache-bust + fallback", async () => {
    const fs = await import("fs");
    for (const panel of ["admin", "operator"]) {
      const page = fs.readFileSync(`../${panel}/src/app/categories/page.tsx`, "utf8");
      expect(page, panel).toContain("pendingLogo");
      expect(page, panel).toContain("compressUpload(pending.file, 512");
      expect(page, panel).toContain("/api/admin/upload/image");
      expect(page, panel).toContain("Save logo");
      expect(page, panel).toContain("Remove logo");
      expect(page, panel).not.toContain("{c.isActive && (");
      expect(page, panel).toContain("Permanently delete");
    }
    for (const panel of ["client", "guest"]) {
      const lib = fs.readFileSync(`../${panel}/src/lib/brand-logo.ts`, "utf8");
      expect(lib, panel).toContain('"aci": "/brands/aci.svg?v=4"'); // cache-bust bumped
      expect(lib, panel).toContain("brandMonogram");
      const home = fs.readFileSync(`../${panel}/src/app/page.tsx`, "utf8");
      expect(home, panel).toContain("brandMonogram(b.name)");
    }
  });
});
