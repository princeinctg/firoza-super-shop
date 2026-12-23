import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp, signToken } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Category, Order, Product, User } from "../src/models";

let mongo: MongoMemoryServer, app: any;
let adminToken = "", opToken = "", managerToken = "", operatorId = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await login("admin@firoza.shop", "Admin123")).body.token;
  const created = await request(app).post("/api/admin/operators").set(auth(adminToken))
    .send({ name: "Op Pagination", email: "op-page@test.shop", password: "Operator123", phones: "01711111111" });
  expect(created.status).toBe(201);
  operatorId = created.body.data.id;
  opToken = (await login("op-page@test.shop", "Operator123")).body.token;
  await User.create({ name: "Manager Page", email: "manager-page@test.shop",
    passwordHash: await bcrypt.hash("Manager123", 10), role: "manager", emailVerified: true });
  managerToken = (await login("manager-page@test.shop", "Manager123")).body.token;
  expect(adminToken && opToken && managerToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("operator products: purchasePrice stripped and ignored", () => {
  it("list/create/patch/stock never expose or accept purchasePrice; admin still can", async () => {
    const adminList = await request(app).get("/api/admin/products").set(auth(adminToken));
    expect(adminList.body.data.some((p: any) => p.purchasePrice > 0)).toBe(true);

    const opList = await request(app).get("/api/admin/products").set(auth(opToken));
    expect(opList.status).toBe(200);
    expect(JSON.stringify(opList.body)).not.toContain("purchasePrice");
    expect(opList.body.data[0].availableStock).toBeDefined();

    const category: any = await Category.findOne({});
    // Create: supplied cost is ignored (DB keeps the 0 default), not stored.
    const made = await request(app).post("/api/admin/products").set(auth(opToken)).send({
      name: "Operator Cost Probe", category: String(category._id), price: 500,
      purchasePrice: 999, physicalStock: 3, images: ["https://example.com/operator-probe.jpg"],
    });
    expect(made.status).toBe(201);
    expect(made.body.data.purchasePrice).toBeUndefined();
    expect((await Product.findById(made.body.data._id))?.purchasePrice).toBe(0);

    // Patch: admin sets a real cost, operator cannot change or see it,
    // and even an invalid echoed value is ignored instead of failing.
    const adminSet = await request(app).patch(`/api/admin/products/${made.body.data._id}`)
      .set(auth(adminToken)).send({ purchasePrice: 321 });
    expect(adminSet.status).toBe(200);
    expect(adminSet.body.data.purchasePrice).toBe(321);
    const opPatch = await request(app).patch(`/api/admin/products/${made.body.data._id}`)
      .set(auth(opToken)).send({ price: 550, purchasePrice: -5 });
    expect(opPatch.status).toBe(200);
    expect(opPatch.body.data.price).toBe(550);
    expect(opPatch.body.data.purchasePrice).toBeUndefined();
    expect((await Product.findById(made.body.data._id))?.purchasePrice).toBe(321);

    const stock = await request(app).post(`/api/admin/products/${made.body.data._id}/stock`)
      .set(auth(opToken)).send({ type: "StockIn", quantity: 2 });
    expect(stock.status).toBe(200);
    expect(stock.body.data.purchasePrice).toBeUndefined();
    expect(stock.body.data.availableStock).toBeDefined();

    // Manager is money-trusted like admin: cost stays visible.
    const managerList = await request(app).get("/api/admin/products?limit=1").set(auth(managerToken));
    expect(managerList.body.data[0].purchasePrice).toBeDefined();
  });

  it("operator order status response carries no item purchasePrice", async () => {
    const p: any = await Product.findOne({ purchasePrice: { $gt: 0 } });
    const order: any = await Order.create({
      orderNumber: "FS-PAGE-COST-1", guestName: "Cost Guest", guestPhone: "01712345678",
      items: [{ product: p._id, name: p.name, price: p.price, purchasePrice: p.purchasePrice, quantity: 1 }],
      subtotal: p.price, total: p.price, address: { fullName: "Cost Guest", phone: "01712345678", area: "Halishahar L Block", details: "House 1" },
      status: "Pending", stockReserved: false,
    });
    const r = await request(app).patch(`/api/admin/orders/${order._id}/status`)
      .set(auth(opToken)).send({ status: "Confirmed" });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain("purchasePrice");
  });
});

describe("manager-safe operator list for assignment", () => {
  it("manager gets id/name only, admin keeps full view, operator is blocked", async () => {
    const mgr = await request(app).get("/api/admin/operators").set(auth(managerToken));
    expect(mgr.status).toBe(200);
    const row = mgr.body.data.find((o: any) => o.id === operatorId);
    expect(row).toMatchObject({ id: operatorId, name: "Op Pagination", role: "operator", isBlocked: false });
    expect(row.email).toBeUndefined();
    expect(row.phone).toBeUndefined();
    expect(row.phones).toBeUndefined();
    expect(JSON.stringify(mgr.body)).not.toContain("op-page@test.shop");
    expect(JSON.stringify(mgr.body)).not.toContain("01711111111");

    const assignable = await request(app).get("/api/admin/operators/assignable").set(auth(managerToken));
    expect(assignable.status).toBe(200);
    expect(assignable.body.data.find((o: any) => o.id === operatorId)?.name).toBe("Op Pagination");
    expect(JSON.stringify(assignable.body)).not.toContain("op-page@test.shop");

    const admin = await request(app).get("/api/admin/operators").set(auth(adminToken));
    const full = admin.body.data.find((o: any) => o.id === operatorId);
    expect(full.email).toBe("op-page@test.shop");
    expect(full.phones).toEqual(["01711111111"]);

    expect((await request(app).get("/api/admin/operators").set(auth(opToken))).status).toBe(403);
    expect((await request(app).get("/api/admin/operators/assignable").set(auth(opToken))).status).toBe(403);
    // Manager still cannot create/edit operators (super admin only).
    expect((await request(app).post("/api/admin/operators").set(auth(managerToken))
      .send({ name: "Nope Nope", email: "nope@test.shop", password: "secret123" })).status).toBe(403);

    // The safe list is enough for the manager assignment route to work.
    const order: any = await Order.findOne({ orderNumber: "FS-PAGE-COST-1" });
    const assign = await request(app).patch(`/api/admin/orders/${order._id}/assign`)
      .set(auth(managerToken)).send({ operatorId: row.id });
    expect(assign.status).toBe(200);
    expect(String(assign.body.data.assignedOperator)).toBe(operatorId);
  });
});

describe("pagination metadata + limit handling (orders/products)", () => {
  it("admin products: default latest-200 shape kept, page/limit honoured and clamped", async () => {
    const total = await Product.countDocuments({});
    const def = await request(app).get("/api/admin/products").set(auth(adminToken));
    expect(def.status).toBe(200);
    expect(Array.isArray(def.body.data)).toBe(true);
    expect(def.body.data).toHaveLength(Math.min(total, 200));
    expect(def.body.pagination).toMatchObject({ page: 1, limit: 200, total, pages: Math.ceil(total / 200) });

    const p1 = await request(app).get("/api/admin/products?page=1&limit=2").set(auth(adminToken));
    const p2 = await request(app).get("/api/admin/products?page=2&limit=2").set(auth(adminToken));
    expect(p1.body.data).toHaveLength(2);
    expect(p2.body.data).toHaveLength(2);
    expect(p1.body.pagination).toMatchObject({ page: 1, limit: 2, total, pages: Math.ceil(total / 2), hasMore: true });
    const ids1 = new Set(p1.body.data.map((x: any) => String(x._id)));
    expect(p2.body.data.every((x: any) => !ids1.has(String(x._id)))).toBe(true);

    const clamped = await request(app).get("/api/admin/products?limit=9999").set(auth(adminToken));
    expect(clamped.body.pagination.limit).toBe(200);
    const invalid = await request(app).get("/api/admin/products?limit=abc&page=xyz").set(auth(adminToken));
    expect(invalid.body.pagination).toMatchObject({ page: 1, limit: 200 });
    const beyond = await request(app).get("/api/admin/products?page=9999&limit=2").set(auth(adminToken));
    expect(beyond.body.data).toEqual([]);
    expect(beyond.body.pagination).toMatchObject({ page: 9999, limit: 2, total, hasMore: false });
    // Search narrows the metadata total too.
    const searched = await request(app).get("/api/admin/products?search=Operator%20Cost%20Probe").set(auth(adminToken));
    expect(searched.body.pagination.total).toBe(1);
    expect(searched.body.data).toHaveLength(1);
  });

  it("admin orders: default shape kept, page/limit + filter total honoured", async () => {
    for (let i = 2; i <= 4; i++) {
      await Order.create({
        orderNumber: `FS-PAGE-ORD-${i}`, guestName: "Page Guest", guestPhone: "01712345678",
        items: [{ name: "Probe", price: 100, purchasePrice: 70, quantity: 1 }],
        subtotal: 100, total: 100, address: { fullName: "Page Guest", phone: "01712345678", area: "Halishahar L Block", details: "House 1" },
        status: i === 4 ? "Pending" : "Delivered", stockReserved: false,
      });
    }
    const total = await Order.countDocuments({});
    const def = await request(app).get("/api/admin/orders").set(auth(adminToken));
    expect(def.body.data).toHaveLength(Math.min(total, 200));
    expect(def.body.pagination).toMatchObject({ page: 1, limit: 200, total });

    const p1 = await request(app).get("/api/admin/orders?page=1&limit=2").set(auth(opToken));
    const p2 = await request(app).get("/api/admin/orders?page=2&limit=2").set(auth(opToken));
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.pagination).toMatchObject({ page: 1, limit: 2, total, hasMore: total > 2 });
    const ids1 = new Set(p1.body.data.map((x: any) => String(x._id)));
    expect(p2.body.data.every((x: any) => !ids1.has(String(x._id)))).toBe(true);
    // Operator masking applied on paged rows; no real number.
    expect(JSON.stringify(p1.body)).not.toContain("purchasePrice");
    expect(p1.body.data[0].callPhone).toBeUndefined(); // audit: list carries no real number

    const pendingTotal = await Order.countDocuments({ status: "Pending" });
    const pending = await request(app).get("/api/admin/orders?status=Pending&limit=1").set(auth(adminToken));
    expect(pending.body.pagination).toMatchObject({ limit: 1, total: pendingTotal });
    expect(pending.body.data.every((o: any) => o.status === "Pending")).toBe(true);

    const clamped = await request(app).get("/api/admin/orders?limit=100000&page=-3").set(auth(adminToken));
    expect(clamped.body.pagination).toMatchObject({ page: 1, limit: 200 });
  });

  it("public products + customer orders keep metadata without breaking defaults", async () => {
    const pub = await request(app).get("/api/products?page=2&limit=2");
    expect(pub.status).toBe(200);
    expect(pub.body.data).toHaveLength(2);
    expect(pub.body.pagination).toMatchObject({ page: 2, limit: 2, hasMore: true });
    expect(pub.body.pagination.total).toBeGreaterThan(2);
    const pubClamp = await request(app).get("/api/products?limit=9999");
    expect(pubClamp.body.pagination.limit).toBe(60);

    const cust = await login("customer@firoza.shop", "Customer123");
    expect(cust.status).toBe(200);
    const mine = await request(app).get("/api/orders").set(auth(cust.body.token));
    expect(mine.status).toBe(200);
    expect(Array.isArray(mine.body.data)).toBe(true);
    expect(mine.body.pagination.total).toBe(mine.body.data.length);
    expect(mine.body.pagination.hasMore).toBe(false);
    const paged = await request(app).get("/api/orders?page=1&limit=1").set(auth(cust.body.token));
    expect(paged.body.data.length).toBeLessThanOrEqual(1);
    expect(paged.body.pagination).toMatchObject({ page: 1, limit: 1, total: mine.body.data.length });
  });
});

describe("legacy bootstrap always returns a refresh pair", () => {
  it("pre-refresh token (no session id) bootstraps token+refresh that rotates", async () => {
    const user: any = await User.findOne({ email: "customer@firoza.shop" });
    const legacy = await signToken(user); // no sid: pre-refresh deploy token
    const boot = await request(app).post("/api/auth/session/bootstrap").set(auth(legacy)).send({});
    expect(boot.status).toBe(200);
    expect(boot.body.token).toBeTruthy();
    expect(boot.body.refreshToken).toContain(".");
    expect(boot.body.sessionId).toBeTruthy();
    const rotated = await request(app).post("/api/auth/refresh").send({ refreshToken: boot.body.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.token).toBeTruthy();
  });

  it("token WITH session id but no stored refresh still gets a fresh pair", async () => {
    const session = await login("op-page@test.shop", "Operator123");
    expect(session.body.refreshToken).toBeTruthy();
    // Client lost/never stored the refresh token: bootstrap with the
    // access token alone must mint a usable pair, not just { user }.
    const boot = await request(app).post("/api/auth/session/bootstrap")
      .set(auth(session.body.token)).send({});
    expect(boot.status).toBe(200);
    expect(boot.body.token).toBeTruthy();
    expect(boot.body.refreshToken).toContain(".");
    expect(boot.body.refreshToken).not.toBe(session.body.refreshToken);
    expect((await request(app).get("/api/auth/me").set(auth(boot.body.token))).status).toBe(200);
    const rotated = await request(app).post("/api/auth/refresh").send({ refreshToken: boot.body.refreshToken });
    expect(rotated.status).toBe(200);
    // Multi-device: the original session was not kicked by bootstrapping.
    expect((await request(app).get("/api/auth/me").set(auth(session.body.token))).status).toBe(200);
    opToken = rotated.body.token;
  });

  it("bootstrap without a valid token is rejected", async () => {
    expect((await request(app).post("/api/auth/session/bootstrap").send({})).status).toBe(401);
    expect((await request(app).post("/api/auth/session/bootstrap")
      .set(auth("not-a-token")).send({})).status).toBe(401);
  });
});
