import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { join } from "path";
import { createApp, signToken } from "../src/app";
import { Category, Product, User } from "../src/models";
import {
  catalogSearchMatch, catalogSearchScore, expandSearchQuery, expandedSearchPhrase,
} from "../src/catalog-search";

// Audit bugs 6-8 (2027-01-01):
// 6 typed search dim/ডিম = 0 (egg = 2); chocolate ranked Complan/cookies
//   above actual chocolate.
// 7 API root "/" = raw 500 instead of a friendly health JSON 200.
// 8 Operator offline cache (customers/orders, 24h) survived logout.
let mongo: MongoMemoryServer, app: any, operatorToken = "";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const [chocolateCat, biscuitCat, groceryCat, healthCat, noodleCat] = await Category.create([
    { name: "Chocolate & Confectionery", slug: "chocolate-confectionery" },
    { name: "Biscuits & Cookies", slug: "biscuits-cookies" },
    { name: "Grocery Essentials", slug: "grocery-essentials" },
    { name: "Health & Nutrition", slug: "health-nutrition" },
    { name: "Noodles & Pasta", slug: "noodles-pasta" },
  ]);
  const mk = (name: string, category: any, extra: any = {}) => ({
    name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    sku: name.toUpperCase().replace(/[^A-Z0-9]+/g, "-"),
    category: category._id, price: 100, physicalStock: 10,
    images: ["https://example.com/p.jpg"], ...extra,
  });
  // Actual chocolate first (oldest, unrated) ...
  await Product.create([
    mk("Dairy Milk Chocolate 50g", chocolateCat, { price: 150 }),
    mk("KitKat Chocolate Wafer 40g", chocolateCat, { price: 120 }),
    mk("Farm Fresh Egg 12 Pcs", groceryCat, { price: 180 }),
    mk("Brown Egg 6 Pcs", groceryCat, { price: 95 }),
  ]);
  // ... flavour carriers later (newest, top rated, best selling): rating /
  // recency ranking used to put these above the real chocolate.
  await Product.create([
    mk("Complan Chocolate Health Drink 400g", healthCat,
      { price: 650, rating: 5, reviewCount: 99, soldCount: 999 }),
    mk("Chocolate Chip Cookies 200g", biscuitCat,
      { price: 220, rating: 5, reviewCount: 88, soldCount: 888 }),
    mk("Egg Noodles 400g", noodleCat,
      { price: 140, rating: 5, reviewCount: 77, soldCount: 777 }),
  ]);
  const operator: any = await User.create(
    { name: "Audit Operator", email: "audit-op@example.com", role: "operator" });
  operatorToken = await signToken(operator);
  app = createApp();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("bug 6: typed-search synonym expansion (unit)", () => {
  it("dim / ডিম expand to egg; phrases expand too", () => {
    expect(expandedSearchPhrase("dim")).toBe("egg");
    expect(expandedSearchPhrase("ডিম")).toBe("egg");
    expect(expandedSearchPhrase("Dim 12")).toBe("egg 12");
    expect(expandedSearchPhrase("sorishar tel")).toBe("mustard oil");
    expect(expandSearchQuery("choklet")).toEqual([{ token: "chocolate", viaSynonym: true }]);
  });

  it("match: synonym hits egg products, not eggplant/steam-style substrings", () => {
    const egg = { name: "Farm Fresh Eggs 12 Pcs", category: { name: "Grocery" }, tags: [] };
    expect(catalogSearchMatch(egg, "dim")).toBe(true);
    expect(catalogSearchMatch(egg, "ডিম")).toBe(true);
    expect(catalogSearchMatch(egg, "egg")).toBe(true);
    expect(catalogSearchMatch({ name: "Eggplant 500g", tags: [] }, "dim")).toBe(false);
    expect(catalogSearchMatch({ name: "Steam Rice", tags: [] }, "cha")).toBe(false);
    expect(catalogSearchMatch({ name: "KitKat Chunky", tags: [] }, "kitk")).toBe(true);
  });

  it("score: actual chocolate beats Complan/cookies; plain egg beats egg noodles", () => {
    const choc = { name: "Dairy Milk Chocolate 50g", category: { name: "Chocolate & Confectionery" }, tags: [] };
    const complan = { name: "Complan Chocolate Health Drink 400g", category: { name: "Health & Nutrition" }, tags: [] };
    const cookies = { name: "Chocolate Chip Cookies 200g", category: { name: "Biscuits & Cookies" }, tags: [] };
    expect(catalogSearchScore(choc, "chocolate")).toBeGreaterThan(catalogSearchScore(complan, "chocolate"));
    expect(catalogSearchScore(choc, "chocolate")).toBeGreaterThan(catalogSearchScore(cookies, "chocolate"));
    // Asking for cookies explicitly must not demote cookies.
    expect(catalogSearchScore(cookies, "chocolate cookies"))
      .toBeGreaterThan(catalogSearchScore(choc, "chocolate cookies"));
    const egg = { name: "Farm Fresh Egg 12 Pcs", category: { name: "Grocery Essentials" }, tags: [] };
    const noodles = { name: "Egg Noodles 400g", category: { name: "Noodles & Pasta" }, tags: [] };
    expect(catalogSearchScore(egg, "dim")).toBeGreaterThan(catalogSearchScore(noodles, "dim"));
  });
});

describe("bug 6: typed search over the API", () => {
  it("dim and ডিম return the same products as egg (was 0)", async () => {
    const names = async (q: string) => {
      const r = await request(app).get(`/api/products?search=${encodeURIComponent(q)}&limit=48&sort=rating`);
      expect(r.status).toBe(200);
      return r.body.data.map((p: any) => p.name);
    };
    const egg = await names("egg");
    expect(egg.length).toBeGreaterThanOrEqual(2);
    expect(await names("dim")).toEqual(egg);
    expect(await names("ডিম")).toEqual(egg);
    // Plain eggs before egg noodles.
    expect(egg.indexOf("Farm Fresh Egg 12 Pcs")).toBeLessThan(egg.indexOf("Egg Noodles 400g"));
  });

  it("chocolate: real chocolate first even with sort=rating (search page)", async () => {
    const r = await request(app).get("/api/products?search=chocolate&limit=48&sort=rating");
    const names = r.body.data.map((p: any) => p.name);
    expect(names.length).toBe(4);
    expect(names.slice(0, 2).sort()).toEqual(
      ["Dairy Milk Chocolate 50g", "KitKat Chocolate Wafer 40g"].sort());
    expect(names.indexOf("Complan Chocolate Health Drink 400g")).toBeGreaterThan(1);
    expect(names.indexOf("Chocolate Chip Cookies 200g")).toBeGreaterThan(1);
    // Explicit money sort still decides on its own.
    const byPrice = await request(app).get("/api/products?search=chocolate&limit=48&sort=priceAsc");
    const prices = byPrice.body.data.map((p: any) => p.effectivePrice ?? p.price);
    expect([...prices].sort((a: number, b: number) => a - b)).toEqual(prices);
  });

  it("suggest: dim suggests eggs, chocolate suggests chocolate first", async () => {
    const dim = await request(app).get("/api/products/suggest?q=dim");
    expect(dim.body.data.map((p: any) => p.name)).toContain("Farm Fresh Egg 12 Pcs");
    const choc = await request(app).get("/api/products/suggest?q=chocolate");
    expect(["Dairy Milk Chocolate 50g", "KitKat Chocolate Wafer 40g"])
      .toContain(choc.body.data[0].name);
  });

  it("admin/operator product search + global search understand dim", async () => {
    const auth = { Authorization: `Bearer ${operatorToken}` };
    const list = await request(app).get("/api/admin/products?search=dim").set(auth);
    expect(list.status).toBe(200);
    expect(list.body.data.map((p: any) => p.name)).toContain("Farm Fresh Egg 12 Pcs");
    const global = await request(app).get("/api/admin/search?q=%E0%A6%A1%E0%A6%BF%E0%A6%AE").set(auth);
    expect(global.status).toBe(200);
    expect(global.body.data.products.map((p: any) => p.name)).toContain("Farm Fresh Egg 12 Pcs");
  });
});

describe("bug 7: API root is a friendly health JSON 200", () => {
  it("GET / and GET /api answer 200 JSON, unknown routes still 404 JSON", async () => {
    for (const path of ["/", "/api"]) {
      const r = await request(app).get(path);
      expect(r.status).toBe(200);
      expect(r.body.success).toBe(true);
      expect(r.body.service).toBe("firoza-super-shop");
      expect(r.body.health).toBe("/api/health");
    }
    const health = await request(app).get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body.success).toBe(true);
    const missing = await request(app).get("/api/definitely-not-a-route");
    expect(missing.status).toBe(404);
    expect(missing.body.success).toBe(false);
  });

  it("Vercel entry serves root/health without waiting on the DB", () => {
    const entry = readFileSync(join(__dirname, "..", "api", "index.ts"), "utf8");
    expect(entry).toContain('path === "/api/health" || path === "/" || path === "/api"');
  });
});

describe("bug 8: offline cache cleared on logout (all panels)", () => {
  const root = join(__dirname, "..", "..");
  const read = (f: string) => readFileSync(join(root, f), "utf8");

  it("operator + admin: clearOfflineCache exists and clearStaffSession calls it", () => {
    for (const panel of ["operator", "admin"]) {
      const api = read(`${panel}/src/lib/api.ts`);
      expect(api).toContain("export function clearOfflineCache()");
      expect(api).toContain('k.startsWith("firoza-offline-cache-v1:")');
      const clearStaff = api.slice(api.indexOf("export function clearStaffSession()"));
      expect(clearStaff.slice(0, 400)).toContain("clearOfflineCache();");
      // Logout goes through clearStaffSession; account change clears too.
      expect(api).toContain("prevUserKey !== userKey) clearOfflineCache()");
      // No manual token-only clear left behind (401 expiry / download 401).
      expect(api).not.toContain(
        'localStorage.removeItem("firoza-admin-token"); localStorage.removeItem("firoza-admin-refresh-token")');
    }
  });

  it("customer: clearSession/clearUserData and 401 expiry clear the cache", () => {
    const session = read("client/src/lib/session.ts");
    expect(session).toContain('k.startsWith("firoza-offline-cache-v1:")');
    const api = read("client/src/lib/api.ts");
    expect(api).toContain("export function clearOfflineCache()");
    expect(api).toContain("clearOfflineCache(); // audit bug 8");
    // Password-change sign-out uses clearSession (which clears the cache).
    expect(read("client/src/components/SecuritySettings.tsx")).toContain("clearSession();");
  });
});
