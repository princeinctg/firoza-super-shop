import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, EmailLog } from "../src/models";
import { slipHtml, buildStatement, runStatementScheduler } from "../src/email";

let mongo: MongoMemoryServer, app: any, product: any, adminToken = "", custToken = "", order: any;
const addr = {
  fullName: "Email Rahim", phone: "01712345679", email: "rahim@example.com",
  area: "Halishahar", details: "House 1, Road 2",
};

beforeAll(async () => {
  delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  delete process.env.WHATSAPP_TOKEN; delete process.env.TWILIO_ACCOUNT_SID;
  process.env.OWNER_WHATSAPP_NUMBER = "8801000000000";
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  custToken = (await request(app).post("/api/auth/login").send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: admin search + email slips/alerts + statements", () => {
  it("admin global search finds product/order/customer; no-auth 401", async () => {
    const noAuth = await request(app).get(`/api/admin/search?q=${encodeURIComponent(product.name.split(" ")[0])}`);
    expect(noAuth.status).toBe(401);
    const r = await request(app).get(`/api/admin/search?q=${encodeURIComponent(product.name.split(" ")[0])}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(r.status).toBe(200);
    expect(r.body.data.products.length).toBeGreaterThan(0);
    expect(r.body.data.products[0]).toHaveProperty("effectivePrice");
    expect(r.body.data.products[0]).toHaveProperty("availableStock");
    const bySku = product.sku
      ? await request(app).get(`/api/admin/search?q=${product.sku}`).set("Authorization", `Bearer ${adminToken}`)
      : null;
    if (bySku) expect(bySku.body.data.products.length).toBeGreaterThan(0);
  });

  it("guest order with email -> customer slip + admin + owner alert logged (honest not-configured)", async () => {
    const r = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, marketingConsent: true, address: addr, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 2 }] });
    expect(r.status).toBe(201);
    order = r.body.data;
    const logs: any[] = await EmailLog.find({ orderNumber: order.orderNumber });
    const types = logs.map(l => l.type);
    expect(types).toContain("customer-slip-placed");
    expect(types.some(t => t.startsWith("admin-order-"))).toBe(true);
    expect(types).toContain("owner-alert");
    const slip = logs.find(l => l.type === "customer-slip-placed");
    expect(slip.to).toBe("rahim@example.com");
    expect(slip.status).toBe("not-configured"); // no Brevo in test — never faked as sent
    const owner = logs.find(l => l.type === "owner-alert");
    expect(owner.status).toBe("not-configured");
    expect(owner.error).toContain("whatsapp=not-configured");
    expect(owner.error).toContain("call=not-configured");
    // search finds the order too
    const s = await request(app).get(`/api/admin/search?q=${order.orderNumber}`).set("Authorization", `Bearer ${adminToken}`);
    expect(s.body.data.orders[0].orderNumber).toBe(order.orderNumber);
  });

  it("slip HTML has margin, customer, unit price, date, total, discount row logic", () => {
    const html = slipHtml({ ...order, discount: 50, couponCode: "FIROZA5" }, "অর্ডার স্লিপ");
    // Mobile-responsive (King 2026-12-21: amounts were cut off on phone):
    expect(html).toContain('content="width=device-width,initial-scale=1"');
    expect(html).toContain("max-width:680px"); // King slip design container
    expect(html).toContain("padding:20px 14px"); // small mobile margin, not 36px sides
    expect(html).toContain("table-layout:fixed");
    expect(html).toContain("white-space:nowrap"); // amounts stay whole
    expect(html).not.toContain("width:150px"); // no fixed label column squeezing values
    expect(html).toContain("Email Rahim");
    expect(html).toContain("একক দাম");
    // King: পরিমাণ header broke vertical on mobile — nowrap + wider column
    expect(html).toContain('class="fss-th"');
    expect(html).toMatch(/fss-th"[^>]*white-space:nowrap[^>]*>পরিমাণ</);
    expect(html).toContain('<col style="width:18%">');
    expect(html).toContain("মোট প্রদেয়");
    expect(html).toContain("FIROZA5");
    expect(html).toContain(order.orderNumber);
    // King slip design: gradient header, greeting/info cards, totals box
    expect(html).toContain("linear-gradient(135deg,#6D28D9");
    expect(html).toContain("fss-card");
    expect(html).toContain("অর্ডার নম্বর / Order ID");
  });

  it("payment Due -> customer slip email + admin audit email logged", async () => {
    const partial = Math.floor(order.total / 2);
    const r = await request(app).patch(`/api/admin/orders/${order._id}/payment`)
      .set("Authorization", `Bearer ${adminToken}`).send({ paymentStatus: "Due", paidAmount: partial });
    expect(r.status).toBe(200);
    const logs: any[] = await EmailLog.find({ orderNumber: order.orderNumber });
    expect(logs.some(l => l.type === "customer-slip-payment")).toBe(true);
    expect(logs.some(l => l.type === "admin-order-payment Due")).toBe(true);
  });

  it("delivered -> admin email (anti-theft) + customer delivered slip", async () => {
    const r = await request(app).patch(`/api/admin/orders/${order._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`).send({ status: "Delivered" });
    expect(r.status).toBe(200);
    const logs: any[] = await EmailLog.find({ orderNumber: order.orderNumber });
    expect(logs.some(l => l.type === "admin-order-delivered")).toBe(true);
    expect(logs.some(l => l.type === "customer-slip-delivered")).toBe(true);
  });

  it("cancelled by admin -> admin email + customer cancelled slip", async () => {
    const created = await request(app).post("/api/guest/orders")
      .send({ updateConsent: true, marketingConsent: true, address: { ...addr, phone: "01712345670" }, paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    const o2 = created.body.data;
    const r = await request(app).patch(`/api/admin/orders/${o2._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`).send({ status: "Cancelled", reason: "test cancel" });
    expect(r.status).toBe(200);
    const logs: any[] = await EmailLog.find({ orderNumber: o2.orderNumber });
    expect(logs.some(l => l.type === "admin-order-cancelled")).toBe(true);
    expect(logs.some(l => l.type === "customer-slip-cancelled")).toBe(true);
  });

  it("notification email setting + alert status honest about WhatsApp/call", async () => {
    const bad = await request(app).post("/api/admin/settings/notifications")
      .set("Authorization", `Bearer ${adminToken}`).send({ notificationEmail: "not-an-email" });
    expect(bad.status).toBe(400);
    const save = await request(app).post("/api/admin/settings/notifications")
      .set("Authorization", `Bearer ${adminToken}`).send({ notificationEmail: "owner@example.com" });
    expect(save.status).toBe(200);
    expect(save.body.data.effectiveAdminEmails).toContain("owner@example.com");
    const multi = await request(app).post("/api/admin/settings/notifications")
      .set("Authorization", `Bearer ${adminToken}`).send({ notificationEmail: "Owner@Example.com, second@example.com" });
    expect(multi.status).toBe(200);
    expect(multi.body.data.effectiveAdminEmails).toEqual(expect.arrayContaining(["owner@example.com", "second@example.com", "admin@firoza.shop"])); // King: admin account always included
    const status = await request(app).get("/api/admin/settings/notifications").set("Authorization", `Bearer ${adminToken}`);
    expect(status.body.data.emailConfigured).toBe(false);
    expect(status.body.data.whatsappConfigured).toBe(false);
    expect(status.body.data.autoCallConfigured).toBe(false);
    expect(status.body.data.telLink).toContain("tel:+880");
    expect(status.body.data.whatsappLink).toContain("wa.me/");
  });

  it("monthly + yearly statement preview/send with real totals", async () => {
    const st = await buildStatement("monthly");
    expect(st.orders).toBeGreaterThanOrEqual(2);
    // Email backup record: full order history + stock list in statement
    expect(st.orderHistory.length).toBe(st.orders);
    expect(st.orderHistory[0]).toHaveProperty("orderNumber");
    expect(st.stockList.length).toBeGreaterThan(0);
    expect(st.sales).toBeGreaterThan(0);
    expect(st.delivered).toBeGreaterThanOrEqual(1);
    expect(st.cancelled).toBeGreaterThanOrEqual(1);
    const preview = await request(app).get("/api/admin/statements/preview?period=yearly")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.period).toBe("yearly");
    const send = await request(app).post("/api/admin/statements/send")
      .set("Authorization", `Bearer ${adminToken}`).send({ period: "monthly" });
    expect(send.status).toBe(200);
    expect(send.body.data.results[0].to).toBe("owner@example.com");
    expect(send.body.data.results[0].status).toBe("not-configured"); // honest, no Brevo in test
    const logs = await request(app).get("/api/admin/email-logs?type=statement").set("Authorization", `Bearer ${adminToken}`);
    expect(logs.body.data.length).toBeGreaterThan(0);
  });

  it("statement scheduler does not fire mid-month", async () => {
    const sent = await runStatementScheduler(new Date("2026-12-21T06:00:00Z"));
    expect(sent).toEqual([]);
  });
});
