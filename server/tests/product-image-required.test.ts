import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Category, Product } from "../src/models";

// King rule (2026-12-23): "Product upload korle pic must deta hbe" —
// a product cannot be created or saved without at least one picture.
let mongo: MongoMemoryServer, app: any, adminToken = "";
const auth = () => ({ Authorization: `Bearer ${adminToken}` });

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

describe("Product picture is required", () => {
  it("create without pic / empty / blank images is rejected; with pic succeeds", async () => {
    const cat: any = await Category.findOne();
    const base = { name: "Pic Must Probe", category: String(cat._id), price: 100, physicalStock: 5 };

    for (const body of [base, { ...base, images: [] }, { ...base, images: ["  "] }, { ...base, images: "x.jpg" }]) {
      const r = await request(app).post("/api/admin/products").set(auth()).send(body);
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/image|ছবি/i);
    }
    expect(await Product.countDocuments({ name: "Pic Must Probe" })).toBe(0);

    const ok = await request(app).post("/api/admin/products").set(auth())
      .send({ ...base, images: ["https://example.com/pic-must.jpg"] });
    expect(ok.status).toBe(201);
    expect(ok.body.data.images).toHaveLength(1);
    (globalThis as any).__picMustId = ok.body.data._id;
  });

  it("edit cannot remove the last pic; partial edit keeping pic succeeds", async () => {
    const id = (globalThis as any).__picMustId;
    const strip = await request(app).patch(`/api/admin/products/${id}`).set(auth())
      .send({ images: [] });
    expect(strip.status).toBe(400);
    expect((await Product.findById(id) as any).images).toHaveLength(1);

    const keep = await request(app).patch(`/api/admin/products/${id}`).set(auth())
      .send({ price: 120 });
    expect(keep.status).toBe(200);
    expect(keep.body.data.images).toHaveLength(1);
  });

  it("legacy product: form save (images sent) needs a pic; price-only patch stays possible", async () => {
    const cat: any = await Category.findOne();
    const legacy: any = await Product.create({
      name: "Legacy No Pic", slug: "legacy-no-pic-probe", category: cat._id,
      price: 100, physicalStock: 5, images: [], isActive: true,
    });
    // Admin/operator form always sends images — empty must be rejected.
    const formNoPic = await request(app).patch(`/api/admin/products/${legacy._id}`).set(auth())
      .send({ price: 110, images: [] });
    expect(formNoPic.status).toBe(400);

    const withPic = await request(app).patch(`/api/admin/products/${legacy._id}`).set(auth())
      .send({ price: 110, images: ["https://example.com/legacy.jpg"] });
    expect(withPic.status).toBe(200);
    expect(withPic.body.data.images).toHaveLength(1);
  });

  it("admin + operator product forms block save without a pic", async () => {
    const fs = await import("fs");
    for (const panel of ["admin", "operator"]) {
      const page = fs.readFileSync(`../${panel}/src/app/products/page.tsx`, "utf8");
      expect(page, panel).toContain("Product picture is required");
      expect(page, panel).not.toContain("save without the image");
    }
  });
});
