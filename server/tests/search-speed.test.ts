import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp, signToken } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order, Category } from "../src/models";

// King 2026-12-23: "Search slow kno? Quickly ashe sob web dekhe fix koro"
// Catalog/customer search now serve from an in-memory snapshot (one
// parallel DB round-trip, then in-memory filter/sort) with write
// invalidation; admin search is lean/whitelisted. These tests pin the
// behaviour: same results, instant suggest, no stale data after writes.
let mongo: MongoMemoryServer, app: any, product: any;
let tokenAdmin = "", tokenOperator = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  const admin: any = await User.findOne({ role: "admin" });
  tokenAdmin = await signToken(admin);
  const operator: any = await User.findOne({ role: "operator" })
    || await User.create({ name: "Search Operator", email: "search-op@example.com", role: "operator" });
  tokenOperator = await signToken(operator);
  await Order.create({
    orderNumber: "SEARCH-ORDER-1", guestName: "Search Guest", guestPhone: "01712345678",
    items: [{ product: product._id, name: product.name, price: product.price, quantity: 1 }],
    subtotal: product.price, total: product.price, deliveryCharge: 0,
    address: { fullName: "Search Guest", phone: "01712345678", area: "Halishahar", details: "House 1" },
    paymentStatus: "Unpaid", status: "Pending", paymentMethod: "COD",
  });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: fast search on every web (snapshot cache + index + lean)", () => {
  it("public product search matches name, brand and category from snapshot", async () => {
    const word = String(product.name).split(/\s+/)[0];
    const byName = await request(app).get(`/api/products?search=${encodeURIComponent(word)}&limit=60`);
    expect(byName.status).toBe(200);
    expect(byName.body.data.map((p: any) => String(p._id))).toContain(String(product._id));
    expect(byName.headers["cache-control"]).toContain("max-age=15");

    const populated: any = await Product.findById(product._id).populate("category brand", "name slug");
    const brandWord = String(populated.brand.name).split(/\s+/)[0];
    const byBrand = await request(app).get(`/api/products?search=${encodeURIComponent(brandWord)}&limit=60`);
    expect(byBrand.body.data.map((p: any) => String(p._id))).toContain(String(product._id));

    const byCategory = await request(app)
      .get(`/api/products?category=${encodeURIComponent(populated.category.slug)}&limit=60`);
    expect(byCategory.body.data.length).toBeGreaterThan(0);
    expect(byCategory.body.data.every((p: any) => p.category.slug === populated.category.slug)).toBe(true);

    const none = await request(app).get("/api/products?search=zzzz-no-such-product&limit=60");
    expect(none.body.data).toEqual([]);
    expect(none.body.pagination.total).toBe(0);
  });

  it("instant suggest returns minimal ranked rows, empty under 2 chars", async () => {
    const word = String(product.name).split(/\s+/)[0];
    const r = await request(app).get(`/api/products/suggest?q=${encodeURIComponent(word)}`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.length).toBeLessThanOrEqual(8);
    expect(r.body.data[0]).toHaveProperty("effectivePrice");
    expect(r.body.data[0]).not.toHaveProperty("description");
    const short = await request(app).get("/api/products/suggest?q=a");
    expect(short.body.data).toEqual([]);
  });

  it("write invalidates snapshot: price patch + new product show immediately", async () => {
    // Warm the snapshot first.
    await request(app).get("/api/products?limit=5");
    const newPrice = Number(product.price) + 111;
    const patch = await request(app).patch(`/api/admin/products/${product._id}`)
      .set(auth(tokenAdmin)).send({ price: newPrice });
    expect(patch.status).toBe(200);
    const after = await request(app).get(`/api/products?search=${encodeURIComponent(product.sku)}`);
    expect(after.body.data[0].price).toBe(newPrice);

    const cat: any = await Category.findOne({ isActive: true });
    const created = await request(app).post("/api/admin/products").set(auth(tokenAdmin)).send({
      name: "Zebra Searchspeed Widget", category: String(cat._id), price: 321, physicalStock: 5, images: ["https://example.com/zebra.jpg"],
    });
    expect(created.status).toBe(201);
    const found = await request(app).get("/api/products?search=zebra%20searchspeed");
    expect(found.body.data.map((p: any) => p.name)).toContain("Zebra Searchspeed Widget");
    const suggest = await request(app).get("/api/products/suggest?q=zebra");
    expect(suggest.body.data.map((p: any) => p.name)).toContain("Zebra Searchspeed Widget");
  });

  it("admin global search finds product/order/customer; operator stays masked", async () => {
    const bySku = await request(app).get(`/api/admin/search?q=${encodeURIComponent(product.sku)}`)
      .set(auth(tokenAdmin));
    expect(bySku.status).toBe(200);
    expect(bySku.body.data.products.map((p: any) => p.id)).toContain(String(product._id));
    expect(bySku.body.data.products[0].category).toBeTruthy();

    const byOrder = await request(app).get("/api/admin/search?q=SEARCH-ORDER")
      .set(auth(tokenAdmin));
    expect(byOrder.body.data.orders.map((o: any) => o.orderNumber)).toContain("SEARCH-ORDER-1");
    expect(byOrder.body.data.orders[0].phone).toBe("01712345678");

    const opOrder = await request(app).get("/api/admin/search?q=SEARCH-ORDER")
      .set(auth(tokenOperator));
    expect(opOrder.body.data.orders[0].phone).not.toBe("01712345678");
    expect(opOrder.body.data.orders[0].phone).toContain("****");

    // Operator phone-oracle stays closed: searching by phone finds nothing.
    const opPhone = await request(app).get("/api/admin/search?q=01712345678")
      .set(auth(tokenOperator));
    expect(opPhone.body.data.orders).toEqual([]);
    expect(opPhone.body.data.customers).toEqual([]);
  });

  it("admin products search matches SKU; customers search + invalidation", async () => {
    const bySku = await request(app)
      .get(`/api/admin/products?search=${encodeURIComponent(product.sku)}`).set(auth(tokenAdmin));
    expect(bySku.body.data.map((p: any) => String(p._id))).toContain(String(product._id));
    expect(bySku.body.data[0].category.name).toBeTruthy();

    // Warm customer snapshot, then register: new customer must appear
    // immediately (write invalidation), not after the TTL.
    await request(app).get("/api/admin/customers").set(auth(tokenAdmin));
    const reg = await request(app).post("/api/auth/register").send({
      name: "Speed Search Customer", email: "speed-search@example.com", phone: "01987654321",
      password: "Tester123", confirmPassword: "Tester123", updateConsent: true,
    });
    expect(reg.status).toBe(201);
    const found = await request(app).get("/api/admin/customers?search=speed-search")
      .set(auth(tokenAdmin));
    expect(found.body.data.map((c: any) => c.email)).toContain("speed-search@example.com");

    const opFound = await request(app).get("/api/admin/customers?search=Speed%20Search")
      .set(auth(tokenOperator));
    expect(opFound.body.data.length).toBe(1);
    expect(opFound.body.data[0].phone).toContain("****");
    const opOracle = await request(app).get("/api/admin/customers?search=01987654321")
      .set(auth(tokenOperator));
    expect(opOracle.body.data).toEqual([]);
  });

  it("search indexes exist on product/order/user/review collections", async () => {
    const names = async (m: any) => (await m.collection.indexes()).map((i: any) => i.name);
    expect(await names(Product)).toContain("isActive_1_createdAt_-1__id_-1");
    expect(await names(Order)).toContain("createdAt_-1__id_-1");
    expect(await names(User)).toContain("role_1_createdAt_-1");
  });
});
